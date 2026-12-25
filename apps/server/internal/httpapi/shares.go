package httpapi

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"time"

	"konspecter/server/internal/auth"
	"konspecter/server/internal/notes"
	"konspecter/server/internal/shares"
)

// Sharing notes with other people (ADR-036): an app invites them, they
// accept or decline, and read plain copies of the notes that the owner's
// apps upload. Only accounts that sync share or are shared with. A share is
// "not found" for everyone it is not with.

// ShareStore is the storage for sharing. A change returns the users it
// concerns, whose devices are told to sync.
type ShareStore interface {
	Shares(ctx context.Context, userID string) (shares.Index, error)
	SharesRevision(ctx context.Context, userID string) (int64, error)
	ShareReaders(ctx context.Context, ownerID string) ([]string, error)
	CreateShare(ctx context.Context, ownerID string, item shares.Item, people []shares.Invitee) (id string, concerned []string, err error)
	DeleteShare(ctx context.Context, ownerID, shareID string) ([]string, error)
	RemoveSharePerson(ctx context.Context, ownerID, shareID, personID string) ([]string, error)
	PutSharedNote(ctx context.Context, ownerID, shareID, noteID, markdown string, revision, defaultQuota int64) ([]string, error)
	DeleteSharedNote(ctx context.Context, ownerID, shareID, noteID string, revision int64) ([]string, error)
	SharedNote(ctx context.Context, userID, shareID, noteID string) (markdown string, revision int64, err error)
	AnswerShare(ctx context.Context, userID, shareID string, accept bool) ([]string, error)
}

// invitationsPerHour bounds how many people one account may invite: enough
// for a class, too few to bother strangers.
const invitationsPerHour = 100

func (a *api) registerShareRoutes(mux *http.ServeMux) {
	handle := func(pattern string, next userHandler) {
		mux.Handle(pattern, a.authenticated(a.entitled(next)))
	}
	handle("GET /api/shares", a.listShares)
	handle("POST /api/shares", a.createShare)
	handle("DELETE /api/shares/{id}", a.deleteShare)
	handle("DELETE /api/shares/{id}/people/{person}", a.removeSharePerson)
	handle("PUT /api/shares/{id}/notes/{note}", a.putSharedNote)
	handle("DELETE /api/shares/{id}/notes/{note}", a.deleteSharedNote)
	handle("GET /api/shares/{id}/notes/{note}", a.getSharedNote)
	handle("POST /api/shares/{id}/accept", a.answerShare(true))
	handle("POST /api/shares/{id}/decline", a.answerShare(false))
}

// publish tells the users' devices that something changed.
func (a *api) publish(userIDs []string) {
	for _, id := range userIDs {
		a.hub.publish(id)
	}
}

// shareReaders returns who the user shares with, read before a change that
// ends the sharing. Without them the change still counts: their devices
// notice at their next sync.
func (a *api) shareReaders(r *http.Request, userID string) []string {
	readers, err := a.notes.ShareReaders(r.Context(), userID)
	if err != nil {
		a.logger.WarnContext(r.Context(), "listing share readers failed", "error", err)
		return nil
	}
	return readers
}

type shareJSON struct {
	ID        string    `json:"id"`
	NoteID    *string   `json:"note_id"`
	Tag       *string   `json:"tag"`
	Title     string    `json:"title"`
	CreatedAt time.Time `json:"created_at"`
}

type sharePersonJSON struct {
	ID string `json:"id"`
	// Email or UserID is what the owner typed; Name and Email are the
	// account's once accepted.
	Email      *string    `json:"email"`
	UserID     *string    `json:"user_id"`
	Name       string     `json:"name"`
	AcceptedAt *time.Time `json:"accepted_at"`
}

type sharedCopyJSON struct {
	NoteID   string `json:"note_id"`
	Revision int64  `json:"revision"`
}

type ownShareJSON struct {
	shareJSON
	People []sharePersonJSON `json:"people"`
	Notes  []sharedCopyJSON  `json:"notes"`
}

