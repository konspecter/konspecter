package httpapi

import (
	"context"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"konspecter/server/internal/auth"
	"konspecter/server/internal/notes"
	"konspecter/server/internal/shares"
)

// fakeShares keeps shares in memory. The rules on revisions and accounts
// are the PostgreSQL storage's, tested there; this knows ada and bob only.
type fakeShares struct {
	mu        sync.Mutex
	list      []*fakeShare
	revisions map[string]int64
	next      int
	stale     bool
	full      bool
}

type fakeShare struct {
	shares.Share
	owner  string
	people []shares.Person
	texts  map[string]string
	copies []shares.Copy
}

var fakeUsers = []auth.User{
	{ID: "user-ada", Email: "ada@example.com", Name: "Ada"}, {ID: "user-bob", Email: "bob@example.com", Name: "Bob"},
}

func newFakeShares() *fakeShares { return &fakeShares{revisions: map[string]int64{}} }

func (f *fakeShares) moved(ids ...string) []string {
	for _, id := range ids {
		f.revisions[id]++
	}
	return ids
}

// concerned is the owner and the invited accounts (caller holds mu).
func (f *fakeShares) concerned(s *fakeShare) []string {
	ids := []string{s.owner}
	for _, p := range s.people {
		for _, u := range fakeUsers {
			if u.Email == p.Email {
				ids = append(ids, u.ID)
			}
		}
	}
	return ids
}

func (f *fakeShares) find(id, owner string) (*fakeShare, error) {
	for _, s := range f.list {
		if s.ID == id && (owner == "" || s.owner == owner) {
			return s, nil
		}
	}
	return nil, shares.ErrNotFound
}

func (s *fakeShare) person(userID string) int {
	return slices.IndexFunc(s.people, func(p shares.Person) bool {
		return slices.ContainsFunc(fakeUsers, func(u auth.User) bool { return u.ID == userID && u.Email == p.Email })
	})
}

func (f *fakeShares) SharesRevision(_ context.Context, userID string) (int64, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.revisions[userID], nil
}

func (f *fakeShares) ShareReaders(_ context.Context, ownerID string) ([]string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	var ids []string
	for _, s := range f.list {
		if s.owner == ownerID {
			ids = append(ids, f.concerned(s)[1:]...)
		}
	}
	return ids, nil
}

func (f *fakeShares) Shares(_ context.Context, userID string) (shares.Index, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	index := shares.Index{Revision: f.revisions[userID]}
	for _, s := range f.list {
		if s.owner == userID {
			index.Mine = append(index.Mine, shares.Mine{Share: s.Share, People: s.people, Copies: s.copies})
		}
		if i := s.person(userID); i >= 0 {
			received := shares.Received{Share: s.Share, Owner: fakeUsers[0], Accepted: s.people[i].AcceptedAt != nil}
			if received.Accepted {
				received.Copies = s.copies
			}
			index.Received = append(index.Received, received)
		}
	}
	return index, nil
}

func (f *fakeShares) CreateShare(_ context.Context, ownerID string, item shares.Item, people []shares.Invitee) (string, []string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.next++
	s := &fakeShare{Share: shares.Share{ID: fmt.Sprintf("s%d", f.next), Item: item, CreatedAt: time.Now()}, owner: ownerID, texts: map[string]string{}}
	for _, p := range people {
		if p.UserID != "" {
			return "", nil, fmt.Errorf("share: %w", &shares.UnknownPeopleError{IDs: []string{p.UserID}})
		}
		s.people = append(s.people, shares.Person{ID: "p-" + p.Email, Email: p.Email})
	}
	f.list = append(f.list, s)
	return s.ID, f.moved(f.concerned(s)...), nil
}

func (f *fakeShares) DeleteShare(_ context.Context, ownerID, shareID string) ([]string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	s, err := f.find(shareID, ownerID)
	if err != nil {
		return nil, err
	}
	f.list = slices.DeleteFunc(f.list, func(other *fakeShare) bool { return other == s })
	return f.moved(f.concerned(s)...), nil
}

func (f *fakeShares) RemoveSharePerson(_ context.Context, ownerID, shareID, personID string) ([]string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	s, err := f.find(shareID, ownerID)
	if err != nil {
		return nil, err
	}
	ids := f.concerned(s)
	s.people = slices.DeleteFunc(s.people, func(p shares.Person) bool { return p.ID == personID })
	return f.moved(ids...), nil
}

