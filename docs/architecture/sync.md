# Synchronization

Local-first: every read and write goes to IndexedDB, and a background engine exchanges
changes with the server whenever it can ([ADR-003](decisions/ADR-003-local-first.md)).
Sync is document- and revision-oriented. **The later edit wins**
([ADR-011](decisions/ADR-011-last-write-wins.md)), the server tells clients when to sync
([ADR-012](decisions/ADR-012-change-events.md)), apps connect through the browser
([ADR-016](decisions/ADR-016-device-authorization.md)), and **notes are encrypted on the
device**: the server only ever holds ciphertext
([ADR-017](decisions/ADR-017-end-to-end-encryption.md)).

```text
UI → NoteStore (IndexedDB) ⇄ SyncEngine ⇄ ApiClient (encrypts, decrypts) ⇄ HTTP/JSON API ⇄ PostgreSQL
```

On the desktop the notes are files, synced through `FolderSync` instead of `NoteStore`
([the desktop folder](#the-desktop-folder)).

## Server side

- Every change to a user's notes (create, update, delete) takes the next value of that
  user's **change sequence** (`users.change_seq`). Taking it locks the user row until the
  transaction commits, so a user's changes commit in sequence order. A client that has seen
  change _N_ has seen everything before it: no gaps, even with concurrent writers.
- `notes.change_seq` holds the sequence number of a note's last change, and `sync_changes`
  logs every change (`seq`, `note_id`, `revision`, `operation`).
- `GET /api/sync?since=<cursor>&limit=<n>` returns the notes changed after the cursor, in
  sequence order and in their current state. Deleted notes are included as tombstones
  (`deleted_at`). It also returns the next `cursor`, whether there is `more`, the
  account's current `key_id`, and the revisions of its Secrets settings (`secrets_revision`) and
  of its shares (`shares_revision`).
- Notes arrive and leave as envelopes (`content`); a write under any key but the current
  one is refused (`409 encryption_required` / `key_mismatch`). A note may carry the name of
  its library folder (`folder`), an envelope too; a write without one keeps it
  ([ADR-031](decisions/ADR-031-synced-folders.md)). A deletion may name the folder the note
  leaves with (`leftFolder` on the sync entry): its folder was disconnected, and the devices
  that pull it disconnect theirs ([ADR-032](decisions/ADR-032-folder-disconnect-everywhere.md)).
  The web and phones drop such a note like any deleted one; `NoteStore.disconnectFolder`
  disconnects a folder there.
- Pushes use the note endpoints with `base_revision`. A stale base gets `409` with the
  current version, and so does creating an id that exists (see [server](server.md)). An
  update at a deleted note's revision restores it.
- `GET /api/events` streams `event: changes` on connect and after every committed change of
  the user (Server-Sent Events, no data): the client's cue to sync.

## Client side

### Bookkeeping (`sync` store, schema v5)

One entry per note (`domain/sync/sync-state.ts`):

```ts
{
  (noteId,
    baseRevision /* server revision the local copy is based on, or null */,
    dirty /* local changes not on the server */,
    deleted /* deletion queued */,
    blocked); /* null, or { reason: "conflict", remote } | { reason: "rejected", message } */
}
```

- `NoteStore.put` / `delete` (user edits) update the entry **in the same transaction** as the
  note: it becomes dirty. A note deleted before it ever reached the server is simply
  forgotten.
- **The offline queue is the set of dirty entries.** Ten offline edits to a note produce one
  upload of its latest text. There is no operation log that can grow or replay out of order.
- The sync cursor and the connection (server URL, token, account) live in `meta`, and so
  does the content key (`syncKey`: its id and a non-extractable `CryptoKey`). The desktop
  app keeps the token in the OS keychain instead.

### Encryption (`infrastructure/http/api-client.ts`, `packages/crypto`)

`ApiClient` is the only place notes are encrypted: with the unlocked key it sends every note
as `ksp1.<key_id>.<base64url>` (AES-256-GCM, the note id as additional data) and decrypts
every note it receives, deleted ones aside. A note's folder name is sealed the same way for
`<note id>/folder`; one that cannot be read counts as none. A server from before synced
folders refuses the field (`invalid_json`): the write is sent again without it. Everything above it (the engine, conflict
resolution, the note store) works with plain Markdown, exactly as before.

- **Locked:** without the key nothing is sent or read, and the engine's state is `locked`:
  `lock: "setup"` (no key on the server: set encryption up on the site) or `"unlock"`
  (enter the passphrase). `unlock(passphrase)` fetches the wrapped key (`GET /api/keys`),
  unwraps it and stores it. A cycle while locked (every minute, or woken by the stream) only
  looks at the server's key and never passes through `syncing`; nor does a check while
  `unpaid`. So Settings keeps its passphrase form, and what is typed in it, all along.
- **A new key** (the first one, or one set up after a reset) means the server's notes were
  made without this device: unlocking it runs `resetSync()`, and every local note is
  uploaded again under it. Unlocking the key the device held before carries on.
- **The key changed:** a pull whose `key_id` differs from the device's, or a push answered
  `key_mismatch` / `encryption_required`, drops the key (its id is kept) and locks. Nothing
  is held back as rejected, and the cursor does not move.

### A sync cycle (`infrastructure/sync/sync-engine.ts`)

1. **Push** each dirty, unblocked entry:
   - never synced → `POST` (create at revision 1)
   - edited → `PUT` with `base_revision`
   - deleted → `DELETE` with `base_revision`

   On success the entry's base becomes the new revision. If the note was edited again while
   the request was in flight, it stays dirty and is pushed next time.

2. **Pull** `GET /api/sync` page by page from the saved cursor, applying each note
   (`applyRemote`), and save the cursor after every page:
   - the note is not dirty → take the server version (or delete it for a tombstone)
   - the entry already has that revision → nothing to do (our own change coming back)
   - the note is dirty **and** the server has a newer revision → **conflict**: the local
     version stays as it is for now, and the server version is stored in the entry
     (`blocked.remote`) until the end of the cycle settles it.
   - deleted on both sides → settled, the entry is removed

### Failures

| Situation                                                     | Result                                                                                                                                                            |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `409` on push (stale base, or id exists)                      | a conflict, settled at the end of the cycle                                                                                                                       |
| `4xx` the server will never accept (e.g. too large)           | entry blocked as rejected, with the message; other notes keep syncing                                                                                             |
| offline (`navigator.onLine`, or fetch fails)                  | state `offline`; the `online` event triggers a cycle                                                                                                              |
| `409 key_mismatch` / `encryption_required`, new `key_id`      | state `locked` until the passphrase unlocks the current key                                                                                                       |
| `401` (disconnected on the site, account deleted)             | state `disconnected`: token and key forgotten, **every note and pending change kept**                                                                             |
| `401 device_wiped` (disconnected and wiped on the site)       | state `wiping`: the engine stops for good and `onWiped` erases the files sync covers, then what a factory reset erases; a receipt then tells the server (ADR-029) |
| `507 quota_exceeded` on push (the account's storage is full)  | that note **waits** (not held back), the rest still go; state `full` after the cycle, until a later cycle finds room                                              |
| `402` (paid sync: no time left, or none sold in the language) | state `unpaid`: token, key and **every pending change kept**, nothing held back; the stream stops, a check every 10 min, and sync resumes by itself once paid     |
| `5xx`, `429`, timeouts, a note that fails to decrypt          | state `error`, retry with backoff                                                                                                                                 |

Retries back off exponentially with jitter: about 2 s, 4 s, 8 s … up to 5 minutes.
A success resets the backoff.

### When cycles run

On start (if connected), 0.1 s after a local save (so another device shows an edit about half
a second after the typing pauses, and at least every second or so while it goes on), when the
browser comes back online, when
the tab becomes visible, on every change event from the server, and on "Sync now". Between
them: every minute while the change stream is open, every 10 s while it is down (or the
server has none). Only one cycle runs at a time; a request during a cycle queues one more
(one, however many arrive), and waiting for it waits for that one.

### The change stream (`infrastructure/sync/change-stream.ts`)

Opened with `fetch` (the token stays in the `Authorization` header) while connected and the
page is visible, closed while it is hidden. Each `changes` event starts a cycle, so an edit
on another device shows here within about a second. After a failure it reconnects with
backoff (about 1 s, 2 s, 4 s … up to a minute); on `404` (an older server) or `401` it stops
and polling carries on.

## Conflict resolution

A conflict is a note changed on two sides since the revision they share: a `409` on push,
or a pull that finds a newer server version of a dirty note. Conflicts are settled
automatically at the end of each cycle (`domain/sync/conflicts.ts`, applied in one
transaction by `NoteStore.applyResolution`). **The later edit wins**
([ADR-011](decisions/ADR-011-last-write-wins.md)):

| Local               | Server               | Outcome                                                                             |
| ------------------- | -------------------- | ----------------------------------------------------------------------------------- |
| edited later        | edited               | the **local** version stays and is uploaded over the server's                       |
| edited              | edited later, or tie | the note takes the **server** version                                               |
| edited              | deleted (or missing) | **edits beat deletions**: the local version stays and restores it (or recreates it) |
| deleted             | edited               | **edits beat deletions**: the server version is restored                            |
| same text as server | —                    | settled                                                                             |
| deleted             | deleted              | settled                                                                             |

"Later" compares the versions' `updated` frontmatter dates (also read as `updated_at`),
which every save writes. A version without a date counts as the oldest, and a tie goes to
the server's version, which is already on the other devices. So an old offline edit that
uploads late loses to a newer one, whichever reached the server first. Device clocks must
be roughly right.

The version that loses is replaced everywhere and not kept: one note stays one note.

**Editing while a sync arrives:** a version from elsewhere replaces the editor's content
in place while nothing is unsaved in it: no reload, and the caret stays where it was. With unsaved text, the next save goes over it: the edit being
saved is the latest. A note deleted elsewhere while open says so, and editing it brings it
back.

Older conflict copies (made before this rule, with `conflict_of` in the frontmatter) keep
their banner and link to the original.

Tested with two and three devices editing one note concurrently, a late offline edit, edit
against delete, delete against edit, identical re-uploads after reconnecting, the change
stream, and the real server.

## The Secrets settings

The Secrets settings (the PIN that guards secret notes on screen, the secret tags, Hide in
navigation) sync as one record per account, sealed like a note for `/secrets`
([ADR-035](decisions/ADR-035-synced-secrets.md)). `SyncEngine` reads and writes them through
its `secrets` option (main.tsx: the stored settings) and tells the app with `onSecrets`; the
app stamps them (`updated`) when the owner changes them and calls `secretsChanged()`.

- After the pull, the engine compares the device's secrets with those last synced (`secretsSync`
  in `meta`: the revision and their text). Changed here, they are sent (`PUT /api/secrets` at
  that revision); unchanged, the server's are fetched only when `secrets_revision` moved.
- **The later change wins** (`domain/secret/synced.ts`): a `409` brings the server's record,
  and the later `updated` stays, a tie going to the server. Secrets from before they synced
  have no stamp: they lose to the account's, or are sent when it has none.
- **A PIN reset on the site** marks the record (`pin_reset_at`): each device takes it without
  its PIN and keeps the tags. Against a reset, a local change that is later keeps its tags and
  choice but not its PIN. A new PIN set anywhere clears the mark.
- `resetSync` (another account or key) forgets `secretsSync`, so the secrets are sent again. A
  record that does not open counts as none and is replaced. A server without
  `secrets_revision` (older) leaves the secrets on the device.

## Sharing

An account can share a note, or every note with a tag, with other accounts
([ADR-036](decisions/ADR-036-sharing.md)). The notes sync as always; sharing adds a step at the end
of the cycle (`#syncShares`, after the Secrets settings), offered only by a server that sends
`shares_revision`:

- **Receive:** when the revision moved, the engine reads the index (`GET /api/shares`: what the
  account shares, what it is offered, no texts), then only the copies whose revision differs from
  the one kept, and drops those no longer shared. The texts are kept in the `shared` store and the
  index in `meta`, saved last, so a cycle cut short reads them again.
- **Publish:** `planPublishing` (`domain/share/shares.ts`) compares the account's shares with its
  notes: a copy missing or behind is uploaded, one that left the share is withdrawn. It looks only
  at notes with nothing to push, leaves out secret ones (`settings.secrets.tags`, with or without a
  PIN), and leaves alone a copy whose note is not on this device. `409 stale_copy` means the note
  changed meanwhile: the next cycle settles it. A copy the server refuses for its content is not
  sent again until the note changes. `507` shows storage as full, as for a note.
- **`putSharedCopy` is the only method of `ApiClient` that sends text unencrypted.** The note
  methods still take only what they encrypt themselves.
- **Ids:** a share names the server's note id. The desktop's ids are file paths, so `FolderSync`
  translates (`localId`, `serverId`). Received copies are never files.
- The screens read `getShares()` and follow `subscribeShares`; `share`, `unshare`,
  `removeSharePerson` and `answerShare` act on the server and then run a cycle. An invitation put
  off (`postponeShare`) is remembered on the device only.
- `resetSync` and disconnecting forget the shares and the copies.

## The desktop folder

On the desktop the notes are the files of the connected folders
([File Mode](filesystem-mode.md)), and the engine syncs them through `FolderSync`
(`infrastructure/folder/folder-sync.ts`) instead of `NoteStore`: both implement the engine's
`SyncStore` port, with server note ids ([ADR-024](decisions/ADR-024-desktop-folder-sync.md),
[ADR-030](decisions/ADR-030-multiple-library-folders.md)).

```text
FolderLibrary (folders of files) ⇄ FolderSync (links in IndexedDB `links`) ⇄ SyncEngine ⇄ …
```

- **Links** (schema v6), one per file, keyed by note id: `{ noteId, path, baseRevision,
syncedHash, folder, leftFolder?, blocked }`. `path` is the file's id in the library (`<folder id>/<path>`), null
  while a deletion is queued; `syncedHash` is the SHA-256 of the text last pushed or pulled.
  The `folderSync` record in `meta` lists the folders synced so far and whether one is being
  adopted.
- **Sync entries are derived:** dirty when the file's text hashes differently (or the file
  is gone), so edits from any program queue the note. `FolderSync` follows `FolderStore`'s
  changes (renames move the link, new files get one, missing files queue a deletion) and
  tells the engine, which starts a cycle as after a local save.
- **Pulled notes** are written with `FolderLibrary.receive` (exact text, placed and named like
  a new note; moved when the chain changes) and `remove` (to the trash), as remote changes.
- **Folders sync by name** ([ADR-031](decisions/ADR-031-synced-folders.md)). Each link keeps
  the folder name the server has (`folder`). A push names the file's folder (its alias, else
  its own name); a link whose file is in a folder of another name is pending, so a new alias
  re-uploads its folder's notes. A link the server files nowhere is pending too, the first
  folder's included ([ADR-032](decisions/ADR-032-folder-disconnect-everywhere.md)). A pulled note goes into the open folder of its name
  (`FolderLibrary.folderFor`), which is made and connected when there is none
  (`Konspecter <name>` in the home folder, native `folder_create_synced`); a note in another
  folder moves there (`moveTo`). Without a name it goes into the first folder.
