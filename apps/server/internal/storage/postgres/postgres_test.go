package postgres

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"os"
	"strings"
	"sync"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"konspecter/server/internal/auth"
	"konspecter/server/internal/keys"
	"konspecter/server/internal/notes"
)

// openTestDB connects to KONSPECTER_TEST_DATABASE_URL and gives the test its
// own freshly migrated schema, dropped afterwards. Without the variable the
// test is skipped.
func openTestDB(t *testing.T) *DB {
	t.Helper()
	url := os.Getenv("KONSPECTER_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("KONSPECTER_TEST_DATABASE_URL is not set")
	}
	ctx := context.Background()

	suffix := make([]byte, 6)
	if _, err := rand.Read(suffix); err != nil {
		t.Fatal(err)
	}
	schema := "test_" + hex.EncodeToString(suffix)

	admin, err := pgx.Connect(ctx, url)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	if _, err := admin.Exec(ctx, "CREATE SCHEMA "+schema); err != nil {
		t.Fatalf("create schema: %v", err)
	}
	t.Cleanup(func() {
		_, _ = admin.Exec(context.Background(), "DROP SCHEMA "+schema+" CASCADE")
		_ = admin.Close(context.Background())
	})

	config, err := pgxpool.ParseConfig(url)
	if err != nil {
		t.Fatal(err)
	}
	config.ConnConfig.RuntimeParams["search_path"] = schema
	db, err := OpenConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(db.Close)
	if err := db.Migrate(ctx); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	return db
}

// testKeyID is the content key every test user has set up. The storage
// keeps a note's content as it is, so the tests use readable stand-ins.
const testKeyID = "k1"

// testQuota is the server's default quota in tests: more than any test stores.
const testQuota int64 = 1 << 30

func createUser(t *testing.T, db *DB, email string) auth.User {
	t.Helper()
	user, err := db.CreateUser(context.Background(), email)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.PutKey(context.Background(), user.ID, testKey(testKeyID), nil); err != nil {
		t.Fatal(err)
	}
	return user
}

func testKey(id string) keys.Key {
	b64 := func(n int) string { return base64.RawURLEncoding.EncodeToString(make([]byte, n)) }
	return keys.Key{ID: id, KDF: keys.KDF, Iterations: 600_000, Salt: b64(16), WrappedKey: b64(60), RecoveryWrappedKey: b64(60)}
}

func TestMigrateIsIdempotent(t *testing.T) {
	db := openTestDB(t)
	ctx := context.Background()
	if err := db.Migrate(ctx); err != nil {
		t.Fatalf("second Migrate: %v", err)
	}
	names, err := db.migrationNames(ctx)
	if err != nil {
		t.Fatal(err)
	}
	want := []string{"001_initial.sql", "002_sync.sql", "003_accounts.sql", "004_identities.sql", "005_devices.sql", "006_e2e.sql", "007_connect_codes.sql", "008_locale.sql", "009_entitlements.sql", "010_connect_key.sql", "011_free_sync.sql", "012_sync_quota.sql", "013_device_wipe.sql", "014_note_folder.sql", "015_secret_settings.sql", "016_shares.sql"}
	if strings.Join(names, ",") != strings.Join(want, ",") {
		t.Errorf("applied migrations = %v, want %v", names, want)
	}
}

func TestMigrateConcurrently(t *testing.T) {
	db := openTestDB(t)
	var wg sync.WaitGroup
	errs := make(chan error, 4)
	for range 4 {
		wg.Go(func() { errs <- db.Migrate(context.Background()) })
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		if err != nil {
			t.Errorf("concurrent Migrate: %v", err)
		}
	}
}