func (f *fakeShares) PutSharedNote(_ context.Context, ownerID, shareID, noteID, markdown string, revision, _ int64) ([]string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	s, err := f.find(shareID, ownerID)
	switch {
	case err != nil:
		return nil, err
	case f.stale:
		return nil, fmt.Errorf("store: %w", shares.ErrStale)
	case f.full:
		return nil, fmt.Errorf("store: %w", notes.ErrQuotaExceeded)
	}
	s.texts[noteID] = markdown
	s.copies = []shares.Copy{{NoteID: noteID, SourceRevision: revision}}
	return f.moved(f.concerned(s)...), nil
}

func (f *fakeShares) DeleteSharedNote(_ context.Context, ownerID, shareID, _ string, _ int64) ([]string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	s, err := f.find(shareID, ownerID)
	if err != nil {
		return nil, err
	}
	s.copies = nil
	return f.moved(f.concerned(s)...), nil
}

func (f *fakeShares) SharedNote(_ context.Context, userID, shareID, noteID string) (string, int64, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	s, err := f.find(shareID, "")
	if err != nil {
		return "", 0, err
	}
	if i := s.person(userID); i < 0 || s.people[i].AcceptedAt == nil || len(s.copies) == 0 {
		return "", 0, shares.ErrNotFound
	}
	return s.texts[noteID], s.copies[0].SourceRevision, nil
}

func (f *fakeShares) AnswerShare(_ context.Context, userID, shareID string, accept bool) ([]string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	s, err := f.find(shareID, "")
	if err != nil {
		return nil, err
	}
	i := s.person(userID)
	if i < 0 {
		return nil, shares.ErrNotFound
	}
	now := time.Now()
	s.people[i].AcceptedAt = &now
	if !accept {
		s.people = slices.Delete(s.people, i, i+1)
	}
	return f.moved(userID, s.owner), nil
}

func TestSharingOverHTTP(t *testing.T) {
	server, _ := newTestServer(t)
	r := call(t, server, "GET", "/api/shares", adaToken, "")
	if r.status != http.StatusOK || r.body["revision"] != 0.0 || len(r.body["mine"].([]any)) != 0 || len(r.body["received"].([]any)) != 0 {
		t.Fatalf("no shares = %d %v", r.status, r.body)
	}
	r = call(t, server, "POST", "/api/shares", adaToken, `{"tag":"java","title":"#java","people":["Bob@example.com"]}`)
	id, _ := r.body["id"].(string)
	if r.status != http.StatusCreated || id == "" {
		t.Fatalf("share = %d %v", r.status, r.body)
	}
	if r := call(t, server, "GET", "/api/sync", bobToken, ""); r.body["shares_revision"] != 1.0 {
		t.Errorf("bob's sync = %v", r.body)
	}
	received := call(t, server, "GET", "/api/shares", bobToken, "").body["received"].([]any)[0].(map[string]any)
	if received["accepted"] != false || received["tag"] != "java" || received["note_id"] != nil ||
		received["owner"].(map[string]any)["email"] != "ada@example.com" {
		t.Errorf("invitation = %v", received)
	}

	note := "/api/shares/" + id + "/notes/n1"
	if r := call(t, server, "PUT", note, adaToken, `{"markdown":"# Maps","revision":3}`); r.status != http.StatusNoContent {
		t.Errorf("publish = %d %v", r.status, r.body)
	}
	if r := call(t, server, "GET", note, bobToken, ""); r.status != http.StatusNotFound {
		t.Errorf("read before accepting = %d", r.status)
	}
	if r := call(t, server, "POST", "/api/shares/"+id+"/accept", bobToken, ""); r.status != http.StatusNoContent {
		t.Errorf("accept = %d %v", r.status, r.body)
	}
	if r := call(t, server, "GET", note, bobToken, ""); r.body["markdown"] != "# Maps" || r.body["revision"] != 3.0 {
		t.Errorf("read = %d %v", r.status, r.body)
	}
	if r := call(t, server, "PUT", note, bobToken, `{"markdown":"mine now","revision":4}`); r.status != http.StatusNotFound {
		t.Errorf("a reader wrote: %d", r.status)
	}
	if r := call(t, server, "DELETE", note, adaToken, ""); errorCode(r) != "invalid_request" {
		t.Errorf("withdraw without a revision = %d %v", r.status, r.body)
	}
	if r := call(t, server, "DELETE", note+"?revision=3", adaToken, ""); r.status != http.StatusNoContent {
		t.Errorf("withdraw = %d %v", r.status, r.body)
	}
	if r := call(t, server, "DELETE", "/api/shares/"+id, adaToken, ""); r.status != http.StatusNoContent {
		t.Errorf("unshare = %d %v", r.status, r.body)
	}
	if r := call(t, server, "GET", "/api/shares", "", ""); r.status != http.StatusUnauthorized {
		t.Errorf("without a token = %d", r.status)
	}
}

