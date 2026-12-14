# ADR-034: Secret tags hide conspects behind a PIN on screen

Status: accepted (2026-12-11). Builds on spoilers ([ADR-033](ADR-033-spoilers.md)), which hide
a phrase; this hides a whole note. The settings sync since
[ADR-035](ADR-035-synced-secrets.md), which changes decision 1 and the last consequence.

## Context

Someone who streams or shares the screen keeps whole notes that must not show up: a diary, a
client's details. Blurring each phrase is not enough for those. The owner asked for tags that
make a note secret, a 4-digit PIN asked before its text shows, a choice to leave secret notes
out of navigation (a search still finds them), and a PIN that only the current PIN can change.
It is about the screen only: the files are not to change.

## Decision

1. **Settings, not the file:** `settings.secrets` holds the secret tags (lowercase names), the
   _hide in navigation_ choice and the PIN, on this device (IndexedDB `meta`, like every
   setting). Nothing is written to the notes, so the files, sync and exports are untouched and
   the note stays a plain Markdown file ([ADR-002](ADR-002-markdown-source-of-truth.md)).
2. **A note is secret when one of its tags is,** by name, case ignored, wherever it sits in a
   chain (`#work#secret`). Secret tags do nothing until a PIN is set; the tag list is offered
   after it.
3. **The PIN is four digits, kept as a salted SHA-256 hash** (`domain/secret/secrets.ts`). It
   guards the screen, not the data: anyone with the device's storage or the files reads the
   notes, and 10,000 PINs are quickly tried. Once set, the Secrets settings open only with it,
   so a tag cannot simply be removed to read a note. Inside, **Change PIN** (typed twice) and
   **Disable Secrets** do not ask for it again: opening the section was the check. Disabling
   removes the PIN; the tags and the choice stay, doing nothing until a PIN is set again (with sync, every device drops it:
   [ADR-035](ADR-035-synced-secrets.md)). Forgetting it leaves Reset to factory settings.
4. **A locked note is never rendered.** The note page puts `SecretLock` in its place: a cover
   of pale red "TOP SECRET" stamps in even, staggered rows (one SVG tile repeated as the
   background of a layer turned once, so they rise from bottom left to top right) and a popup
   that asks for the PIN, checked at the fourth digit. Nothing
   of the note is in the page to see or to blur, and a background image costs next to nothing
   to paint, where blurring the editor would redraw it on every change.
5. **Unlocked while it stays open:** the PIN opens the note for that visit; opening another
   note locks it again. A note that becomes secret while it is open (a tag typed) stays open.
6. **Lists show the title only.** The list, search results and the tree show a secret note's
   title; its excerpt or snippet becomes a "Secret" mark, its cover a letter, and the tree's
   outline leaves out its headings.
7. **Hidden in navigation, found by search.** With the choice on, the tag tree drops the secret
   tags' folders (with everything under them), takes the secret notes out of every other
   folder, counts again and drops folders left empty (`withoutSecrets`); Recent, its keys and
   the list of every note leave them out. A search lists them, with their text masked.

## Consequences

- A title, the window title and tag suggestions still show; a word in a secret note still finds
  it in a search (the snippet is masked).
- Secrets are per device: another device shows the notes until it is set up the same way.
  Superseded by [ADR-035](ADR-035-synced-secrets.md): they sync, and a forgotten PIN is reset
  on the site.
- The PIN protects against a glance, not an attacker; the docs say so.
