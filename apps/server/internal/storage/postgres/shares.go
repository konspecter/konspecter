package postgres

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"

	"konspecter/server/internal/notes"
	"konspecter/server/internal/shares"
)

// Locks: a change to an owner's shares first locks the owner's users row
// (lockOwner), as the owner's note writes do, and moves the revisions of
// everyone it concerns last (moveShares), in id order. Nothing waits for a
// users row after that, so owners sharing with each other do not deadlock.

// lockOwner makes the owner's share changes and note writes wait for each
// other. Unlike lockUser it lets others name the user meanwhile (a foreign
// key to the row), which two people inviting each other do.
func lockOwner(ctx context.Context, tx pgx.Tx, ownerID string) error {
	if _, err := tx.Exec(ctx, `SELECT 1 FROM users WHERE id = $1 FOR NO KEY UPDATE`, ownerID); err != nil {
		return fmt.Errorf("lock user: %w", err)
	}
	return nil
}

// moveShares moves the shares revision of the users, so their devices read
// their shares again. It must be the transaction's last lock.
func moveShares(ctx context.Context, tx pgx.Tx, userIDs []string) error {
	_, err := tx.Exec(ctx, `INSERT INTO share_revisions (user_id, revision)
		SELECT DISTINCT id, 1 FROM unnest($1::uuid[]) AS id ORDER BY id
		ON CONFLICT (user_id) DO UPDATE SET revision = share_revisions.revision + 1`, userIDs)
	if err != nil {
		return fmt.Errorf("move shares revisions: %w", err)
	}
	return nil
}

func collectIDs(rows pgx.Rows, err error) ([]string, error) {
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowTo[string])
}

// invitedUsers returns the accounts a share is with, invited or accepted.
func invitedUsers(ctx context.Context, tx pgx.Tx, shareID string) ([]string, error) {
	ids, err := collectIDs(tx.Query(ctx, `SELECT DISTINCT u.id::text FROM share_people p
		JOIN users u ON u.id = p.user_id OR (p.user_id IS NULL AND u.email = p.email)
		WHERE p.share_id = $1`, shareID))
	if err != nil {
		return nil, fmt.Errorf("list invited users: %w", err)
	}
	return ids, nil
}

// ShareReaders returns the accounts the user shares anything with, invited
// or accepted.
func (db *DB) ShareReaders(ctx context.Context, ownerID string) ([]string, error) {
	return shareReaders(ctx, db.pool, ownerID)
}

type rowsQuerier interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
}

func shareReaders(ctx context.Context, q rowsQuerier, ownerID string) ([]string, error) {
	ids, err := collectIDs(q.Query(ctx, `SELECT DISTINCT u.id::text FROM shares s
		JOIN share_people p ON p.share_id = s.id
		JOIN users u ON u.id = p.user_id OR (p.user_id IS NULL AND u.email = p.email)
		WHERE s.owner_id = $1`, ownerID))
	if err != nil {
		return nil, fmt.Errorf("list share readers: %w", err)
	}
	return ids, nil
}

// SharesRevision returns the revision of what the user shares and is
// offered, 0 when nothing ever was.
func (db *DB) SharesRevision(ctx context.Context, userID string) (int64, error) {
	return sharesRevision(ctx, db.pool, userID)
}

func sharesRevision(ctx context.Context, q querier, userID string) (int64, error) {
	var revision int64
	err := q.QueryRow(ctx, `SELECT revision FROM share_revisions WHERE user_id = $1`, userID).Scan(&revision)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, nil
	}
	if err != nil {
		return 0, fmt.Errorf("find shares revision: %w", err)
	}
	return revision, nil
}