- **Disconnecting** (`FolderSync.disconnect`, from Remove or from a pulled deletion that names
  the folder a file is in): the folder's synced links become queued deletions that name the
  folder (`leftFolder`), the others are forgotten, and `FolderLibrary.disconnect` takes the
  folder off the list without a restart. No file is touched. A pulled deletion naming another
  folder than the file's (moved meanwhile) leaves the file as a new note of its folder.
- **Dormant links:** a link into a folder that is not open (not found, or its files
  unreadable when the app started) is left
  out of the sync entries and answers every pull with "unchanged", deletions included. The
  folder's notes stay as they are on the server and on other devices; connected again, it
  takes their changes in and uploads nothing twice.
- **Adoption:** `resetSync` (another account or key) clears the revisions and the cursor; a
  folder new to sync (connected, connected again, back) sets the cursor back to 0 and keeps
  the other folders' links. Until the cycle's pull is complete, `pendingSync` leaves out
  files that never reached the server; a pulled note whose text equals such a file takes it
  over. The engine then hears from `pulled()` that they are released and pushes them in
  the same cycle.
- On start (`FolderSync.open`), links are squared with the files: a link whose file moved
  while the app was closed follows the same text; one whose file is gone queues a deletion;
  if none of a folder's linked files is there, its links are forgotten and it is adopted
  again: nothing is deleted.
