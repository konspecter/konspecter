# ADR-032: One folder tree everywhere: every note named, a disconnect reaches every device

Status: accepted (2026-12-03). Amends [ADR-031](ADR-031-synced-folders.md): its point 4 (notes
from before claimed outside the first folder only) is replaced, and a disconnected folder
no longer stays on the other devices.

## Context

After a folder was added and then removed on a computer, a phone showed three roots
(`Konspecter`, `Plans` and _Not in a folder_) while the computer showed one tree:

- The computer never named the folder of notes in its first folder (ADR-031 §4), so they
  stayed unnamed, and the phone listed them under _Not in a folder_.
- Removing a folder made its links dormant: its notes stayed on the server with their folder,
  so every other device kept showing it.
- On the phone, a folder's menu could make a note in it, but not disconnect it.

The folder tree is the account's: every device that syncs has to show the same one.

## Decision

1. **A desktop names the folder of every note**, the first folder's too. A note the server
   files nowhere is pending until its folder is named. On the web and on phones, a new note
   with no folder chosen goes into the only folder the notes are filed in, when there is just
   one.
2. **Disconnecting a folder, on any device, disconnects it on every device.** Its notes leave
   sync: each is deleted on the server with a deletion that names the folder it left with.
   - `DELETE /api/notes/{id}` takes an optional body `{"folder": <envelope>}`, sealed like a
     note's folder. The server keeps it in the tombstone when it is under the note's key, and
     `/api/sync` returns it. A deletion without one clears the folder, as before.
   - A device that pulls a deletion naming a folder treats it as that folder leaving.
     A computer disconnects its own folder of that name, without a restart. No file is
     touched, and its other notes in the folder are deleted the same way, so the folder
     leaves the server even when the first device missed some of them. The web and phones
     drop the note, as with any deletion.
   - On a computer, disconnecting never deletes a file. A file that never reached the server
     is forgotten. Connected again, the folder is new to sync, and its files are uploaded as
     new notes.
3. **Phones and the web can disconnect a folder** from its root's menu, after a warning: its
   notes then live only as files on the computers that have the folder.

## Consequences

- Every device shows the same roots, once a computer of the new version has synced.
  _Not in a folder_ remains only for notes no computer has named yet.
- A folder disconnected on a phone, which no computer holds, is gone. The dialog says so.
- Two computers whose first folders have different names: an unnamed note goes to whichever
  names it first, and moves into that folder on the other one.
- Naming the folder of a note re-uploads it once. If another device deletes the note in the
  seconds between a computer pulling it and naming its folder, the naming counts as an edit,
  and edits beat deletions: the note comes back and has to be deleted again.
- A note pushed to a folder after the folder was disconnected (by a device that had not
  pulled the disconnect yet) brings the folder back on the devices that receive it.
- Against a server from before, the deletion's folder is ignored: the other devices then
  delete their copies, and computers move the files to the trash.

## Alternatives considered

- **Disconnect on one device only:** each device would show its own tree, which is the bug.
- **A plain deletion of the folder's notes:** no server change, but the other computers would
  move their copies to the trash and keep an empty folder.
- **An account-wide list of folders on the server:** rejected in ADR-031. The deletion's
  folder is enough to say which folder left.