func TestUsersAndTokens(t *testing.T) {
	db := openTestDB(t)
	ctx := context.Background()

	user := createUser(t, db, "Ada@Example.com")
	if user.Email != "ada@example.com" || user.ID == "" {
		t.Errorf("created user = %+v", user)
	}
	if _, err := db.CreateUser(ctx, "ada@example.com"); !errors.Is(err, ErrUserExists) {
		t.Errorf("duplicate user error = %v", err)
	}
	if found, err := db.UserByEmail(ctx, "ADA@example.com"); err != nil || found != user {
		t.Errorf("UserByEmail = %+v, %v", found, err)
	}
	if _, err := db.UserByEmail(ctx, "nobody@example.com"); !errors.Is(err, ErrUserNotFound) {
		t.Errorf("missing user error = %v", err)
	}

	token, err := db.CreateToken(ctx, user.ID)
	if err != nil {
		t.Fatal(err)
	}
	if got, err := db.DeviceByToken(ctx, token, ""); err != nil || got.User != user || got.ID == "" {
		t.Errorf("DeviceByToken = %+v, %v", got, err)
	}
	if _, err := db.DeviceByToken(ctx, "ksp_unknown", ""); !errors.Is(err, auth.ErrUnauthorized) {
		t.Errorf("unknown token error = %v", err)
	}
	var stored int
	if err := db.pool.QueryRow(ctx, `SELECT count(*) FROM devices WHERE token_hash = $1`, []byte(token)).Scan(&stored); err != nil || stored != 0 {
		t.Errorf("plaintext token stored (count %d, %v)", stored, err)
	}
}

func TestNotesKeepTheirFolder(t *testing.T) {
	db := openTestDB(t)
	ctx := context.Background()
	user := createUser(t, db, "ada@example.com")

	created, err := db.CreateNote(ctx, user.ID, "n1", "v1", testKeyID, testQuota, "ksp1.k1.work")
	if err != nil || created.Folder != "ksp1.k1.work" {
		t.Fatalf("created = %+v, %v", created, err)
	}
	// No folder sent (an older app): the note keeps its own.
	kept, err := db.UpdateNote(ctx, user.ID, "n1", "v2", testKeyID, 1, testQuota, nil)
	if err != nil || kept.Folder != "ksp1.k1.work" {
		t.Errorf("update without a folder = %+v, %v", kept, err)
	}
	home := "ksp1.k1.home"
	moved, err := db.UpdateNote(ctx, user.ID, "n1", "v3", testKeyID, 2, testQuota, &home)
	if err != nil || moved.Folder != home {
		t.Errorf("update with a folder = %+v, %v", moved, err)
	}
	if changed, _, _ := db.Changes(ctx, user.ID, 0, 10); len(changed) != 1 || changed[0].Folder != home {
		t.Errorf("changes = %+v", changed)
	}
	deleted, err := db.DeleteNote(ctx, user.ID, "n1", 3, notes.LeftFolder{})
	if err != nil || deleted.Folder != "" {
		t.Errorf("deleted = %+v, %v (the folder goes with the content)", deleted, err)
	}
	plain, err := db.CreateNote(ctx, user.ID, "n2", "x", testKeyID, testQuota, "")
	if err != nil || plain.Folder != "" {
		t.Errorf("a note without a folder = %+v, %v", plain, err)
	}
	// A note deleted with its folder disconnected keeps the folder, under its own key only.
	plans := "ksp1.k1.plans"
	for _, id := range []string{"n3", "n4"} {
		if _, err := db.CreateNote(ctx, user.ID, id, "x", testKeyID, testQuota, plans); err != nil {
			t.Fatal(err)
		}
	}
	left, err := db.DeleteNote(ctx, user.ID, "n3", 1, notes.LeftFolder{Folder: plans, KeyID: testKeyID})
	if err != nil || left.Folder != plans || !left.Deleted() {
		t.Errorf("deleted with its folder = %+v, %v", left, err)
	}
	other, err := db.DeleteNote(ctx, user.ID, "n4", 1, notes.LeftFolder{Folder: "ksp1.k0.plans", KeyID: "k0"})
	if err != nil || other.Folder != "" {
		t.Errorf("deleted with a folder under another key = %+v, %v", other, err)
	}
}

