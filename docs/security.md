# Security

What Konspecter protects, from whom, and how. Every item below has tests unless noted.

## Assets and threats

| Asset                                | Threats                                                                                                 |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| Notes (local and on the server)      | the server, its database or backups being read; another user reading/changing them; XSS; loss           |
| Accounts                             | password guessing, code guessing, account enumeration, CSRF, session theft, takeover through a provider |
| Shared notes (readable copies)       | the server, its database or backups being read; people not invited; copies left after unsharing         |
| Device tokens                        | theft from storage or logs; guessing; reuse after a device is lost; tricking someone into approving one |
| The passphrase and the content key   | the server learning them; a stolen device; a lost passphrase                                            |
| The user's files (desktop File Mode) | the web view reaching files outside the connected folders                                               |
| The build                            | vulnerable or unlicensed dependencies                                                                   |

## Measures

### End-to-end encryption

([ADR-017](architecture/decisions/ADR-017-end-to-end-encryption.md))

- **The server never holds note text,** except what its owner shares (below). Notes are encrypted on the device with the
  account's content key (AES-256-GCM, a fresh IV per note, the note id as additional data)
  and sent as `ksp1.<key_id>.<base64url>`. The server refuses anything else, and anything
  under a key that is not the account's current one, checked in the write's transaction.
- **The key is stored only wrapped**: by a passphrase that is not the sign-in password
  (PBKDF2-SHA256, 600 000 iterations, 16-byte salt) and by a recovery key shown once
  (160 random bits, wrapped through HKDF-SHA256). The passphrase and the unwrapped key
  never reach the server. A re-wrap must name the version it read, so concurrent changes
  are never overwritten.
- **On the device** the key is a non-extractable `CryptoKey` in IndexedDB: the app's
  scripts can use it, but its bytes cannot be read back out. Disconnecting (or being
  disconnected) forgets it.
- **The secret notes' PIN syncs sealed too.** The Secrets settings (the PIN's salted
  SHA-256 hash, the secret tags) are one envelope under the same key, sealed for `/secrets`
  ([ADR-035](architecture/decisions/ADR-035-synced-secrets.md)): a four-digit PIN's hash is
  reversed at once, so the server must not see it. A signed-in site session can reset the PIN
  on every device (the server marks the record; it cannot open it). The PIN guards the screen
  against a glance, not someone who holds the account or the device.
- **What it does not hide:** note ids, sizes, revision counts and timing. A server could
  hand a device an older ciphertext of a note (rollback), which is not detected.
- **Where to unlock:** the site's Encryption section runs JavaScript served by the server,
  so a malicious server could serve a page that captures the passphrase. Unlocking in the
  packaged apps (desktop, Android), whose code ships with them, is the stronger path; the
  site is needed only to set up, change or recover the passphrase.
- Losing both the passphrase and the recovery key loses the server's copies (devices keep
  theirs); a reset deletes them and starts over.

### Shared notes

([ADR-036](architecture/decisions/ADR-036-sharing.md))

- **What is shared is not end-to-end encrypted.** The owner's app uploads a plain copy of a
  shared note, or of each note with a shared tag, beside the encrypted one. A dialog says so
  before the first invitation. Nothing else is ever sent readable: copies have an API of their
  own, and the note routes still refuse anything but envelopes (tested against the fake server's
  recorded requests).
- **Secret notes stay out of a shared tag**, also while no PIN is set.
- **Who reads:** only people who accepted, checked in the query that reads the copy. Anyone else,
  an invited person who has not accepted included, gets `404`, so ids reveal nothing.
- **Invitations do not enumerate accounts:** an address is answered the same with or without an
  account. At most 50 people per share and 100 invitations per account per hour.
- **An invitation reveals** the owner's name and address and the title (or tag) to the address
  typed; accepting reveals the person's name and address to the owner.
- **Unsharing deletes the copies** at once, and so do deleting the note, a key reset and deleting
  the account. Database backups keep them until replaced, and what people read cannot be taken
  back.
- **A shared note is someone else's Markdown:** it is rendered by the same sanitized reader as
  the account's own notes.

### Accounts and sessions (server)

([ADR-015](architecture/decisions/ADR-015-accounts-and-sessions.md))

- **Passwords**: argon2id (19 MiB, 2 passes), at least 8 characters. A sign-in without an
  account checks a dummy hash, so it takes as long as a real one.
- **Email codes**: 6 digits, 10 minutes, 5 wrong guesses, only the newest open code counts,
  stored as hashes bound to the address. **Reset links**: single-use, 30 minutes, end every
  other session.
- **No enumeration:** sign-in, code and reset answers are the same whether or not the
  account exists (the email says which).
- **Sessions**: an opaque 256-bit id in `__Host-ksp_session` (HttpOnly, Secure on https,
  SameSite=Lax), stored as a hash, 30 days unused. Signing out deletes it.
