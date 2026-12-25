package shares

import (
	"reflect"
	"strings"
	"testing"

	"konspecter/server/internal/auth"
)

func TestParsePeople(t *testing.T) {
	owner := auth.User{ID: "11111111-1111-4111-8111-111111111111", Email: "ada@example.com"}
	const bob = "22222222-2222-4222-8222-222222222222"
	people, bad := ParsePeople([]string{
		" Bob@Example.com", "bob@example.com", strings.ToUpper(bob), "carol", "", "ADA@example.com", owner.ID,
	}, owner)
	if want := []Invitee{{Email: "bob@example.com"}, {UserID: bob}}; !reflect.DeepEqual(people, want) {
		t.Errorf("people = %v; want %v", people, want)
	}
	if want := []string{"carol", "", "ADA@example.com", owner.ID}; !reflect.DeepEqual(bad, want) {
		t.Errorf("bad = %q; want %q", bad, want)
	}
}

func TestItemsAreANoteOrATag(t *testing.T) {
	cases := []struct {
		name string
		item Item
		ok   bool
	}{
		{"a note", Item{NoteID: "n1", Title: "Maps"}, true},
		{"a note without a title", Item{NoteID: "n1"}, true},
		{"a tag", Item{Tag: "история", Title: "#история"}, true},
		{"neither", Item{Title: "x"}, false},
		{"both", Item{NoteID: "n1", Tag: "java"}, false},
		{"a bad note id", Item{NoteID: "a/b"}, false},
		{"a chain", Item{Tag: "java#streams"}, false},
		{"a tag with a space", Item{Tag: "a b"}, false},
		{"a title of two lines", Item{Tag: "java", Title: "a\nb"}, false},
		{"a long title", Item{Tag: "java", Title: strings.Repeat("я", 301)}, false},
	}
	for _, c := range cases {
		if err := c.item.Validate(); (err == nil) != c.ok {
			t.Errorf("%s: %v; want ok %v", c.name, err, c.ok)
		}
	}
}

func TestCopiesAreText(t *testing.T) {
	if err := ValidateMarkdown("# Maps\n\nтекст"); err != nil {
		t.Error(err)
	}
	for _, bad := range []string{"a\x00b", "\xff", strings.Repeat("a", MaxMarkdownBytes+1)} {
		if ValidateMarkdown(bad) == nil {
			t.Errorf("%.10q was accepted", bad)
		}
	}
}