func TestNoteLifecycle(t *testing.T) {
	db := openTestDB(t)
	ctx := context.Background()
	user := createUser(t, db, "ada@example.com")

	created, err := db.CreateNote(ctx, user.ID, "n1", "# One", testKeyID, testQuota, "")
	if err != nil {
		t.Fatal(err)
	}
	if created.Revision != 1 || created.Content != "# One" || created.Deleted() {
		t.Errorf("created = %+v", created)
	}
	var conflict *notes.ConflictError
	if _, err := db.CreateNote(ctx, user.ID, "n1", "again", testKeyID, testQuota, ""); !errors.As(err, &conflict) || conflict.Current.Content != "# One" || conflict.Current.Revision != 1 {
		t.Errorf("duplicate create error = %v, want ConflictError with the current note", err)
	}

	updated, err := db.UpdateNote(ctx, user.ID, "n1", "# One, edited", testKeyID, 1, testQuota, nil)
	if err != nil {
		t.Fatal(err)
	}
	if updated.Revision != 2 || updated.Content != "# One, edited" || !updated.UpdatedAt.After(created.UpdatedAt) && !updated.UpdatedAt.Equal(created.UpdatedAt) {
		t.Errorf("updated = %+v", updated)
	}

	got, err := db.GetNote(ctx, user.ID, "n1")
	if err != nil || got.Revision != 2 {
		t.Errorf("GetNote = %+v, %v", got, err)
	}
	list, err := db.ListNotes(ctx, user.ID)
	if err != nil || len(list) != 1 || list[0].ID != "n1" {
		t.Errorf("ListNotes = %+v, %v", list, err)
	}

	deleted, err := db.DeleteNote(ctx, user.ID, "n1", 2, notes.LeftFolder{})
	if err != nil {
		t.Fatal(err)
	}
	if !deleted.Deleted() || deleted.Revision != 3 || deleted.Content != "" {
		t.Errorf("deleted = %+v (the content must be cleared, to free its space)", deleted)
	}
	if _, err := db.GetNote(ctx, user.ID, "n1"); !errors.Is(err, notes.ErrNotFound) {
		t.Errorf("GetNote after delete error = %v", err)
	}
	if list, _ := db.ListNotes(ctx, user.ID); len(list) != 0 {
		t.Errorf("deleted note listed: %+v", list)
	}
}

func TestStaleRevisionsConflict(t *testing.T) {
	db := openTestDB(t)
	ctx := context.Background()
	user := createUser(t, db, "ada@example.com")
	if _, err := db.CreateNote(ctx, user.ID, "n1", "v1", testKeyID, testQuota, ""); err != nil {
		t.Fatal(err)
	}
	if _, err := db.UpdateNote(ctx, user.ID, "n1", "v2 from device A", testKeyID, 1, testQuota, nil); err != nil {
		t.Fatal(err)
	}

	_, err := db.UpdateNote(ctx, user.ID, "n1", "v2 from device B", testKeyID, 1, testQuota, nil)
	var conflict *notes.ConflictError
	if !errors.As(err, &conflict) {
		t.Fatalf("stale update error = %v, want ConflictError", err)
	}
	if conflict.Current.Revision != 2 || conflict.Current.Content != "v2 from device A" {
		t.Errorf("conflict current = %+v", conflict.Current)
	}
	if _, err := db.DeleteNote(ctx, user.ID, "n1", 1, notes.LeftFolder{}); !errors.As(err, &conflict) {
		t.Errorf("stale delete error = %v", err)
	}

	if _, err := db.DeleteNote(ctx, user.ID, "n1", 2, notes.LeftFolder{}); err != nil {
		t.Fatal(err)
	}
	_, err = db.UpdateNote(ctx, user.ID, "n1", "stale edit after delete", testKeyID, 2, testQuota, nil)
	if !errors.As(err, &conflict) || !conflict.Current.Deleted() || conflict.Current.Revision != 3 {
		t.Errorf("stale update of deleted note error = %v, want conflict with deleted current", err)
	}
	if _, err := db.DeleteNote(ctx, user.ID, "n1", 3, notes.LeftFolder{}); !errors.As(err, &conflict) || !conflict.Current.Deleted() {
		t.Errorf("delete of deleted note error = %v, want conflict", err)
	}
	if _, err := db.UpdateNote(ctx, user.ID, "missing", "x", testKeyID, 1, testQuota, nil); !errors.Is(err, notes.ErrNotFound) {
		t.Errorf("update of missing note error = %v", err)
	}
}

