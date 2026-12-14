package httpapi

import (
	"fmt"
	"net/http"
	"testing"
)

func secretsBody(text string, base int) string {
	return fmt.Sprintf(`{"content":%q,"base_revision":%d}`, sealed(text), base)
}

func TestSecretSettingsAreWrittenOverTheirRevision(t *testing.T) {
	server, _ := newTestServer(t)

	r := call(t, server, "GET", "/api/secrets", adaToken, "")
	if r.status != http.StatusOK || r.body["revision"] != 0.0 || r.body["content"] != nil || r.body["updated_at"] != nil {
		t.Fatalf("none yet = %d %v", r.status, r.body)
	}
	r = call(t, server, "PUT", "/api/secrets", adaToken, secretsBody("pin", 0))
	if r.status != http.StatusOK || r.body["revision"] != 1.0 || r.body["content"] != sealed("pin") || r.body["pin_reset_at"] != nil {
		t.Fatalf("first = %d %v", r.status, r.body)
	}
	// Written meanwhile by another device: the current ones come back.
	r = call(t, server, "PUT", "/api/secrets", adaToken, secretsBody("stale", 0))
	current, _ := r.body["current"].(map[string]any)
	if r.status != http.StatusConflict || errorCode(r) != "revision_conflict" || current["content"] != sealed("pin") {
		t.Errorf("over a stale revision = %d %v", r.status, r.body)
	}
	if r := call(t, server, "GET", "/api/secrets", bobToken, ""); r.body["revision"] != 0.0 {
		t.Errorf("bob's = %v", r.body)
	}
	if r := call(t, server, "GET", "/api/sync", adaToken, ""); r.body["secrets_revision"] != 1.0 {
		t.Errorf("sync = %v", r.body)
	}
}

func TestSecretSettingsAreOnlyEnvelopesOfTheCurrentKey(t *testing.T) {
	server, _ := newTestServer(t)
	cases := []struct {
		body, code string
	}{
		{`{"content":"{\"pin\":null}","base_revision":0}`, "invalid_content"},
		{`{"content":"` + sealed("x") + `"}`, "invalid_request"},
		{fmt.Sprintf(`{"content":%q,"base_revision":0}`, sealedWith("old", "x")), "key_mismatch"},
	}
	for _, c := range cases {
		if r := call(t, server, "PUT", "/api/secrets", adaToken, c.body); errorCode(r) != c.code {
			t.Errorf("%s = %d %v; want %s", c.body, r.status, r.body, c.code)
		}
	}
}

func TestTheSiteResetsTheSecretsPIN(t *testing.T) {
	s := newAccountServer(t, nil)
	session := signedIn(t, s, "ann@example.com")
	account := siteCall(t, s.server.URL, http.MethodGet, "/api/account", session, nil)
	id, _ := account.body["id"].(string)

	// Nothing to reset yet.
	r := siteCall(t, s.server.URL, http.MethodPost, "/api/secrets/reset-pin", session, nil)
	if r.status != http.StatusOK || r.body["revision"] != 0.0 {
		t.Fatalf("with none = %d %v", r.status, r.body)
	}
	s.notes.mu.Lock()
	s.notes.keys[id] = s.notes.keys["user-ada"]
	s.notes.mu.Unlock()
	if _, err := s.notes.PutSecretSettings(t.Context(), id, sealed("pin"), testKeyID, 0); err != nil {
		t.Fatal(err)
	}
	r = siteCall(t, s.server.URL, http.MethodPost, "/api/secrets/reset-pin", session, nil)
	if r.status != http.StatusOK || r.body["revision"] != 2.0 || r.body["pin_reset_at"] == nil || r.body["content"] != sealed("pin") {
		t.Errorf("reset = %d %v", r.status, r.body)
	}
	if r := siteCall(t, s.server.URL, http.MethodGet, "/api/secrets", session, nil); r.body["pin_reset_at"] == nil {
		t.Errorf("read from the site = %v", r.body)
	}
	// From another origin, a session is not enough.
	if r := callWithCookie(t, s.server, http.MethodPost, "/api/secrets/reset-pin", session, "https://evil.example"); r.status != http.StatusForbidden {
		t.Errorf("reset from another site = %d", r.status)
	}
}

func TestSecretChangesWakeTheDevices(t *testing.T) {
	server, _, _ := newTestServerWith(t, Options{})
	stream := openStream(t, server, adaToken)
	stream.nextEvent(t)
	call(t, server, "PUT", "/api/secrets", adaToken, secretsBody("pin", 0))
	if frame := stream.nextEvent(t); frame != changesEvent {
		t.Errorf("after a write: %q", frame)
	}
}
