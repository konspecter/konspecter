package httpapi

import (
	"errors"
	"net/http"
	"time"

	"konspecter/server/internal/auth"
	"konspecter/server/internal/notes"
	"konspecter/server/internal/secrets"
)

// The account's Secrets settings (ADR-035), sealed like a note: the apps
// read and write them so that every device has the same PIN and secret
// tags; the site reads whether there are any and resets a forgotten PIN.

func (a *api) registerSecretRoutes(mux *http.ServeMux) {
	mux.Handle("GET /api/secrets", a.withTokenOrSession(a.getSecrets))
	mux.Handle("PUT /api/secrets", a.authenticated(a.entitled(a.putSecrets)))
	mux.Handle("POST /api/secrets/reset-pin", a.withSession(a.resetSecretPIN))
}

type secretsJSON struct {
	// Content is null while no device has sent any.
	Content    *string    `json:"content"`
	Revision   int64      `json:"revision"`
	PINResetAt *time.Time `json:"pin_reset_at"`
	UpdatedAt  *time.Time `json:"updated_at"`
}

func toSecretsJSON(s secrets.Settings) secretsJSON {
	out := secretsJSON{Content: nullable(s.Content), Revision: s.Revision, PINResetAt: utc(s.PINResetAt)}
	if s.Revision > 0 {
		out.UpdatedAt = utc(&s.UpdatedAt)
	}
	return out
}

func (a *api) getSecrets(w http.ResponseWriter, r *http.Request, user auth.User) {
	s, err := a.notes.SecretSettings(r.Context(), user.ID)
	if err != nil {
		a.internalError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, toSecretsJSON(s))
}

// putSecrets stores the settings over the revision the device last had (0:
// none yet). A change made meanwhile is a 409 with the current settings,
// never overwritten: the device settles which is later.
func (a *api) putSecrets(w http.ResponseWriter, r *http.Request, user auth.User) {
	var body struct {
		Content      *string `json:"content"`
		BaseRevision *int64  `json:"base_revision"`
	}
	if !a.decode(w, r, &body) {
		return
	}
	if body.Content == nil || body.BaseRevision == nil || *body.BaseRevision < 0 {
		writeError(w, http.StatusBadRequest, "invalid_request", `"content" and a non-negative "base_revision" are required`)
		return
	}
	keyID, err := secrets.ParseContent(*body.Content)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_content", err.Error())
		return
	}
	stored, err := a.notes.PutSecretSettings(r.Context(), user.ID, *body.Content, keyID, *body.BaseRevision)
	var conflict *secrets.ConflictError
	switch {
	case errors.As(err, &conflict):
		writeJSON(w, http.StatusConflict, map[string]any{
			"error":   errorBody{Code: "revision_conflict", Message: conflict.Error()},
			"current": toSecretsJSON(conflict.Current),
		})
	case errors.Is(err, notes.ErrEncryptionRequired), errors.Is(err, notes.ErrKeyMismatch):
		a.noteError(w, r, err)
	case err != nil:
		a.internalError(w, r, err)
	default:
		a.hub.publish(user.ID)
		writeJSON(w, http.StatusOK, toSecretsJSON(stored))
	}
}

// resetSecretPIN takes the PIN off every device, for an owner who forgot it.
// Signing in to the site proves the account is theirs: a new PIN can then be
// set on any device.
func (a *api) resetSecretPIN(w http.ResponseWriter, r *http.Request, user auth.User) {
	s, err := a.notes.ResetSecretPIN(r.Context(), user.ID)
	if err != nil {
		a.internalError(w, r, err)
		return
	}
	if s.Revision > 0 {
		a.hub.publish(user.ID)
	}
	writeJSON(w, http.StatusOK, toSecretsJSON(s))
}