func TestDeletedNotes(t *testing.T) {
	db := openTestDB(t)
	ctx := context.Background()
	user := createUser(t, db, "ada@example.com")
	if _, err := db.CreateNote(ctx, user.ID, "n1", "v1", testKeyID, testQuota, ""); err != nil {
		t.Fatal(err)
	}
	deleted, err := db.DeleteNote(ctx, user.ID, "n1", 1, notes.LeftFolder{})
	if err != nil {
		t.Fatal(err)
	}

	// Creating over a tombstone conflicts, with the tombstone (its content
	// cleared) as current.
	_, err = db.CreateNote(ctx, user.ID, "n1", "again", testKeyID, testQuota, "")
	var conflict *notes.ConflictError
	if !errors.As(err, &conflict) || !conflict.Current.Deleted() || conflict.Current.Revision != 2 || conflict.Current.Content != "" {
		t.Fatalf("create over tombstone error = %v, want ConflictError with the tombstone", err)
	}

	// An edit at the tombstone's revision restores the note (edits beat deletions).
	restored, err := db.UpdateNote(ctx, user.ID, "n1", "v2, restored", testKeyID, 2, testQuota, nil)
	if err != nil {
		t.Fatalf("restore: %v", err)
	}
	if restored.Deleted() || restored.Revision != 3 || restored.Content != "v2, restored" || restored.UpdatedAt.Before(deleted.UpdatedAt) {
		t.Errorf("restored = %+v", restored)
	}
	if got, err := db.GetNote(ctx, user.ID, "n1"); err != nil || got.Content != "v2, restored" {
		t.Errorf("GetNote after restore = %+v, %v", got, err)
	}
	if list, _ := db.ListNotes(ctx, user.ID); len(list) != 1 {
		t.Errorf("restored note not listed: %+v", list)
	}

	// The failed create took no sequence number; each change is in the log.
	changed, cursor, err := db.Changes(ctx, user.ID, 2, 10)
	if err != nil || len(changed) != 1 || changed[0].Deleted() || cursor != 3 {
		t.Errorf("Changes after restore = %+v, %d, %v", changed, cursor, err)
	}
	rows, err := db.pool.Query(ctx, `SELECT operation FROM sync_changes WHERE user_id = $1 ORDER BY seq`, user.ID)
	if err != nil {
		t.Fatal(err)
	}
	operations, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil || strings.Join(operations, ",") != "create,delete,update" {
		t.Errorf("sync_changes = %v, %v", operations, err)
	}
}

func TestConcurrentUpdatesOnlyOneWins(t *testing.T) {
	db := openTestDB(t)
	ctx := context.Background()
	user := createUser(t, db, "ada@example.com")
	if _, err := db.CreateNote(ctx, user.ID, "n1", "v1", testKeyID, testQuota, ""); err != nil {
		t.Fatal(err)
	}

	var wg sync.WaitGroup
	results := make(chan error, 8)
	for i := range 8 {
		wg.Go(func() {
			_, err := db.UpdateNote(ctx, user.ID, "n1", "writer "+string(rune('a'+i)), testKeyID, 1, testQuota, nil)
			results <- err
		})
	}
	wg.Wait()
	close(results)
	wins, conflicts := 0, 0
	for err := range results {
		var conflict *notes.ConflictError
		switch {
		case err == nil:
			wins++
		case errors.As(err, &conflict):
			conflicts++
		default:
			t.Errorf("unexpected error: %v", err)
		}
	}
	if wins != 1 || conflicts != 7 {
		t.Errorf("wins = %d, conflicts = %d; want 1 and 7", wins, conflicts)
	}
}