type receivedShareJSON struct {
	shareJSON
	Owner    shareOwnerJSON   `json:"owner"`
	Accepted bool             `json:"accepted"`
	Notes    []sharedCopyJSON `json:"notes"`
}

type shareOwnerJSON struct {
	ID    string `json:"id"`
	Email string `json:"email"`
	Name  string `json:"name"`
}

func toShareJSON(s shares.Share) shareJSON {
	return shareJSON{ID: s.ID, NoteID: nullable(s.NoteID), Tag: nullable(s.Tag), Title: s.Title, CreatedAt: s.CreatedAt.UTC()}
}

func toCopiesJSON(copies []shares.Copy) []sharedCopyJSON {
	out := make([]sharedCopyJSON, 0, len(copies))
	for _, c := range copies {
		out = append(out, sharedCopyJSON{NoteID: c.NoteID, Revision: c.SourceRevision})
	}
	return out
}

func (a *api) listShares(w http.ResponseWriter, r *http.Request, user auth.User) {
	index, err := a.notes.Shares(r.Context(), user.ID)
	if err != nil {
		a.internalError(w, r, err)
		return
	}
	mine := make([]ownShareJSON, 0, len(index.Mine))
	for _, s := range index.Mine {
		people := make([]sharePersonJSON, 0, len(s.People))
		for _, p := range s.People {
			people = append(people, sharePersonJSON{
				ID: p.ID, Email: nullable(p.Email), UserID: nullable(p.UserID), Name: p.Name, AcceptedAt: utc(p.AcceptedAt),
			})
		}
		mine = append(mine, ownShareJSON{shareJSON: toShareJSON(s.Share), People: people, Notes: toCopiesJSON(s.Copies)})
	}
	received := make([]receivedShareJSON, 0, len(index.Received))
	for _, s := range index.Received {
		received = append(received, receivedShareJSON{
			shareJSON: toShareJSON(s.Share), Accepted: s.Accepted, Notes: toCopiesJSON(s.Copies),
			Owner: shareOwnerJSON{ID: s.Owner.ID, Email: s.Owner.Email, Name: s.Owner.Name},
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{"revision": index.Revision, "mine": mine, "received": received})
}

// createShare invites people to a note or a tag. An address without an
// account is taken like any other: the answer must not tell who has one.
func (a *api) createShare(w http.ResponseWriter, r *http.Request, user auth.User) {
	var body struct {
		NoteID string   `json:"note_id"`
		Tag    string   `json:"tag"`
		Title  string   `json:"title"`
		People []string `json:"people"`
	}
	if !a.decode(w, r, &body) {
		return
	}
	item := shares.Item{NoteID: body.NoteID, Tag: body.Tag, Title: body.Title}
	if err := item.Validate(); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_request", err.Error())
		return
	}
	if len(body.People) > shares.MaxPeople {
		tooManyPeople(w)
		return
	}
	people, bad := shares.ParsePeople(body.People, user)
	if len(bad) > 0 {
		wrongPeople(w, "invalid_people", "these are not email addresses or ids of other people", bad)
		return
	}
	if len(people) == 0 {
		writeError(w, http.StatusBadRequest, "invalid_request", `"people" is required`)
		return
	}
	if retry, blocked := a.invites.blocked(user.ID); blocked {
		w.Header().Set("Retry-After", strconv.Itoa(int(retry.Seconds())+1))
		writeError(w, http.StatusTooManyRequests, "rate_limited", "too many invitations; try again later")
		return
	}
	id, concerned, err := a.notes.CreateShare(r.Context(), user.ID, item, people)
	var unknown *shares.UnknownPeopleError
	switch {
	case errors.As(err, &unknown):
		a.invites.record(user.ID) // Guessing ids is bounded too.
		wrongPeople(w, "unknown_people", unknown.Error(), unknown.IDs)
	case errors.Is(err, shares.ErrTooManyPeople):
		tooManyPeople(w)
	case err != nil:
		a.shareError(w, r, err)
	default:
		for range people {
			a.invites.record(user.ID)
		}
		a.publish(concerned)
		writeJSON(w, http.StatusCreated, map[string]string{"id": id})
	}
}

func tooManyPeople(w http.ResponseWriter) {
	writeError(w, http.StatusBadRequest, "too_many_people", "share with at most "+strconv.Itoa(shares.MaxPeople)+" people")
}

// wrongPeople refuses an invitation and names the people it cannot reach,
// as the owner wrote them. No one is invited.
func wrongPeople(w http.ResponseWriter, code, message string, people []string) {
	writeJSON(w, http.StatusBadRequest, map[string]any{
		"error":  errorBody{Code: code, Message: message},
		"people": people,
	})
}

func (a *api) deleteShare(w http.ResponseWriter, r *http.Request, user auth.User) {
	concerned, err := a.notes.DeleteShare(r.Context(), user.ID, r.PathValue("id"))
	a.shareChanged(w, r, concerned, err)
}

func (a *api) removeSharePerson(w http.ResponseWriter, r *http.Request, user auth.User) {
	concerned, err := a.notes.RemoveSharePerson(r.Context(), user.ID, r.PathValue("id"), r.PathValue("person"))
	a.shareChanged(w, r, concerned, err)
}

// putSharedNote takes the plain copy of a shared note: the one place the
// server is given a note's text.
func (a *api) putSharedNote(w http.ResponseWriter, r *http.Request, user auth.User) {
	var body struct {
		Markdown *string `json:"markdown"`
		Revision *int64  `json:"revision"`
	}
	if !a.decode(w, r, &body) {
		return
	}
	if body.Markdown == nil || body.Revision == nil {
		writeError(w, http.StatusBadRequest, "invalid_request", `"markdown" and "revision" are required`)
		return
	}
	if err := shares.ValidateMarkdown(*body.Markdown); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_content", err.Error())
		return
	}
	concerned, err := a.notes.PutSharedNote(r.Context(), user.ID, r.PathValue("id"), r.PathValue("note"), *body.Markdown, *body.Revision, a.quota)
	a.shareChanged(w, r, concerned, err)
}