// Shares returns everything the user shares and is offered, oldest first.
func (db *DB) Shares(ctx context.Context, userID string) (shares.Index, error) {
	var index shares.Index
	// One snapshot: the revision must be the one of the shares read with it.
	options := pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}
	err := pgx.BeginTxFunc(ctx, db.pool, options, func(tx pgx.Tx) error {
		var err error
		if index.Revision, err = sharesRevision(ctx, tx, userID); err != nil {
			return err
		}
		if index.Mine, err = ownShares(ctx, tx, userID); err != nil {
			return fmt.Errorf("list own shares: %w", err)
		}
		if index.Received, err = receivedShares(ctx, tx, userID); err != nil {
			return fmt.Errorf("list received shares: %w", err)
		}
		return nil
	})
	if err != nil {
		return shares.Index{}, fmt.Errorf("read shares: %w", err)
	}
	return index, nil
}

const shareColumns = `s.id::text, coalesce(s.note_id, ''), coalesce(s.tag, ''), s.title, s.created_at`

func ownShares(ctx context.Context, tx pgx.Tx, userID string) ([]shares.Mine, error) {
	rows, err := tx.Query(ctx, `SELECT `+shareColumns+` FROM shares s WHERE s.owner_id = $1 ORDER BY s.created_at, s.id`, userID)
	if err != nil {
		return nil, err
	}
	mine, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (shares.Mine, error) {
		var m shares.Mine
		err := row.Scan(&m.ID, &m.NoteID, &m.Tag, &m.Title, &m.CreatedAt)
		return m, err
	})
	if err != nil {
		return nil, err
	}
	for i := range mine {
		// The account of someone who has not accepted is not looked up: that
		// would tell the owner whether an address has one.
		rows, err := tx.Query(ctx, `SELECT p.id::text, coalesce(u.email, p.email, ''), coalesce(p.user_id::text, ''), coalesce(u.display_name, ''), p.accepted_at
			FROM share_people p LEFT JOIN users u ON u.id = p.user_id AND p.accepted_at IS NOT NULL
			WHERE p.share_id = $1 ORDER BY p.created_at, p.id`, mine[i].ID)
		if err != nil {
			return nil, err
		}
		mine[i].People, err = pgx.CollectRows(rows, func(row pgx.CollectableRow) (shares.Person, error) {
			var p shares.Person
			err := row.Scan(&p.ID, &p.Email, &p.UserID, &p.Name, &p.AcceptedAt)
			return p, err
		})
		if err != nil {
			return nil, err
		}
		if mine[i].Copies, err = copies(ctx, tx, mine[i].ID); err != nil {
			return nil, err
		}
	}
	return mine, nil
}

func receivedShares(ctx context.Context, tx pgx.Tx, userID string) ([]shares.Received, error) {
	// Someone invited both by address and by id is one person.
	rows, err := tx.Query(ctx, `SELECT `+shareColumns+`, o.id::text, o.email, o.display_name,
			bool_or(p.accepted_at IS NOT NULL)
		FROM users me
		JOIN share_people p ON p.user_id = me.id OR (p.user_id IS NULL AND p.email = me.email)
		JOIN shares s ON s.id = p.share_id
		JOIN users o ON o.id = s.owner_id
		WHERE me.id = $1
		GROUP BY s.id, o.id ORDER BY s.created_at, s.id`, userID)
	if err != nil {
		return nil, err
	}
	received, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (shares.Received, error) {
		var r shares.Received
		err := row.Scan(&r.ID, &r.NoteID, &r.Tag, &r.Title, &r.CreatedAt, &r.Owner.ID, &r.Owner.Email, &r.Owner.Name, &r.Accepted)
		return r, err
	})
	if err != nil {
		return nil, err
	}
	for i := range received {
		if !received[i].Accepted {
			continue
		}
		if received[i].Copies, err = copies(ctx, tx, received[i].ID); err != nil {
			return nil, err
		}
	}
	return received, nil
}

func copies(ctx context.Context, tx pgx.Tx, shareID string) ([]shares.Copy, error) {
	rows, err := tx.Query(ctx, `SELECT note_id, source_revision FROM shared_notes WHERE share_id = $1 ORDER BY note_id`, shareID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (shares.Copy, error) {
		var c shares.Copy
		err := row.Scan(&c.NoteID, &c.SourceRevision)
		return c, err
	})
}