func TestUsersCannotSeeEachOthersNotes(t *testing.T) {
	db := openTestDB(t)
	ctx := context.Background()
	ada := createUser(t, db, "ada@example.com")
	bob := createUser(t, db, "bob@example.com")
	if _, err := db.CreateNote(ctx, ada.ID, "shared-id", "Ada's", testKeyID, testQuota, ""); err != nil {
		t.Fatal(err)
	}
	if _, err := db.GetNote(ctx, bob.ID, "shared-id"); !errors.Is(err, notes.ErrNotFound) {
		t.Errorf("Bob read Ada's note: %v", err)
	}
	if _, err := db.CreateNote(ctx, bob.ID, "shared-id", "Bob's", testKeyID, testQuota, ""); err != nil {
		t.Errorf("same id for another user: %v", err)
	}
	if _, err := db.UpdateNote(ctx, bob.ID, "shared-id", "overwrite", testKeyID, 1, testQuota, nil); err != nil {
		t.Fatal(err)
	}
	if got, _ := db.GetNote(ctx, ada.ID, "shared-id"); got.Content != "Ada's" {
		t.Errorf("Ada's note changed to %q", got.Content)
	}
}

func TestChangesAreIncrementalAndOrdered(t *testing.T) {
	db := openTestDB(t)
	ctx := context.Background()
	user := createUser(t, db, "ada@example.com")
	other := createUser(t, db, "bob@example.com")

	if _, err := db.CreateNote(ctx, user.ID, "a", "A", testKeyID, testQuota, ""); err != nil {
		t.Fatal(err)
	}
	if _, err := db.CreateNote(ctx, user.ID, "b", "B", testKeyID, testQuota, ""); err != nil {
		t.Fatal(err)
	}
	if _, err := db.CreateNote(ctx, other.ID, "x", "not Ada's", testKeyID, testQuota, ""); err != nil {
		t.Fatal(err)
	}

	all, cursor, err := db.Changes(ctx, user.ID, 0, 10)
	if err != nil || len(all) != 2 || all[0].ID != "a" || all[1].ID != "b" || cursor != 2 {
		t.Fatalf("Changes = %+v, %d, %v", all, cursor, err)
	}

	if _, err := db.UpdateNote(ctx, user.ID, "a", "A2", testKeyID, 1, testQuota, nil); err != nil {
		t.Fatal(err)
	}
	if _, err := db.DeleteNote(ctx, user.ID, "b", 1, notes.LeftFolder{}); err != nil {
		t.Fatal(err)
	}
	// A failed (conflicting) change must not consume a sequence number.
	if _, err := db.UpdateNote(ctx, user.ID, "a", "stale", testKeyID, 1, testQuota, nil); err == nil {
		t.Fatal("stale update succeeded")
	}

	since, next, err := db.Changes(ctx, user.ID, cursor, 10)
	if err != nil || len(since) != 2 || next != 4 {
		t.Fatalf("Changes since %d = %+v, %d, %v", cursor, since, next, err)
	}
	if since[0].ID != "a" || since[0].Content != "A2" || since[1].ID != "b" || !since[1].Deleted() {
		t.Errorf("changes = %+v", since)
	}
	if empty, same, _ := db.Changes(ctx, user.ID, next, 10); len(empty) != 0 || same != next {
		t.Errorf("no new changes: %+v, %d", empty, same)
	}

	page, pageCursor, _ := db.Changes(ctx, user.ID, 0, 1)
	if len(page) != 1 || pageCursor != 3 {
		t.Errorf("limited page = %+v, cursor %d", page, pageCursor)
	}

	var logged int
	if err := db.pool.QueryRow(ctx, `SELECT count(*) FROM sync_changes WHERE user_id = $1`, user.ID).Scan(&logged); err != nil || logged != 4 {
		t.Errorf("sync_changes rows = %d, %v; want 4", logged, err)
	}
}