- **Providers**: OAuth 2.0 authorization code flow with state and PKCE (where the provider
  takes it), the flow's state in a short-lived HttpOnly cookie, one user-info call. Only an
  address the provider vouches for may reach an existing account; otherwise the visitor
  proves an address with a code first, so a provider account cannot take over someone
  else's.
- **Deleting an account** needs a sign-in within 15 minutes plus the address typed in, then
  removes everything at once and ends the account's event streams.
- **Rate limits** per client address and per email address: failed sign-ins (password,
  code, reset, wrong user codes), emails sent, and requests to connect an app. Behind a
  proxy the client address comes from `X-Forwarded-For`, believed only from
  `KONSPECTER_TRUSTED_PROXIES`.

### Devices and bearer tokens (server)

([ADR-016](architecture/decisions/ADR-016-device-authorization.md))

- **Bearer tokens**: 256-bit random, handed to an app once (the device flow, or
  `server create-user` / `create-token`), stored only as SHA-256 hashes; lookups are by hash,
  so no secret is compared in code.
- **Connecting an app**: the app gets a device code (256-bit) and shows a user code; its
  owner approves it on the site, signed in. Both are stored as hashes and expire after
  10 minutes. The approval page shows the device's name, platform and version and warns
  against approving codes one did not start.
- **Connecting by QR code** ([ADR-019](architecture/decisions/ADR-019-connect-by-qr-code.md)):
  the site shows a connect code (192-bit) only when its signed-in owner asks; it works once,
  for 5 minutes, one per account, stored as a hash. It travels in the link's fragment, so a
  camera opening the link sends it nowhere, and is never logged. Wrong codes count against
  the client address. An app connected with it needs the passphrase to read notes, unless
  the browser showing the code remembers the content key
  ([ADR-025](architecture/decisions/ADR-025-connect-with-key.md)): then the code carries the
  key, sealed with a one-time secret that only the link's fragment holds, and whoever scans
  it within its 5 minutes gets an app that reads the notes. The site says so next to such a
  code; the sealed key is deleted with the code. A browser remembers the key only where the
  passphrase or the recovery key opened it, for one account, until _Forget on this browser_,
  sign-out, a reset or another key.
- **Revocation**: the site disconnects a device (its token stops working and its open event
  streams end at once; its app hears `401 device_revoked` and keeps its notes).
- **Remote wipe**: the site can also disconnect a device and have it wipe itself
  ([ADR-029](architecture/decisions/ADR-029-device-wipe.md)). Its app hears `401 device_wiped`
  the next time it reaches the server. It then deletes the files sync covers for good and
  erases what a factory reset erases, including notes that never synced. So the server of a
  device's own connection can make it erase itself. Only that server can, and only with the
  device's own token. A device that never comes online again is never wiped, and the site
  shows it as waiting until its owner removes it from the list. Once wiped, the app keeps
  that token in `localStorage` until the server has heard the wipe is done. The server
  takes the token for nothing but signing out.
  `DELETE /api/tokens/current` signs the calling device out;
  `server revoke-tokens -email …` disconnects every device of a user. A change stream also
  re-checks its token on every heartbeat (25 s).
- **Change streams are bounded**: at most 16 open per user (then `429`), each write has its
  own deadline, and the events carry no note data (clients fetch changes with the token as
  usual). The token is sent in the `Authorization` header, never in the URL.
- **Failed-authentication rate limit**: 30 failures per client address per minute, then `429`
  with `Retry-After`. The connection address is used; forwarded headers are not trusted.
- **Authorization**: every note query is scoped to the authenticated user (primary key
  `(user_id, id)`); users cannot read or change each other's notes, even with the same ids.

### Input validation

- Server: JSON only (`Content-Type` checked), unknown fields and trailing data rejected,
  request bodies ≤ ~7 MB, notes only as encrypted envelopes ≤ 7 MB (5 MB of text), ids
  `[A-Za-z0-9_-]{1,64}`, wrapped keys of exact sizes, names without control characters,
  header size ≤ 32 KB, read/write/idle timeouts. Redirect targets after sign-in must be
  paths on the site.
- Client: everything from storage, the network and the native side is `unknown` until parsed
  (notes, documents, sync entries, reading state, settings, API responses, file entries).
  The desktop's release check takes only a version tag and a `https://github.com/` page from
  GitHub's answer.
- Desktop: every file path is validated in Rust (see File Mode below).

### XSS and HTML

