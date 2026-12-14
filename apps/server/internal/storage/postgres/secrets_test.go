package postgres

import (
	"context"
	"errors"
	"testing"

	"konspecter/server/internal/notes"
	"konspecter/server/internal/secrets"
)

func TestSecretSettingsAreWrittenOverTheirRevision(t *testing.T) {
	db := openTestDB(t)
	ctx := context.Background()
	ann := createUser(t, db, "ann@example.com")

	if s, err := db.SecretSettings(ctx, ann.ID); err != nil || s.Revision != 0 || s.Content != "" {
		t.Fatalf("none yet = %+v, %v", s, err)
	}
	first, err := db.PutSecretSettings(ctx, ann.ID, "ksp1.k1.one", testKeyID, 0)
	if err != nil || first.Revision != 1 || first.Content != "ksp1.k1.one" || first.PINResetAt != nil {
		t.Fatalf("first = %+v, %v", first, err)
	}
	var conflict *secrets.ConflictError
	if _, err := db.PutSecretSettings(ctx, ann.ID, "ksp1.k1.stale", testKeyID, 0); !errors.As(err, &conflict) || conflict.Current.Content != "ksp1.k1.one" {
		t.Errorf("over a stale revision = %v", err)
	}
	second, err := db.PutSecretSettings(ctx, ann.ID, "ksp1.k1.two", testKeyID, 1)
	if err != nil || second.Revision != 2 {
		t.Fatalf("second = %+v, %v", second, err)
	}
	if revision, err := db.SecretsRevision(ctx, ann.ID); err != nil || revision != 2 {
		t.Errorf("SecretsRevision = %d, %v", revision, err)
	}
	if _, err := db.PutSecretSettings(ctx, ann.ID, "ksp1.old.x", "old", 2); !errors.Is(err, notes.ErrKeyMismatch) {
		t.Errorf("under another key = %v", err)
	}
	bob := createUser(t, db, "bob@example.com")
	if revision, err := db.SecretsRevision(ctx, bob.ID); err != nil || revision != 0 {
		t.Errorf("bob's revision = %d, %v", revision, err)
	}
}

func TestAPINResetIsClearedByTheNextWrite(t *testing.T) {
	db := openTestDB(t)
	ctx := context.Background()
	ann := createUser(t, db, "ann@example.com")
	if s, err := db.ResetSecretPIN(ctx, ann.ID); err != nil || s.Revision != 0 {
		t.Errorf("a reset with nothing to reset = %+v, %v", s, err)
	}
	if _, err := db.PutSecretSettings(ctx, ann.ID, "ksp1.k1.one", testKeyID, 0); err != nil {
		t.Fatal(err)
	}
	reset, err := db.ResetSecretPIN(ctx, ann.ID)
	if err != nil || reset.Revision != 2 || reset.PINResetAt == nil || reset.Content != "ksp1.k1.one" {
		t.Fatalf("reset = %+v, %v", reset, err)
	}
	written, err := db.PutSecretSettings(ctx, ann.ID, "ksp1.k1.new", testKeyID, 2)
	if err != nil || written.PINResetAt != nil || written.Revision != 3 {
		t.Errorf("after a reset = %+v, %v", written, err)
	}
}

func TestResettingTheKeyDeletesTheSecretSettings(t *testing.T) {
	db := openTestDB(t)
	ctx := context.Background()
	ann := createUser(t, db, "ann@example.com")
	if _, err := db.PutSecretSettings(ctx, ann.ID, "ksp1.k1.one", testKeyID, 0); err != nil {
		t.Fatal(err)
	}
	if err := db.DeleteKey(ctx, ann.ID); err != nil {
		t.Fatal(err)
	}
	if s, err := db.SecretSettings(ctx, ann.ID); err != nil || s.Revision != 0 {
		t.Errorf("after a key reset = %+v, %v", s, err)
	}
}