- **Upgrade:** a database from the one-folder version (`folderSync` = `{ folder }`) has its
  link paths and the files' reading positions prefixed with that folder's id, once (also
  when that folder cannot be opened then; the state is saved at once, and an upgrade cut
  short is finished, not repeated), and pushes nothing again; `upgradedTo` tells `main.tsx` to move the last location too.

## UI

Settings → **Sync**:

1. **Sign in with browser** (the server URL defaults to the one the web app's host names
   in `/config.json`, else the build's `VITE_KONSPECTER_SERVER_URL`, else Konspecter's own
   `https://konspecter.com`;
   [ADR-023](decisions/ADR-023-published-images.md)): the app shows a code and opens the site's `/activate`
   page in the browser (a tab on the web, the system browser on desktop and mobile). Once
   the code is approved there, it connects. A token from `server create-token` can still
   be entered under **Advanced**.
   Or **Scan QR code** (not in the desktop app): the camera reads the code the site's
   settings show, `<site>/connect#ksc_…`, and the app trades it for its token at once; the
   site's address is the server ([ADR-019](decisions/ADR-019-connect-by-qr-code.md)). An
   app without a camera pastes the same link under **Connect with a link from the site**.
   When the site's browser remembers the content key, the link is
   `<site>/connect#ksc_….<secret>`: the server hands the key over sealed with the token, the
   secret opens it, and the app is unlocked at once
   ([ADR-025](decisions/ADR-025-connect-with-key.md)).