- Markdown is rendered to React elements, never through `innerHTML`; raw HTML is sanitized
  with GitHub's allowlist (no scripts, styles, frames, forms, event handlers or `style`
  attributes; only `http(s)`/`mailto`-style URLs; ids prefixed against DOM clobbering)
  — [reading](architecture/markdown-format.md#safe-html-handling). Tested with attack
  vectors in jsdom and in a real browser.
- **Content-Security-Policy** on the production web build (and the desktop app):
  `script-src 'self'` (no inline or remote script), `object-src 'none'`, `base-uri 'none'`,
  `form-action 'self'`. Styles allow `'unsafe-inline'` (React and CodeMirror set inline
  styles, and the splash screen's style is inline in `index.html`); images and `connect-src` allow any `https:`/`http:` because notes show remote
  images and sync may use any server. The desktop app sets
  `dangerousDisableAssetCspModification: ["style-src"]`: Tauri would otherwise add a nonce
  to `style-src`, and a nonce makes the webview ignore `'unsafe-inline'`, blocking
  CodeMirror's styles and every inline `style`. `script-src` keeps Tauri's hardening.
- Server responses: `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src
'none'`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store`.
- The hosted web app (`apps/web/Caddyfile`, [ADR-018](architecture/decisions/ADR-018-web-app-origin.md)):
  `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` and
  `X-Frame-Options: DENY` (a `<meta>` CSP cannot forbid framing). Its own origin keeps its
  IndexedDB and service worker apart from the site's session cookie.

### CSRF

- **The apps** authenticate with a bearer header, never cookies, so a cross-site request
  carries no credentials. CORS allows only configured origins
  (`KONSPECTER_ALLOWED_ORIGINS`), and credentialed CORS is never enabled.
- **The site** uses a session cookie, so every cookie-authenticated request that changes
  something must carry `Origin` equal to `KONSPECTER_PUBLIC_URL` (else `403
forbidden_origin`); the site's server forwards the browser's `Origin` and itself refuses
  posts from a foreign `Origin` before running any action. The cookie is SameSite=Lax.

### Filesystem permissions (desktop)

- Only the native folder picker can choose the File Mode folder or an export target; the
  web view passes relative paths only, so even injected script cannot reach other files.
- Paths are validated: no `..`, absolute or drive paths, backslashes; `.md` only; the
  **real** path (symlinks resolved) must stay inside the folder. Hidden files are skipped by
  the folder's `.konspecterignore` (by default), not refused: the rules are the user's.
- Writes are atomic and refuse to overwrite files changed on disk; deletes go to the trash.
- Tauri capabilities grant the window only `core:default`; there is no generic shell or
  filesystem plugin, and no user-configurable command (which would turn XSS into code
  execution).
- The web inspector (developer tools) cannot be opened: the window sets `devtools: false`, so
  not even development builds offer it, and release builds do not include it.

### Secure credential storage

| Client    | Where the sync token is stored (the content key is a non-extractable `CryptoKey` in IndexedDB on every client)                                         |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Desktop   | the OS keychain (macOS Keychain, Windows Credential Manager, Secret Service) via `keyring`; a token saved earlier in IndexedDB is moved there on start |
| Web / PWA | IndexedDB of the app's origin: readable only by the app's own scripts, which the CSP restricts to the app's files                                      |
| Android   | IndexedDB inside the app's private sandbox (not readable by other apps); a Keystore-backed plugin is a possible follow-up                              |

Disconnecting deletes the stored token and the content key.

### Paid sync

Where sync is paid for, payments are handled by a separate service. The server keeps no card
data, prices or payments, only whether each account may sync and until when, and it
enforces that time itself. It talks to the service with a shared token
(`KONSPECTER_BILLING_TOKEN`, compared in constant time) on `/internal/*` routes that Caddy
never routes. Requests it passes on name the signed-in user in headers it sets itself,
after dropping any such header a client sent, and never carry cookies. An account out of
paid time keeps every note on the server and on its devices. The site sets only strictly
necessary cookies, lists them on `/privacy#cookies`, and says so in a cookie notice.

### Dependencies

- Licenses: npm (`pnpm licenses:check`), Go (`go-licenses`), Rust (`cargo deny`) — see
  [license policy](license-policy.md).
- Known vulnerabilities, all in CI: `pnpm audit --audit-level moderate`, `govulncheck`,
  `cargo deny check advisories`. Current state: none. Findings fixed in this pass:
  `golang.org/x/text` (GO-2026-5970) upgraded; `uuid` in the Capacitor CLI's iOS tooling
  pinned to ≥ 11.1.1; `proc-macro-error` (unmaintained, build-time only) ignored with a
  recorded reason.

### Secrets

- No secrets in the repository; configuration comes from the environment or a `.env` file
  (`KONSPECTER_DATABASE_URL`, OAuth client secrets, SMTP passwords, …); `.env` files are
  ignored, only `.env.example` files are committed.
- Tokens, codes and session ids never appear in logs: request logs contain method, path,
  status and duration only. `KONSPECTER_MAIL_TRANSPORT=log` writes emails (with their codes)
  to the log and is for development only; the server warns when it is on.
- The desktop app is not code-signed yet; signing keys belong in CI secrets (release work).
  Unsigned, the Windows build can be taken for malware by behaviour-based antivirus checks
  (Kaspersky: `PDM:Trojan.Win32.Generic`); `docs/release.md` says what to do after a release.

## Reporting a problem

Security issues should be reported privately to the maintainer rather than in public issues.
