package secrets

import (
	"strings"
	"testing"
)

func TestParseContentNamesTheKey(t *testing.T) {
	keyID, err := ParseContent("ksp1.k1." + strings.Repeat("A", 40))
	if err != nil || keyID != "k1" {
		t.Errorf("ParseContent = %q, %v; want k1", keyID, err)
	}
}

func TestParseContentRefusesPlainTextAndTooMuch(t *testing.T) {
	cases := []struct {
		name    string
		content string
	}{
		{"plain text", `{"pin":null}`},
		{"too large", "ksp1.k1." + strings.Repeat("A", MaxContentBytes)},
	}
	for _, c := range cases {
		if _, err := ParseContent(c.content); err == nil {
			t.Errorf("%s: ParseContent accepted it", c.name)
		}
	}
}
