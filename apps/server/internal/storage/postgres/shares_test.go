package postgres

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"sync"
	"testing"

	"konspecter/server/internal/auth"
	"konspecter/server/internal/notes"
	"konspecter/server/internal/shares"
)

const nobody = "00000000-0000-4000-8000-000000000000"

func addNote(t *testing.T, db *DB, user auth.User, id string) {
	t.Helper()
	if _, err := db.CreateNote(t.Context(), user.ID, id, "sealed", testKeyID, testQuota, ""); err != nil {
		t.Fatal(err)
	}
}

func share(t *testing.T, db *DB, owner auth.User, item shares.Item, people ...shares.Invitee) string {
	t.Helper()
	id, _, err := db.CreateShare(t.Context(), owner.ID, item, people)
	if err != nil {
		t.Fatal(err)
	}
	return id
}

func index(t *testing.T, db *DB, user auth.User) shares.Index {
	t.Helper()
	i, err := db.Shares(t.Context(), user.ID)
	if err != nil {
		t.Fatal(err)
	}
	return i
}

func accept(t *testing.T, db *DB, user auth.User, id string) {
	t.Helper()
	if _, err := db.AnswerShare(t.Context(), user.ID, id, true); err != nil {
		t.Fatal(err)
	}
}

func publish(t *testing.T, db *DB, owner auth.User, id, note, text string, revision int64) {
	t.Helper()
	if _, err := db.PutSharedNote(t.Context(), owner.ID, id, note, text, revision, testQuota); err != nil {
		t.Fatal(err)
	}
}

func TestSharingFromInvitationToUnsharing(t *testing.T) {
	db, ctx := openTestDB(t), t.Context()
	ada, bob, eve := createUser(t, db, "ada@example.com"), createUser(t, db, "bob@example.com"), createUser(t, db, "eve@example.com")
	addNote(t, db, ada, "n1")
	id := share(t, db, ada, shares.Item{NoteID: "n1", Title: "Maps"}, shares.Invitee{Email: "bob@example.com"})
	publish(t, db, ada, id, "n1", "# Maps", 1)

	// Invited: the title and the owner, no text and no copies.
	received := index(t, db, bob).Received
	if len(received) != 1 || received[0].Accepted || received[0].Title != "Maps" || received[0].Owner.Email != "ada@example.com" || len(received[0].Copies) != 0 {
		t.Fatalf("invitation = %+v", received)
	}
	if _, _, err := db.SharedNote(ctx, bob.ID, id, "n1"); !errors.Is(err, shares.ErrNotFound) {
		t.Errorf("read before accepting = %v; want ErrNotFound", err)
	}
	if p := index(t, db, ada).Mine[0].People[0]; p.UserID != "" || p.Name != "" || p.AcceptedAt != nil {
		t.Errorf("the owner learned of an account before it accepted: %+v", p)
	}

	accept(t, db, bob, id)
	if text, revision, err := db.SharedNote(ctx, bob.ID, id, "n1"); err != nil || text != "# Maps" || revision != 1 {
		t.Errorf("read = %q at %d, %v", text, revision, err)
	}
	if got := index(t, db, bob).Received[0].Copies; !slices.Equal(got, []shares.Copy{{NoteID: "n1", SourceRevision: 1}}) {
		t.Errorf("copies = %v", got)
	}
	mine := index(t, db, ada).Mine[0].People
	if len(mine) != 1 || mine[0].UserID != bob.ID || mine[0].Email != "bob@example.com" || mine[0].AcceptedAt == nil {
		t.Errorf("people = %+v", mine)
	}

	// A stranger finds nothing, whatever they try.
	if _, _, err := db.SharedNote(ctx, eve.ID, id, "n1"); !errors.Is(err, shares.ErrNotFound) {
		t.Errorf("a stranger's read = %v", err)
	}
	for name, try := range map[string]func(auth.User) ([]string, error){
		"accept":  func(u auth.User) ([]string, error) { return db.AnswerShare(ctx, u.ID, id, true) },
		"unshare": func(u auth.User) ([]string, error) { return db.DeleteShare(ctx, u.ID, id) },
		"write": func(u auth.User) ([]string, error) {
			return db.PutSharedNote(ctx, u.ID, id, "n1", "x", 1, testQuota)
		},
		"withdraw": func(u auth.User) ([]string, error) { return db.DeleteSharedNote(ctx, u.ID, id, "n1", 1) },
		"remove":   func(u auth.User) ([]string, error) { return db.RemoveSharePerson(ctx, u.ID, id, mine[0].ID) },
	} {
		if _, err := try(eve); !errors.Is(err, shares.ErrNotFound) {
			t.Errorf("a stranger's %s = %v; want ErrNotFound", name, err)
		}
		// Bob only reads (accepting again is no harm).
		if _, err := try(bob); name != "accept" && !errors.Is(err, shares.ErrNotFound) {
			t.Errorf("the reader's %s = %v; want ErrNotFound", name, err)
		}
	}

	before := index(t, db, bob).Revision
	concerned, err := db.DeleteShare(ctx, ada.ID, id)
	if err != nil || !slices.Contains(concerned, bob.ID) || !slices.Contains(concerned, ada.ID) {
		t.Errorf("unshare concerns %v, %v", concerned, err)
	}
	if i := index(t, db, bob); len(i.Received) != 0 || i.Revision <= before {
		t.Errorf("after unsharing = %+v (revision was %d)", i, before)
	}
	if _, _, err := db.SharedNote(ctx, bob.ID, id, "n1"); !errors.Is(err, shares.ErrNotFound) {
		t.Errorf("read after unsharing = %v", err)
	}
}

