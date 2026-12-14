# ADR-035: Secrets settings sync, and a forgotten PIN is reset on the site

Status: accepted (2026-12-14). Changes the first decision and a consequence of
[ADR-034](ADR-034-secrets.md), which kept the secrets on each device.

## Context

Secret tags hide whole conspects behind a four-digit PIN ([ADR-034](ADR-034-secrets.md)).
They were each device's settings, so a phone showed every secret conspect until its owner set
the same PIN and tags there. The owner asked for the feature to sync: a PIN set on one device is
the PIN on all. Once it syncs, a factory reset no longer clears a forgotten PIN (the device
takes it back from the account), so the owner asked for a way to reset it from the site's
settings, where being signed in already proves the account is theirs, and for the apps to say
so.

## Decision

1. **One record per account,** holding all of `settings.secrets` (the PIN's hash, the secret
   tags, Hide in navigation), **encrypted with the content key** like a note
   ([ADR-017](ADR-017-end-to-end-encryption.md)). A four-digit PIN's hash is reversed in an
   instant, so the server must never see it. The envelope is sealed for `/secrets`, which no
   note id or folder name is sealed for, so the server cannot pass a note off as the settings.
   The notes themselves are untouched: the files, sync and exports stay as they are.
2. **The server:** table `secret_settings` (`content`, `revision`, `pin_reset_at`,
   `updated_at`). `GET /api/secrets` (app or site); `PUT /api/secrets {content, base_revision}`
   (app), refused like a note under another key, and `409 revision_conflict` with `current`
   when the revision moved. Each change is a change event. `/api/sync` names
   `secrets_revision`, so a device fetches the record only when it changed. A key reset deletes
   it with the notes.
3. **The later change wins.** `Secrets.updated` is stamped when the owner changes them in the
   app (`touchSecrets`). The engine keeps `{revision, synced}` in `meta` (`secretsSync`): after
   the pull, it sends the device's secrets if they differ from those last synced, else takes the
   server's when the revision moved. Changed on both sides, the later stamp wins and a tie goes
   to the server (`settleSecrets`). Secrets from before they synced have no stamp and lose to
   the account's, and go to the account when it has none. Another account or key
   (`resetSync`) sends them again.
4. **A forgotten PIN is reset on the site** (Settings → Secrets, `POST
/api/secrets/reset-pin`, session only). The server cannot open the record, so it sets
   `pin_reset_at` and moves the revision instead: each device takes the record without its
   PIN, keeping the tags and the choice, and secret tags do nothing until a new PIN is set on
   any device. That write clears the mark. Against a reset, a device's own later change keeps
   its tags and choice but never its PIN.
5. **The apps say where to go:** on a device that syncs, each PIN prompt has a "Forgot the
   PIN?" link to the server's `/settings#secrets`. A device that does not sync has no reset to
   offer, so it shows no link; instead, Settings warns when a PIN is saved there that it cannot
   be restored if lost.

## Consequences

- Every device of the account has the same PIN and secret tags; one that never synced them
  takes the account's.
- Signing in to the site is enough to take the PIN off every device. The PIN still guards the
  screen against a glance, not someone who holds the account
  ([ADR-034](ADR-034-secrets.md)).
- A server from before this change has no `secrets_revision`: the apps then keep their
  secrets on the device, as before.
- The record's size, revision and times are visible to the server, as a note's are.