// CreateShare shares the item with the people, or adds them when it is
// shared already. It returns the share's id and the users it concerns. A
// note the owner does not have is shares.ErrNotFound, an id no account has a
// *shares.UnknownPeopleError, and more than shares.MaxPeople
// shares.ErrTooManyPeople.
func (db *DB) CreateShare(ctx context.Context, ownerID string, item shares.Item, people []shares.Invitee) (id string, concerned []string, err error) {
	var emails, userIDs []string
	for _, person := range people {
		if person.UserID != "" {
			userIDs = append(userIDs, person.UserID)
		} else {
			emails = append(emails, person.Email)
		}
	}
	err = pgx.BeginFunc(ctx, db.pool, func(tx pgx.Tx) error {
		if err := lockOwner(ctx, tx, ownerID); err != nil {
			return err
		}
		if item.NoteID != "" {
			n, err := db.currentNote(ctx, tx, ownerID, item.NoteID)
			if errors.Is(err, notes.ErrNotFound) || err == nil && n.Deleted() {
				return shares.ErrNotFound
			}
			if err != nil {
				return err
			}
		}
		unknown, err := collectIDs(tx.Query(ctx, `SELECT id::text FROM unnest($1::uuid[]) AS id
			WHERE NOT EXISTS (SELECT 1 FROM users WHERE users.id = id.id)`, userIDs))
		if err != nil {
			return fmt.Errorf("check people: %w", err)
		}
		if len(unknown) > 0 {
			return &shares.UnknownPeopleError{IDs: unknown}
		}
		if id, err = upsertShare(ctx, tx, ownerID, item); err != nil {
			return err
		}
		// Whoever accepted already is not invited again under another name.
		_, err = tx.Exec(ctx, `INSERT INTO share_people (share_id, email)
			SELECT $1, email FROM unnest($2::text[]) AS email WHERE NOT EXISTS (
				SELECT 1 FROM share_people p JOIN users u ON u.id = p.user_id
				WHERE p.share_id = $1 AND p.accepted_at IS NOT NULL AND u.email = email.email)
			ON CONFLICT DO NOTHING`, id, emails)
		if err != nil {
			return fmt.Errorf("invite by address: %w", err)
		}
		_, err = tx.Exec(ctx, `INSERT INTO share_people (share_id, user_id)
			SELECT $1, id FROM unnest($2::uuid[]) AS id ON CONFLICT DO NOTHING`, id, userIDs)
		if err != nil {
			return fmt.Errorf("invite by id: %w", err)
		}
		var count int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM share_people WHERE share_id = $1`, id).Scan(&count); err != nil {
			return fmt.Errorf("count people: %w", err)
		}
		if count > shares.MaxPeople {
			return shares.ErrTooManyPeople
		}
		invited, err := invitedUsers(ctx, tx, id)
		if err != nil {
			return err
		}
		concerned = append(invited, ownerID)
		return moveShares(ctx, tx, concerned)
	})
	if err != nil {
		return "", nil, fmt.Errorf("share: %w", err)
	}
	return id, concerned, nil
}

func upsertShare(ctx context.Context, tx pgx.Tx, ownerID string, item shares.Item) (string, error) {
	var id string
	err := tx.QueryRow(ctx, `UPDATE shares SET title = $4
		WHERE owner_id = $1 AND (note_id = $2 OR tag = $3) RETURNING id::text`,
		ownerID, nullable(item.NoteID), nullable(item.Tag), item.Title).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		err = tx.QueryRow(ctx, `INSERT INTO shares (owner_id, note_id, tag, title) VALUES ($1, $2, $3, $4) RETURNING id::text`,
			ownerID, nullable(item.NoteID), nullable(item.Tag), item.Title).Scan(&id)
	}
	if err != nil {
		return "", fmt.Errorf("store share: %w", err)
	}
	return id, nil
}

// ownShare runs change on a share of the owner's, under the owner's lock,
// then moves the revisions of everyone the share was with. It returns them
// and the owner. Any other share is shares.ErrNotFound.
func (db *DB) ownShare(ctx context.Context, ownerID, shareID string, change func(pgx.Tx) error) ([]string, error) {
	if !validUUID(shareID) {
		return nil, shares.ErrNotFound
	}
	var concerned []string
	err := pgx.BeginFunc(ctx, db.pool, func(tx pgx.Tx) error {
		if err := lockOwner(ctx, tx, ownerID); err != nil {
			return err
		}
		var owned bool
		err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM shares WHERE id = $1 AND owner_id = $2)`, shareID, ownerID).Scan(&owned)
		if err != nil {
			return fmt.Errorf("find share: %w", err)
		}
		if !owned {
			return shares.ErrNotFound
		}
		invited, err := invitedUsers(ctx, tx, shareID)
		if err != nil {
			return err
		}
		if err := change(tx); err != nil {
			return err
		}
		concerned = append(invited, ownerID)
		return moveShares(ctx, tx, concerned)
	})
	if err != nil {
		return nil, err
	}
	return concerned, nil
}