func TestRevokingTokens(t *testing.T) {
	db := openTestDB(t)
	ctx := context.Background()
	user := createUser(t, db, "ada@example.com")
	first, _ := db.CreateToken(ctx, user.ID)
	second, _ := db.CreateToken(ctx, user.ID)

	if err := db.RevokeToken(ctx, first); err != nil {
		t.Fatal(err)
	}
	if _, err := db.DeviceByToken(ctx, first, ""); !errors.Is(err, auth.ErrUnauthorized) {
		t.Errorf("revoked token still works: %v", err)
	}
	if _, err := db.DeviceByToken(ctx, second, ""); err != nil {
		t.Errorf("other token revoked too: %v", err)
	}
	if count, err := db.RevokeUserTokens(ctx, user.ID); err != nil || count != 1 {
		t.Errorf("RevokeUserTokens = %d, %v", count, err)
	}
	if _, err := db.DeviceByToken(ctx, second, ""); !errors.Is(err, auth.ErrDeviceRevoked) {
		t.Errorf("token survived RevokeUserTokens: %v", err)
	}
}

func TestTheQuotaBoundsWhatAnAccountStores(t *testing.T) {
	db := openTestDB(t)
	ctx := context.Background()
	user := createUser(t, db, "ada@example.com")
	other := createUser(t, db, "bob@example.com")
	const quota = 10
	if _, err := db.CreateNote(ctx, user.ID, "a", "123456", testKeyID, quota, ""); err != nil {
		t.Fatal(err)
	}
	if _, err := db.CreateNote(ctx, other.ID, "x", "0123456789", testKeyID, quota, ""); err != nil {
		t.Fatalf("another account's notes counted: %v", err)
	}
	if _, err := db.CreateNote(ctx, user.ID, "b", "12345", testKeyID, quota, ""); !errors.Is(err, notes.ErrQuotaExceeded) {
		t.Errorf("create past the quota error = %v; want ErrQuotaExceeded", err)
	}
	if _, err := db.CreateNote(ctx, user.ID, "b", "1234", testKeyID, quota, ""); err != nil {
		t.Fatalf("create up to the quota: %v", err)
	}
	if _, err := db.UpdateNote(ctx, user.ID, "a", "1234567", testKeyID, 1, quota, nil); !errors.Is(err, notes.ErrQuotaExceeded) {
		t.Errorf("update past the quota error = %v; want ErrQuotaExceeded", err)
	}
	if got, err := db.Storage(ctx, user.ID, quota); err != nil || got != (notes.Storage{Used: 10, Quota: 10}) {
		t.Errorf("Storage = %+v, %v; want 10 of 10", got, err)
	}

	// A quota of its own wins over the default; lowered below the usage, edits
	// that do not grow and deletions still go through, and deleting frees space.
	small := int64(4)
	if err := db.SetQuota(ctx, user.ID, &small); err != nil {
		t.Fatal(err)
	}
	if _, err := db.UpdateNote(ctx, user.ID, "a", "12", testKeyID, 1, quota, nil); err != nil {
		t.Errorf("shrinking over the quota: %v", err)
	}
	if _, err := db.DeleteNote(ctx, user.ID, "b", 1, notes.LeftFolder{}); err != nil {
		t.Errorf("deleting over the quota: %v", err)
	}
	if got, err := db.Storage(ctx, user.ID, quota); err != nil || got != (notes.Storage{Used: 2, Quota: 4}) {
		t.Errorf("Storage after shrinking and deleting = %+v, %v; want 2 of 4", got, err)
	}
	if err := db.SetQuota(ctx, user.ID, nil); err != nil {
		t.Fatal(err)
	}
	if got, err := db.Storage(ctx, user.ID, quota); err != nil || got.Quota != quota {
		t.Errorf("Storage with the default again = %+v, %v", got, err)
	}
	if err := db.SetQuota(ctx, "00000000-0000-0000-0000-000000000000", nil); !errors.Is(err, ErrUserNotFound) {
		t.Errorf("SetQuota of no one = %v; want ErrUserNotFound", err)
	}
}