func TestInvitationsNameThePeopleTheyCannotReach(t *testing.T) {
	server, _ := newTestServer(t)
	const unknown = "00000000-0000-4000-8000-000000000000"
	many := `"a@example.com"` + strings.Repeat(`,"a@example.com"`, shares.MaxPeople)
	cases := []struct {
		body, code string
		people     []any
	}{
		{`{"tag":"java","people":["bob@example.com","carol","ada@example.com"]}`, "invalid_people", []any{"carol", "ada@example.com"}},
		{`{"tag":"java","people":["` + unknown + `"]}`, "unknown_people", []any{unknown}},
		{`{"tag":"java","people":[]}`, "invalid_request", nil},
		{`{"people":["bob@example.com"]}`, "invalid_request", nil},
		{`{"tag":"java","people":[` + many + `]}`, "too_many_people", nil},
	}
	for _, c := range cases {
		r := call(t, server, "POST", "/api/shares", adaToken, c.body)
		people, _ := r.body["people"].([]any)
		if r.status != http.StatusBadRequest || errorCode(r) != c.code || !slices.Equal(people, c.people) {
			t.Errorf("%.80s = %d %v; want %s %v", c.body, r.status, r.body, c.code, c.people)
		}
	}
	// An address with no account is taken like any other.
	if r := call(t, server, "POST", "/api/shares", adaToken, `{"tag":"java","people":["nobody@example.com"]}`); r.status != http.StatusCreated {
		t.Errorf("an unknown address = %d %v", r.status, r.body)
	}
}

func TestInvitationsAreLimited(t *testing.T) {
	server, _ := newTestServer(t)
	for i := range invitationsPerHour {
		if r := call(t, server, "POST", "/api/shares", adaToken, `{"tag":"java","people":["bob@example.com"]}`); r.status != http.StatusCreated {
			t.Fatalf("invitation %d = %d %v", i, r.status, r.body)
		}
	}
	r := call(t, server, "POST", "/api/shares", adaToken, `{"tag":"java","people":["bob@example.com"]}`)
	if r.status != http.StatusTooManyRequests || r.header.Get("Retry-After") == "" {
		t.Errorf("past the limit = %d %v", r.status, r.body)
	}
	if r := call(t, server, "POST", "/api/shares", bobToken, `{"tag":"java","people":["ada@example.com"]}`); r.status != http.StatusCreated {
		t.Errorf("another account's = %d", r.status)
	}
}

func TestCopiesThatCannotBeTaken(t *testing.T) {
	server, repository := newTestServer(t)
	r := call(t, server, "POST", "/api/shares", adaToken, `{"note_id":"n1","people":["bob@example.com"]}`)
	path := fmt.Sprintf("/api/shares/%v/notes/n1", r.body["id"])
	if r := call(t, server, "PUT", path, adaToken, `{"markdown":"a\u0000b","revision":1}`); errorCode(r) != "invalid_content" {
		t.Errorf("not text = %d %v", r.status, r.body)
	}
	if r := call(t, server, "PUT", path, adaToken, `{"markdown":"x"}`); errorCode(r) != "invalid_request" {
		t.Errorf("no revision = %d %v", r.status, r.body)
	}
	repository.stale = true
	if r := call(t, server, "PUT", path, adaToken, `{"markdown":"x","revision":1}`); r.status != http.StatusConflict || errorCode(r) != "stale_copy" {
		t.Errorf("stale = %d %v", r.status, r.body)
	}
	repository.stale, repository.full = false, true
	if r := call(t, server, "PUT", path, adaToken, `{"markdown":"x","revision":1}`); r.status != http.StatusInsufficientStorage || errorCode(r) != "quota_exceeded" {
		t.Errorf("full = %d %v", r.status, r.body)
	}
}

func TestShareChangesWakeEveryoneTheyConcern(t *testing.T) {
	server, _, _ := newTestServerWith(t, Options{})
	stream := openStream(t, server, bobToken)
	stream.nextEvent(t)
	r := call(t, server, "POST", "/api/shares", adaToken, `{"tag":"java","people":["bob@example.com"]}`)
	if frame := stream.nextEvent(t); frame != changesEvent {
		t.Errorf("invited: %q", frame)
	}
	call(t, server, "DELETE", fmt.Sprintf("/api/shares/%v", r.body["id"]), adaToken, "")
	if frame := stream.nextEvent(t); frame != changesEvent {
		t.Errorf("unshared: %q", frame)
	}
}

func TestSharingNeedsSync(t *testing.T) {
	server, _, _ := newTestServerWith(t, Options{SyncOff: true})
	for _, method := range []string{"GET", "POST"} {
		if r := call(t, server, method, "/api/shares", adaToken, `{}`); r.status != http.StatusPaymentRequired {
			t.Errorf("%s = %d %v; want 402", method, r.status, r.body)
		}
	}
}