// DeleteShare unshares: the copies and the invitations go. It returns the
// users it concerns.
func (db *DB) DeleteShare(ctx context.Context, ownerID, shareID string) ([]string, error) {
	concerned, err := db.ownShare(ctx, ownerID, shareID, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `DELETE FROM shares WHERE id = $1`, shareID)
		return err
	})
	if err != nil {
		return nil, fmt.Errorf("unshare: %w", err)
	}
	return concerned, nil
}

// RemoveSharePerson stops sharing with one person. A share left with no one
// goes, so no plain copy stays for nobody. It returns the users it concerns.
func (db *DB) RemoveSharePerson(ctx context.Context, ownerID, shareID, personID string) ([]string, error) {
	concerned, err := db.ownShare(ctx, ownerID, shareID, func(tx pgx.Tx) error {
		if !validUUID(personID) {
			return shares.ErrNotFound
		}
		tag, err := tx.Exec(ctx, `DELETE FROM share_people WHERE id = $1 AND share_id = $2`, personID, shareID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return shares.ErrNotFound
		}
		return deleteEmptyShares(ctx, tx, []string{shareID})
	})
	if err != nil {
		return nil, fmt.Errorf("remove person from share: %w", err)
	}
	return concerned, nil
}

func deleteEmptyShares(ctx context.Context, tx pgx.Tx, shareIDs []string) error {
	_, err := tx.Exec(ctx, `DELETE FROM shares WHERE id = ANY($1::uuid[])
		AND NOT EXISTS (SELECT 1 FROM share_people p WHERE p.share_id = shares.id)`, shareIDs)
	if err != nil {
		return fmt.Errorf("delete empty shares: %w", err)
	}
	return nil
}

// PutSharedNote stores the plain copy of a note in the owner's share, made
// from the note's revision. Only the current one is taken (shares.ErrStale
// otherwise), so a device that is behind never puts an older text back.
// Copies count towards the owner's quota (notes.ErrQuotaExceeded). It
// returns the users it concerns, none when the copy was there already.
func (db *DB) PutSharedNote(ctx context.Context, ownerID, shareID, noteID, markdown string, revision, defaultQuota int64) ([]string, error) {
	concerned, err := db.changeCopy(ctx, ownerID, shareID, noteID, revision, func(tx pgx.Tx) (bool, error) {
		var before, stored int64
		err := tx.QueryRow(ctx, `SELECT octet_length(markdown), source_revision FROM shared_notes
			WHERE share_id = $1 AND note_id = $2`, shareID, noteID).Scan(&before, &stored)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return false, fmt.Errorf("find copy: %w", err)
		}
		if stored == revision {
			return false, nil
		}
		storage, err := readStorage(ctx, tx, ownerID, defaultQuota)
		if err != nil {
			return false, err
		}
		if !storage.Allows(before, int64(len(markdown))) {
			return false, notes.ErrQuotaExceeded
		}
		_, err = tx.Exec(ctx, `INSERT INTO shared_notes (share_id, note_id, markdown, source_revision) VALUES ($1, $2, $3, $4)
			ON CONFLICT (share_id, note_id) DO UPDATE SET markdown = EXCLUDED.markdown,
				source_revision = EXCLUDED.source_revision, updated_at = now()`, shareID, noteID, markdown, revision)
		return true, err
	})
	if err != nil {
		return nil, fmt.Errorf("store shared note: %w", err)
	}
	return concerned, nil
}