2. **Unlock** (unless the link handed the key over): the passphrase prompt, or, while the
   account has no encryption, a button to the site's encryption settings.
3. Then the status, last sync, waiting and held-back counts, _Sync now_ and _Disconnect_.
   Under them, how full the account's storage on the server is, from `/api/me`: a share in
   whole percent, rounded down (`domain/sync/storage.ts`) and a bar, never a size; asked
   again after a cycle that sent or received anything. When it is full, a notice says that
   changes needing more room wait until conspects are deleted. The size itself is stated
   only in the site's terms (`GET /api/quota`).

Connecting to a different account queues every local note for upload to it. Disconnecting
signs the device out on the server and keeps all notes. A device disconnected on the site
(or whose account was deleted) shows so, keeps everything, and offers _Sign in again_
(which carries on where it stopped) or _Stop syncing_. A device disconnected and wiped on
the site erases its notes instead
([ADR-029](decisions/ADR-029-device-wipe.md)), and says so once after it restarts. Where sync is paid, the status says
how long the account's time lasts (trial, paid until, cancelled, grace), from `/api/me`, with
_Manage subscription_ to the site; when the time is over, sync shows as paused, says every
conspect is safe, and offers _Subscribe_ (the site's `/settings#subscription`) and _Check
again_. The top bar shows "Sync failed", "Sync locked", "Sync stopped", "Sync paused", "Sync storage
full" or "N not synced" when sync needs attention, and its antenna transmits while a sync cycle runs.

## Testing

- `fake-server.ts` implements the server's rules in memory behind `fetch`: change events
  (off by default, like an older server), the device flow, revoked devices and encryption.
  It makes a real key (passphrase `TEST_PASSPHRASE`) and, knowing it, keeps each note's text
  beside its envelope for tests to look at. The engine tests run two or three simulated
  devices against it: create, edit, delete in both directions, offline queue and coalescing,
  edits during a push, the later edit winning, rejected notes, backoff, reconnecting, the
  change stream, signing in with the browser, a disconnected device keeping its notes,
  ciphertext-only traffic, locking and unlocking, a wrong passphrase, and a reset or a new
  key re-uploading everything.
- `fake-shares.ts` lets several fake servers, one per account, share with each other;
  `shares-sync.test.ts` runs two accounts from the invitation to unsharing, and checks that a note
  that is not shared never leaves readable.
- `real-server.e2e.test.ts` runs the two-device flow and the change stream against a real
  server. It sets encryption up when the account has none (`KONSPECTER_E2E_PASSPHRASE`,
  with a default) and unlocks:

  ```sh
  cd apps/server && KONSPECTER_DATABASE_URL=… go run ./cmd/server create-user -email e2e@example.com
  KONSPECTER_DATABASE_URL=… KONSPECTER_ADDR=127.0.0.1:8080 go run ./cmd/server &
  cd apps/web && KONSPECTER_E2E_URL=http://127.0.0.1:8080 KONSPECTER_E2E_TOKEN=ksp_… pnpm exec vitest run real-server
  ```

## Not yet

- The PWA syncs while the app is open. There is no service-worker Background Sync, which only
  Chromium supports and which would need the token in the service worker.
- Metadata (note ids, sizes, timing) is visible to the server, and a rollback to an older
  ciphertext of a note is not detected ([ADR-017](decisions/ADR-017-end-to-end-encryption.md)).
