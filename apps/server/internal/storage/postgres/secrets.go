package postgres

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"

	"konspecter/server/internal/secrets"
)

const secretColumns = `content, revision, pin_reset_at, updated_at`

func scanSecrets(row pgx.Row) (secrets.Settings, error) {
	var s secrets.Settings
	err := row.Scan(&s.Content, &s.Revision, &s.PINResetAt, &s.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return secrets.Settings{}, nil
	}
	return s, err
}

// SecretSettings returns the user's Secrets settings; the zero value when no
// device has sent any.
func (db *DB) SecretSettings(ctx context.Context, userID string) (secrets.Settings, error) {
	s, err := scanSecrets(db.pool.QueryRow(ctx, `SELECT `+secretColumns+` FROM secret_settings WHERE user_id = $1`, userID))
	if err != nil {
		return secrets.Settings{}, fmt.Errorf("find secrets settings: %w", err)
	}
	return s, nil
}

// SecretsRevision returns the revision of the user's Secrets settings, 0
// when there are none.
func (db *DB) SecretsRevision(ctx context.Context, userID string) (int64, error) {
	var revision int64
	err := db.pool.QueryRow(ctx, `SELECT revision FROM secret_settings WHERE user_id = $1`, userID).Scan(&revision)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, nil
	}
	if err != nil {
		return 0, fmt.Errorf("find secrets revision: %w", err)
	}
	return revision, nil
}

// PutSecretSettings stores the user's Secrets settings, encrypted with
// keyID, over the revision base (0: there are none yet). Another revision
// is a *secrets.ConflictError with the current settings; a key that is not
// the account's is notes.ErrKeyMismatch or notes.ErrEncryptionRequired, as
// for a note. The write clears a PIN reset: it is the owner's newer word.
func (db *DB) PutSecretSettings(ctx context.Context, userID, content, keyID string, base int64) (secrets.Settings, error) {
	var stored secrets.Settings
	err := pgx.BeginFunc(ctx, db.pool, func(tx pgx.Tx) error {
		// The user's lock, which a key reset takes too: the key cannot change
		// between the check and the write.
		if err := lockUser(ctx, tx, userID); err != nil {
			return err
		}
		if err := checkKey(ctx, tx, userID, keyID); err != nil {
			return err
		}
		current, err := scanSecrets(tx.QueryRow(ctx, `SELECT `+secretColumns+` FROM secret_settings WHERE user_id = $1`, userID))
		if err != nil {
			return fmt.Errorf("find secrets settings: %w", err)
		}
		if current.Revision != base {
			return &secrets.ConflictError{Current: current}
		}
		stored, err = scanSecrets(tx.QueryRow(ctx, `
			INSERT INTO secret_settings (user_id, content, revision) VALUES ($1, $2, $3)
			ON CONFLICT (user_id) DO UPDATE SET content = EXCLUDED.content, revision = EXCLUDED.revision,
				pin_reset_at = NULL, updated_at = now()
			RETURNING `+secretColumns,
			userID, content, base+1))
		return err
	})
	if err != nil {
		var conflict *secrets.ConflictError
		if errors.As(err, &conflict) {
			return secrets.Settings{}, err
		}
		return secrets.Settings{}, fmt.Errorf("store secrets settings: %w", err)
	}
	return stored, nil
}

// ResetSecretPIN marks the user's Secrets settings so that every device
// drops their PIN, and returns them; the zero value when there are none
// (nothing to reset).
func (db *DB) ResetSecretPIN(ctx context.Context, userID string) (secrets.Settings, error) {
	s, err := scanSecrets(db.pool.QueryRow(ctx, `
		UPDATE secret_settings SET pin_reset_at = now(), revision = revision + 1, updated_at = now()
		WHERE user_id = $1
		RETURNING `+secretColumns, userID))
	if err != nil {
		return secrets.Settings{}, fmt.Errorf("reset secrets PIN: %w", err)
	}
	return s, nil
}