// DeleteSharedNote withdraws a note's copy from the owner's share: at the
// note's current revision it no longer belongs there (shares.ErrStale
// otherwise). It returns the users it concerns, none when there was no copy.
func (db *DB) DeleteSharedNote(ctx context.Context, ownerID, shareID, noteID string, revision int64) ([]string, error) {
	concerned, err := db.changeCopy(ctx, ownerID, shareID, noteID, revision, func(tx pgx.Tx) (bool, error) {
		tag, err := tx.Exec(ctx, `DELETE FROM shared_notes WHERE share_id = $1 AND note_id = $2`, shareID, noteID)
		return tag.RowsAffected() > 0, err
	})
	if err != nil {
		return nil, fmt.Errorf("withdraw shared note: %w", err)
	}
	return concerned, nil
}

// errUnchanged rolls back a change that turned out to be none.
var errUnchanged = errors.New("nothing changed")

func (db *DB) changeCopy(ctx context.Context, ownerID, shareID, noteID string, revision int64, change func(pgx.Tx) (bool, error)) ([]string, error) {
	concerned, err := db.ownShare(ctx, ownerID, shareID, func(tx pgx.Tx) error {
		var current int64
		err := tx.QueryRow(ctx, `SELECT n.revision FROM shares s
			JOIN notes n ON n.user_id = s.owner_id AND n.id = $2 AND n.deleted_at IS NULL
			WHERE s.id = $1 AND (s.note_id IS NULL OR s.note_id = $2)`, shareID, noteID).Scan(&current)
		if errors.Is(err, pgx.ErrNoRows) {
			return shares.ErrNotFound
		}
		if err != nil {
			return fmt.Errorf("find note: %w", err)
		}
		if current != revision {
			return shares.ErrStale
		}
		changed, err := change(tx)
		if err == nil && !changed {
			return errUnchanged
		}
		return err
	})
	if errors.Is(err, errUnchanged) {
		return nil, nil
	}
	return concerned, err
}

// SharedNote returns the copy of a note shared with the user, who accepted
// the share, and the revision it was made from.
func (db *DB) SharedNote(ctx context.Context, userID, shareID, noteID string) (markdown string, revision int64, err error) {
	if !validUUID(shareID) {
		return "", 0, shares.ErrNotFound
	}
	err = db.pool.QueryRow(ctx, `SELECT c.markdown, c.source_revision FROM shared_notes c
		JOIN share_people p ON p.share_id = c.share_id
		WHERE c.share_id = $1 AND c.note_id = $2 AND p.user_id = $3 AND p.accepted_at IS NOT NULL`,
		shareID, noteID, userID).Scan(&markdown, &revision)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", 0, shares.ErrNotFound
	}
	if err != nil {
		return "", 0, fmt.Errorf("read shared note: %w", err)
	}
	return markdown, revision, nil
}