func TestCopiesAreOfTheCurrentRevision(t *testing.T) {
	db, ctx := openTestDB(t), t.Context()
	ada := createUser(t, db, "ada@example.com")
	addNote(t, db, ada, "n1")
	addNote(t, db, ada, "n2")
	id := share(t, db, ada, shares.Item{NoteID: "n1"}, shares.Invitee{Email: "bob@example.com"})
	if _, err := db.UpdateNote(ctx, ada.ID, "n1", "sealed2", testKeyID, 1, testQuota, nil); err != nil {
		t.Fatal(err)
	}
	for _, revision := range []int64{1, 3} {
		if _, err := db.PutSharedNote(ctx, ada.ID, id, "n1", "x", revision, testQuota); !errors.Is(err, shares.ErrStale) {
			t.Errorf("a copy of revision %d = %v; want ErrStale", revision, err)
		}
	}
	publish(t, db, ada, id, "n1", "new", 2)
	if concerned, err := db.PutSharedNote(ctx, ada.ID, id, "n1", "new", 2, testQuota); err != nil || concerned != nil {
		t.Errorf("the same copy again concerns %v, %v; want no one", concerned, err)
	}
	if _, err := db.DeleteSharedNote(ctx, ada.ID, id, "n1", 1); !errors.Is(err, shares.ErrStale) {
		t.Errorf("withdrawing at an old revision = %v; want ErrStale", err)
	}
	if _, err := db.PutSharedNote(ctx, ada.ID, id, "n2", "x", 1, testQuota); !errors.Is(err, shares.ErrNotFound) {
		t.Errorf("another note in a note's share = %v; want ErrNotFound", err)
	}
	if _, err := db.DeleteSharedNote(ctx, ada.ID, id, "n1", 2); err != nil {
		t.Error(err)
	}
	if c := index(t, db, ada).Mine[0].Copies; len(c) != 0 {
		t.Errorf("after withdrawing = %v", c)
	}
}

func TestInvitationsDoNotTellWhoHasAnAccount(t *testing.T) {
	db, ctx := openTestDB(t), t.Context()
	ada, bob := createUser(t, db, "ada@example.com"), createUser(t, db, "bob@example.com")
	id := share(t, db, ada, shares.Item{Tag: "java", Title: "#java"},
		shares.Invitee{Email: "bob@example.com"}, shares.Invitee{Email: "later@example.com"})
	people := index(t, db, ada).Mine[0].People
	if len(people) != 2 || people[0].UserID != people[1].UserID || people[0].Name != people[1].Name {
		t.Errorf("people = %+v", people)
	}
	// Someone who signs up later finds the invitation waiting.
	later := createUser(t, db, "later@example.com")
	if r := index(t, db, later).Received; len(r) != 1 || r[0].ID != id {
		t.Errorf("a later account's invitations = %+v", r)
	}
	// Ids are not guessable, so an unknown one is named, and no one is invited.
	_, _, err := db.CreateShare(ctx, ada.ID, shares.Item{Tag: "go"}, []shares.Invitee{{UserID: bob.ID}, {UserID: nobody}})
	var unknown *shares.UnknownPeopleError
	if !errors.As(err, &unknown) || !slices.Equal(unknown.IDs, []string{nobody}) {
		t.Errorf("an unknown id = %v", err)
	}
	if n := len(index(t, db, ada).Mine); n != 1 {
		t.Errorf("shares after a refused one = %d; want 1", n)
	}
}

