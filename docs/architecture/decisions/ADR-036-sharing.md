# ADR-036: Sharing a conspect or a tag, as a readable copy on the server

Status: accepted (2026-12-25). Amends
[ADR-017](ADR-017-end-to-end-encryption.md), which made sharing impossible by design.

## Context

A conspect could be seen only by its owner's account. The owner of Konspecter asked to share one
conspect, or every conspect with a tag, with other people: an invitation they accept, put off or
decline, an inbox for invitations, and a place in the sidebar for what is shared on both sides.
The server cannot read a note ([ADR-017](ADR-017-end-to-end-encryption.md)), and the owner
decided that sharing turns end-to-end encryption off for what is shared, and only for that, with a
dialog that says so first. They also decided that people invited only read, and that people are
named by email address or account ID, without a user name.

## Decision

1. **A readable copy beside the encrypted note.** The note in `notes` stays an envelope and syncs
   as before. Sharing makes the owner's app also upload a plain Markdown copy into a table of its
   own (`shared_notes`), which the server hands to the people who accepted. Unsharing deletes the
   copies. A plaintext row in `notes` was the simpler design, but an app from before sharing
   cannot open one, and would stop syncing on the owner's other devices.
2. **A shared tag is live.** It covers the notes that have the tag now and any that get it later;
   one that loses the tag leaves the share. **Secret notes** ([ADR-034](ADR-034-secrets.md)) are
   left out of a shared tag, also while no PIN is set (a forgotten PIN reset on the site must not
   publish them). A secret note can still be shared by itself.
3. **The owner's app decides what is published** (`planPublishing`), after each push and pull: it
   compares the shares with the notes and the copies the server has, uploads what is missing or
   behind and withdraws what no longer belongs. It compares states and keeps no queue, so any of
   the owner's devices finishes what another left. Only notes with nothing left to push are
   published, and one that is not on the device (a folder not mounted) is left alone.
4. **A copy names the revision it was made from,** and is taken or withdrawn only at the note's
   current revision (`409 stale_copy`): a device that is behind can neither put an older text back
   nor withdraw a newer one. Deleting a note deletes its copies and its share in the same
   transaction. A key reset ends all of the account's shares, and deleting an account does too.
5. **Invitations by address never say whether it has an account.** The address is stored as typed
   and matched with the accounts' addresses when read. An unknown account ID is refused by name:
   IDs are random, so there is nothing to guess. The owner sees what they typed until the person
   accepts, then their name and address; the person invited sees the owner's from the start. What
   is not one's own or accepted is `404`, never `403`.
6. **`shares_revision` in `GET /api/sync`** moves with anything an account shares or is offered,
   as `secrets_revision` does, and each move is a change event for everyone concerned. It lives in
   `share_revisions`, not in `users`: a write to one account's shares moves other accounts'
   revisions, and waiting for their `users` rows would deadlock two people who share with each
   other.
7. **Limits:** 50 people per share, 100 invitations per account per hour, 5 MB of text. Copies
   count towards the owner's storage quota.
8. **The reader's copies are kept apart** from their library (store `shared`): they are in no
   list, search, tag tree or folder, only in the sidebar's **Share** pane, and open read only at
   `/shared/:share/:note`.

## Consequences

- The server, its database and its backups hold the text of what is shared, its title and whom
  it is shared with. Everything else is encrypted as before. The site's texts and the privacy
  policy say so.
- Unsharing cannot take back what was read or copied, and a copy may stay in the server's backups
  until they are replaced.
- An edit made on a device with an app from before sharing reaches the readers when an updated
  device of the owner next syncs.
- A server without `shares_revision` has no sharing, and the app offers none.

## Alternatives considered

- **Sharing with encryption kept** (a key per share, wrapped for each person's public key): the
  server would still read nothing, but it needs key pairs for every account, a way to trust a
  person's key, and new keys whenever someone is removed. An account could be invited only once it
  had set encryption up. It can replace the plain copy later without changing the shares.
- **A public link**: no accounts needed, but whoever gets the link reads the note, and there is no
  one to invite or remove.
