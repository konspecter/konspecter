// Package shares holds the rules for sharing notes with other people
// (ADR-036). An account shares one note, or every note under a tag, with
// people it names by email address or account id. They get an invitation,
// and once they accept it they read the notes; only the owner changes them.
//
// Shared notes are not end-to-end encrypted: the owner's app uploads a plain
// copy of each, beside the encrypted note, and the server hands it to the
// people who accepted. Unsharing deletes the copies.
package shares

import (
	"errors"
	"fmt"
	"regexp"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"konspecter/server/internal/auth"
	"konspecter/server/internal/notes"
)

// MaxMarkdownBytes limits one copy: the text a note's envelope has room for.
const MaxMarkdownBytes = 5 << 20

// MaxPeople is how many people one share may be with, invited ones included.
const MaxPeople = 50

const (
	maxTitleLength = 300
	maxTagLength   = 200
)

var (
	// ErrNotFound means there is no such share, note or person for the
	// account that asks: one it may not see is not told apart.
	ErrNotFound = errors.New("share not found")
	// ErrTooManyPeople means the share would be with more than MaxPeople.
	ErrTooManyPeople = errors.New("the share is with too many people")
	// ErrStale means the copy is not of the note's current revision: the
	// device must sync first.
	ErrStale = errors.New("the copy is not of the note's current revision")
)

// UnknownPeopleError names the account ids that no account has. Email
// addresses are never reported: that would tell who has an account.
type UnknownPeopleError struct {
	IDs []string
}

func (e *UnknownPeopleError) Error() string {
	return "no account has the id " + strings.Join(e.IDs, ", ")
}

// Item is what is shared: a note, or a tag with every note under it.
type Item struct {
	// NoteID or Tag is set, never both.
	NoteID string
	Tag    string
	// Title is what the invitation calls it.
	Title string
}

// Validate checks the item's shape.
func (i Item) Validate() error {
	if (i.NoteID == "") == (i.Tag == "") {
		return errors.New("share either a note or a tag")
	}
	if i.NoteID != "" {
		if err := notes.ValidateID(i.NoteID); err != nil {
			return err
		}
	}
	if utf8.RuneCountInString(i.Tag) > maxTagLength || strings.ContainsFunc(i.Tag, notInTag) {
		return errors.New("invalid tag")
	}
	if utf8.RuneCountInString(i.Title) > maxTitleLength || strings.ContainsFunc(i.Title, unicode.IsControl) {
		return fmt.Errorf("a title is one line of at most %d characters", maxTitleLength)
	}
	return nil
}

func notInTag(r rune) bool { return r == '#' || unicode.IsSpace(r) || unicode.IsControl(r) }

// ValidateMarkdown checks a copy's text: its size, and that PostgreSQL can
// store it (text holds no NUL).
func ValidateMarkdown(markdown string) error {
	if len(markdown) > MaxMarkdownBytes {
		return fmt.Errorf("note is %d bytes; the limit is %d", len(markdown), MaxMarkdownBytes)
	}
	if !utf8.ValidString(markdown) || strings.ContainsRune(markdown, 0) {
		return errors.New("the note is not text")
	}
	return nil
}

// Invitee is a person as the owner names them: Email or UserID is set.
type Invitee struct {
	Email  string
	UserID string
}

var uuidPattern = regexp.MustCompile(`^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$`)

// ParsePeople reads the people an owner names, each an email address or an
// account id, and drops repeated ones. Those that are neither, or are the
// owner, are returned as bad, as they were written.
func ParsePeople(written []string, owner auth.User) (people []Invitee, bad []string) {
	seen := map[Invitee]bool{}
	for _, text := range written {
		var person Invitee
		if id := strings.ToLower(strings.TrimSpace(text)); uuidPattern.MatchString(id) {
			person.UserID = id
		} else if email, err := auth.NormalizeEmail(text); err == nil {
			person.Email = email
		}
		if person == (Invitee{}) || person.UserID == owner.ID || person.Email == owner.Email {
			bad = append(bad, text)
			continue
		}
		if !seen[person] {
			seen[person] = true
			people = append(people, person)
		}
	}
	return people, bad
}

// Share is something an account shares.
type Share struct {
	ID string
	Item
	CreatedAt time.Time
}

// Person is one the owner shares with. Until they accept, all the owner
// knows is what they typed: Email or UserID.
type Person struct {
	ID         string
	Email      string
	UserID     string
	Name       string
	AcceptedAt *time.Time
}

// Copy names a shared note's plain copy and the revision of the note it was
// made from.
type Copy struct {
	NoteID         string
	SourceRevision int64
}

// Mine is a share as its owner sees it.
type Mine struct {
	Share
	People []Person
	Copies []Copy
}

// Received is a share as a person it is with sees it: an invitation until
// it is accepted, without copies.
type Received struct {
	Share
	Owner    auth.User
	Accepted bool
	Copies   []Copy
}

// Index is everything an account shares and is offered. The copies' texts
// are read one by one.
type Index struct {
	Revision int64
	Mine     []Mine
	Received []Received
}