func TestSharingAgainAddsPeopleOnce(t *testing.T) {
	db, ctx := openTestDB(t), t.Context()
	ada, bob := createUser(t, db, "ada@example.com"), createUser(t, db, "bob@example.com")
	item := shares.Item{Tag: "java", Title: "#java"}
	id := share(t, db, ada, item, shares.Invitee{Email: "bob@example.com"})
	// The same person by id: one invitation for them, and one row once accepted.
	if again := share(t, db, ada, item, shares.Invitee{UserID: bob.ID}, shares.Invitee{Email: "carol@example.com"}); again != id {
		t.Errorf("sharing again made another share")
	}
	if r := index(t, db, bob).Received; len(r) != 1 {
		t.Errorf("invitations = %+v; want one", r)
	}
	accept(t, db, bob, id)
	share(t, db, ada, item, shares.Invitee{Email: "bob@example.com"}, shares.Invitee{UserID: bob.ID})
	if p := index(t, db, ada).Mine[0].People; len(p) != 2 {
		t.Errorf("people = %+v; want bob and carol", p)
	}
	var many []shares.Invitee
	for i := range shares.MaxPeople {
		many = append(many, shares.Invitee{Email: fmt.Sprintf("p%d@example.com", i)})
	}
	if _, _, err := db.CreateShare(ctx, ada.ID, item, many); !errors.Is(err, shares.ErrTooManyPeople) {
		t.Errorf("too many people = %v", err)
	}
	if p := index(t, db, ada).Mine[0].People; len(p) != 2 {
		t.Errorf("a refused invitation added people: %d", len(p))
	}
}

func TestAShareWithNoOneLeftGoes(t *testing.T) {
	db, ctx := openTestDB(t), t.Context()
	ada, bob := createUser(t, db, "ada@example.com"), createUser(t, db, "bob@example.com")
	item := shares.Item{Tag: "java"}
	declined := share(t, db, ada, item, shares.Invitee{UserID: bob.ID})
	if _, err := db.AnswerShare(ctx, bob.ID, declined, false); err != nil {
		t.Fatal(err)
	}
	if n := len(index(t, db, ada).Mine); n != 0 {
		t.Errorf("after the only person declined: %d shares", n)
	}
	id := share(t, db, ada, item, shares.Invitee{UserID: bob.ID}, shares.Invitee{Email: "carol@example.com"})
	accept(t, db, bob, id)
	for i, p := range index(t, db, ada).Mine[0].People {
		if n := len(index(t, db, ada).Mine); n != 1 {
			t.Fatalf("after removing %d: %d shares", i, n)
		}
		if _, err := db.RemoveSharePerson(ctx, ada.ID, id, p.ID); err != nil {
			t.Fatal(err)
		}
	}
	if n := len(index(t, db, ada).Mine); n != 0 {
		t.Errorf("after removing everyone: %d shares", n)
	}
	if r := index(t, db, bob).Received; len(r) != 0 {
		t.Errorf("a removed person still sees %+v", r)
	}
}

func TestDeletingWhatIsSharedEndsTheSharing(t *testing.T) {
	db, ctx := openTestDB(t), t.Context()
	ada, bob := createUser(t, db, "ada@example.com"), createUser(t, db, "bob@example.com")
	addNote(t, db, ada, "n1")
	addNote(t, db, ada, "n2")
	person := shares.Invitee{UserID: bob.ID}
	note, tag := share(t, db, ada, shares.Item{NoteID: "n1"}, person), share(t, db, ada, shares.Item{Tag: "java"}, person)
	accept(t, db, bob, note)
	accept(t, db, bob, tag)
	publish(t, db, ada, note, "n1", "one", 1)
	publish(t, db, ada, tag, "n1", "one", 1)
	publish(t, db, ada, tag, "n2", "two", 1)

	// A refused deletion changes nothing.
	if _, err := db.DeleteNote(ctx, ada.ID, "n1", 7, notes.LeftFolder{}); err == nil {
		t.Fatal("deleted at a stale revision")
	}
	if _, _, err := db.SharedNote(ctx, bob.ID, note, "n1"); err != nil {
		t.Errorf("after a refused deletion: %v", err)
	}
	before := index(t, db, bob).Revision
	if _, err := db.DeleteNote(ctx, ada.ID, "n1", 1, notes.LeftFolder{}); err != nil {
		t.Fatal(err)
	}
	i := index(t, db, bob)
	if len(i.Received) != 1 || i.Received[0].ID != tag || !slices.Equal(i.Received[0].Copies, []shares.Copy{{NoteID: "n2", SourceRevision: 1}}) || i.Revision <= before {
		t.Errorf("after deleting the note = %+v", i)
	}
	if _, err := db.PutSharedNote(ctx, ada.ID, tag, "n1", "one", 2, testQuota); !errors.Is(err, shares.ErrNotFound) {
		t.Errorf("a copy of a deleted note = %v", err)
	}

	if err := db.DeleteKey(ctx, ada.ID); err != nil {
		t.Fatal(err)
	}
	if after := index(t, db, bob); len(after.Received) != 0 || after.Revision <= i.Revision {
		t.Errorf("after a key reset = %+v", after)
	}
}