func (a *api) deleteSharedNote(w http.ResponseWriter, r *http.Request, user auth.User) {
	revision, err := strconv.ParseInt(r.URL.Query().Get("revision"), 10, 64)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_request", `query parameter "revision" is required`)
		return
	}
	concerned, err := a.notes.DeleteSharedNote(r.Context(), user.ID, r.PathValue("id"), r.PathValue("note"), revision)
	a.shareChanged(w, r, concerned, err)
}

func (a *api) getSharedNote(w http.ResponseWriter, r *http.Request, user auth.User) {
	markdown, revision, err := a.notes.SharedNote(r.Context(), user.ID, r.PathValue("id"), r.PathValue("note"))
	if err != nil {
		a.shareError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"markdown": markdown, "revision": revision})
}

func (a *api) answerShare(accept bool) userHandler {
	return func(w http.ResponseWriter, r *http.Request, user auth.User) {
		concerned, err := a.notes.AnswerShare(r.Context(), user.ID, r.PathValue("id"), accept)
		a.shareChanged(w, r, concerned, err)
	}
}

// shareChanged answers a change to a share and tells everyone it concerns.
func (a *api) shareChanged(w http.ResponseWriter, r *http.Request, concerned []string, err error) {
	if err != nil {
		a.shareError(w, r, err)
		return
	}
	a.publish(concerned)
	w.WriteHeader(http.StatusNoContent)
}

func (a *api) shareError(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, shares.ErrNotFound):
		writeError(w, http.StatusNotFound, "not_found", "share not found")
	case errors.Is(err, shares.ErrStale):
		writeError(w, http.StatusConflict, "stale_copy", "the note is at another revision; sync first")
	case errors.Is(err, notes.ErrQuotaExceeded):
		a.noteError(w, r, err)
	default:
		a.internalError(w, r, err)
	}
}