// AnswerShare accepts an invitation, or declines it; declining also leaves a
// share accepted before. It returns the users it concerns. A share the user
// is not invited to is shares.ErrNotFound.
func (db *DB) AnswerShare(ctx context.Context, userID, shareID string, accept bool) ([]string, error) {
	if !validUUID(shareID) {
		return nil, shares.ErrNotFound
	}
	concerned := []string{userID}
	err := pgx.BeginFunc(ctx, db.pool, func(tx pgx.Tx) error {
		var ownerID string
		// The share's row lock: unsharing and other answers wait.
		err := tx.QueryRow(ctx, `SELECT owner_id::text FROM shares WHERE id = $1 FOR UPDATE`, shareID).Scan(&ownerID)
		if errors.Is(err, pgx.ErrNoRows) {
			return shares.ErrNotFound
		}
		if err != nil {
			return fmt.Errorf("find share: %w", err)
		}
		// Every way the user was invited becomes one row, or none.
		var accepted *time.Time
		var rows int
		err = tx.QueryRow(ctx, `WITH mine AS (
				DELETE FROM share_people p USING users u
				WHERE p.share_id = $1 AND u.id = $2 AND (p.user_id = u.id OR (p.user_id IS NULL AND p.email = u.email))
				RETURNING p.accepted_at)
			SELECT count(*), min(accepted_at) FROM mine`, shareID, userID).Scan(&rows, &accepted)
		if err != nil {
			return fmt.Errorf("find invitation: %w", err)
		}
		if rows == 0 {
			return shares.ErrNotFound
		}
		if accept {
			_, err = tx.Exec(ctx, `INSERT INTO share_people (share_id, user_id, accepted_at)
				VALUES ($1, $2, coalesce($3, now()))`, shareID, userID, accepted)
		} else {
			err = deleteEmptyShares(ctx, tx, []string{shareID})
		}
		if err != nil {
			return err
		}
		concerned = append(concerned, ownerID)
		return moveShares(ctx, tx, concerned)
	})
	if err != nil {
		return nil, fmt.Errorf("answer share: %w", err)
	}
	return concerned, nil
}

// dropNoteFromShares ends the sharing of a note being deleted: its copies
// go, and its own share. Called under the owner's lock.
func dropNoteFromShares(ctx context.Context, tx pgx.Tx, ownerID, noteID string) error {
	ids, err := collectIDs(tx.Query(ctx, `SELECT s.id::text FROM shares s WHERE s.owner_id = $1 AND (s.note_id = $2
		OR EXISTS (SELECT 1 FROM shared_notes c WHERE c.share_id = s.id AND c.note_id = $2))`, ownerID, noteID))
	if err != nil {
		return fmt.Errorf("find the note's shares: %w", err)
	}
	if len(ids) == 0 {
		return nil
	}
	concerned := []string{ownerID}
	for _, id := range ids {
		invited, err := invitedUsers(ctx, tx, id)
		if err != nil {
			return err
		}
		concerned = append(concerned, invited...)
	}
	if _, err := tx.Exec(ctx, `DELETE FROM shared_notes WHERE share_id = ANY($1::uuid[]) AND note_id = $2`, ids, noteID); err != nil {
		return fmt.Errorf("delete the note's copies: %w", err)
	}
	if _, err := tx.Exec(ctx, `DELETE FROM shares WHERE owner_id = $1 AND note_id = $2`, ownerID, noteID); err != nil {
		return fmt.Errorf("delete the note's share: %w", err)
	}
	return moveShares(ctx, tx, concerned)
}

// dropShares ends everything the user shares and returns who it was shared
// with, for moveShares. Called under the user's lock.
func dropShares(ctx context.Context, tx pgx.Tx, ownerID string) ([]string, error) {
	readers, err := shareReaders(ctx, tx, ownerID)
	if err != nil {
		return nil, err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM shares WHERE owner_id = $1`, ownerID); err != nil {
		return nil, fmt.Errorf("delete shares: %w", err)
	}
	return readers, nil
}

// leaveShares takes the user out of what others share with them, and
// returns those owners, for moveShares. A share left with no one goes.
func leaveShares(ctx context.Context, tx pgx.Tx, userID string) ([]string, error) {
	rows, err := tx.Query(ctx, `DELETE FROM share_people p USING shares s
		WHERE s.id = p.share_id AND p.user_id = $1 RETURNING s.id::text, s.owner_id::text`, userID)
	if err != nil {
		return nil, fmt.Errorf("leave shares: %w", err)
	}
	var left, owners []string
	var shareID, ownerID string
	_, err = pgx.ForEachRow(rows, []any{&shareID, &ownerID}, func() error {
		left, owners = append(left, shareID), append(owners, ownerID)
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("leave shares: %w", err)
	}
	return owners, deleteEmptyShares(ctx, tx, left)
}