func TestDeletingAnAccountEndsItsShares(t *testing.T) {
	db, ctx := openTestDB(t), t.Context()
	ada, bob := createUser(t, db, "ada@example.com"), createUser(t, db, "bob@example.com")
	out := share(t, db, ada, shares.Item{Tag: "java"}, shares.Invitee{UserID: bob.ID})
	in := share(t, db, bob, shares.Item{Tag: "go"}, shares.Invitee{UserID: ada.ID})
	accept(t, db, bob, out)
	accept(t, db, ada, in)
	before := index(t, db, bob).Revision
	if err := db.DeleteAccount(ctx, ada.ID); err != nil {
		t.Fatal(err)
	}
	i := index(t, db, bob)
	if len(i.Received) != 0 || len(i.Mine) != 0 || i.Revision <= before {
		t.Errorf("bob's shares after ada left = %+v", i)
	}
	if err := db.DeleteAccount(ctx, ada.ID); !errors.Is(err, ErrUserNotFound) {
		t.Errorf("deleting twice = %v", err)
	}
}

func TestCopiesCountTowardsTheOwnersQuota(t *testing.T) {
	db, ctx := openTestDB(t), t.Context()
	ada, bob := createUser(t, db, "ada@example.com"), createUser(t, db, "bob@example.com")
	addNote(t, db, ada, "n1") // "sealed": 6 bytes
	id := share(t, db, ada, shares.Item{NoteID: "n1"}, shares.Invitee{UserID: bob.ID})
	if _, err := db.PutSharedNote(ctx, ada.ID, id, "n1", "12345", 1, 10); !errors.Is(err, notes.ErrQuotaExceeded) {
		t.Errorf("a copy past the quota = %v", err)
	}
	if _, err := db.PutSharedNote(ctx, ada.ID, id, "n1", "1234", 1, 10); err != nil {
		t.Fatal(err)
	}
	if got, _ := db.Storage(ctx, ada.ID, 10); got.Used != 10 {
		t.Errorf("ada uses %d; want 10", got.Used)
	}
	if got, _ := db.Storage(ctx, bob.ID, 10); got.Used != 0 {
		t.Errorf("bob uses %d; want 0", got.Used)
	}
	if _, err := db.CreateNote(ctx, ada.ID, "n2", "x", testKeyID, 10, ""); !errors.Is(err, notes.ErrQuotaExceeded) {
		t.Errorf("a note past the quota = %v", err)
	}
}

// Two people share with each other while both write, delete and invite:
// each change concerns the other one too, and none may wait in a circle.
func TestSharingWithEachOtherDoesNotDeadlock(t *testing.T) {
	db := openTestDB(t)
	users := []auth.User{createUser(t, db, "ada@example.com"), createUser(t, db, "bob@example.com")}
	const rounds = 40
	var wait sync.WaitGroup
	for i, me := range users {
		other := users[1-i]
		for worker := range 3 {
			wait.Go(func() {
				ctx := context.Background()
				for round := range rounds {
					note := fmt.Sprintf("n%d-%d", worker, round)
					if _, err := db.CreateNote(ctx, me.ID, note, "sealed", testKeyID, testQuota, ""); err != nil {
						t.Error(err)
						return
					}
					id, _, err := db.CreateShare(ctx, me.ID, shares.Item{NoteID: note}, []shares.Invitee{{UserID: other.ID}})
					if err != nil {
						t.Error(err)
						return
					}
					if _, err := db.AnswerShare(ctx, other.ID, id, true); err != nil {
						t.Error(err)
					}
					if _, err := db.PutSharedNote(ctx, me.ID, id, note, "text", 1, testQuota); err != nil {
						t.Error(err)
					}
					if _, err := db.DeleteNote(ctx, me.ID, note, 1, notes.LeftFolder{}); err != nil {
						t.Error(err)
					}
				}
			})
		}
	}
	wait.Wait()
	for _, user := range users {
		if i := index(t, db, user); len(i.Mine) != 0 || len(i.Received) != 0 {
			t.Errorf("left over: %+v", i)
		}
	}
}
