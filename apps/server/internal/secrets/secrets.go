// Package secrets holds an account's Secrets settings as the server keeps
// them (ADR-035): the PIN that guards secret notes on screen, the secret
// tags and whether they are hidden in navigation, as one envelope encrypted
// with the content key like a note. Every device takes the same settings
// from it, so a PIN set on one is the PIN on all.
//
// The server never reads them. To reset a forgotten PIN it only marks the
// settings (PINResetAt): the devices then take them without their PIN.
package secrets

import (
	"fmt"
	"time"

	"konspecter/server/internal/notes"
)

// MaxContentBytes limits the envelope: a PIN's hash and a list of tags,
// encrypted and in base64url, take a few kilobytes.
const MaxContentBytes = 64 << 10

// Settings is the account's envelope. The zero value is none: no device has
// sent any (Revision 0).
type Settings struct {
	// Content is the envelope; the server cannot read it.
	Content string
	// Revision increases with every change, a PIN reset included.
	Revision int64
	// PINResetAt is set when the owner reset the PIN on the site since the
	// last write: the devices drop the PIN the envelope holds.
	PINResetAt *time.Time
	UpdatedAt  time.Time
}

// ConflictError means the settings changed since the revision the client
// sent; Current is what they are now.
type ConflictError struct {
	Current Settings
}

func (e *ConflictError) Error() string {
	return fmt.Sprintf("the secrets settings changed: they are at revision %d", e.Current.Revision)
}

// ParseContent checks an envelope's shape and size and returns the key id
// it names.
func ParseContent(content string) (keyID string, err error) {
	if len(content) > MaxContentBytes {
		return "", fmt.Errorf("the secrets settings are %d bytes; the limit is %d", len(content), MaxContentBytes)
	}
	keyID, err = notes.ParseEnvelope(content)
	if err != nil {
		return "", fmt.Errorf("secrets settings: %w", err)
	}
	return keyID, nil
}
