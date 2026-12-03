# ADR-031: Folders sync: the same structure on every device

Status: accepted (2026-12-03). Extends [ADR-030](ADR-030-multiple-library-folders.md), whose
connected folders stayed on the computer that connected them. Amended by
[ADR-032](ADR-032-folder-disconnect-everywhere.md): every note is named for its folder, the
first folder's too (point 4 no longer holds), and a disconnected folder leaves every device.

## Context

A desktop's folders were its own. A note that arrived from another device went into the
first folder in the list, so every computer showed its own folders filled with every other
computer's notes, and the web and mobile apps showed one tree of everything. People expect
the folders they keep (a personal folder, a work folder) to be the same everywhere they
sync.

## Decision

1. **A note carries its folder's name.** On the desktop that is the folder's alias, else its
   own name. The name is encrypted like the text (with the content key, sealed for
   `<note id>/folder`), so the server sees no more than before.
   - The server keeps it as `folder` next to `content`: sent with `POST` and `PUT`, returned
     with the note and in `/api/sync`.
   - A `PUT` without one keeps the note's folder, so older apps lose nothing. A note written
     under another key without one loses it (no device could read it any more), and a
     deletion clears it.
   - An app that meets a server from before refuses the field (`invalid_json`) sends its
     notes again without it, and syncs as before.
2. **Names are the folders' identity.** A desktop files a pulled note in its open folder of
   that name. Without one, it makes `Konspecter <name>` in the home folder (` 2`, ` 3` …
   when taken), connects it aliased `<name>` and watches it, without a restart. A note
   already here in another folder moves into it (its old file goes to the trash). A note
   without a name goes into the first folder, as before.
3. **A desktop names the folder of everything it pushes,** and pushes on its own when a
   note's folder differs from the name the server has: a note moved, or a folder given
   another alias, which moves its notes on the other devices.
4. **Notes from before are claimed carefully.** A note the server files nowhere is claimed
   for its folder at once only outside the first folder. The first folder is where every
   device put the notes it received from the others, so claiming those would move notes
   out of their real folder on the device they came from. Such a note names its folder at
   its next edit.
5. **Web and mobile keep the name with each note** (a field of the stored note) and push it
   back with every edit. With two names or more the tree has a root per name, the notes in
   none under a last root, _Not in a folder_. A new note goes into the open note's folder,
   or the folder whose root's menu made it.
6. **Roots are sorted by name everywhere,** the desktop's too, so the tree has the same
   order on every device.

## Consequences

- One computer's folder structure reaches the others without anyone connecting anything;
  the folders made for it are ordinary connected folders, which can be renamed, removed or
  shown like any other.
- A folder with no notes does not reach the other devices: a folder exists elsewhere once
  one of its notes does.
- Renaming a folder (its alias) re-uploads its notes, and on the other computers moves them
  into a folder of the new name; the folder made for the old name stays, empty.
- Two connected folders with the same name are one folder to the other devices.
- Notes from before stay where they are until their folder is known: a computer's first
  folder may still hold notes that belong to another computer's first folder of another
  name, and the web lists them under _Not in a folder_.

## Alternatives considered

- **The folder in the note's frontmatter:** visible and portable, but a field the user did
  not write in every file, wrong as soon as a file is moved between folders in the file
  manager, and the files are meant to stay as written (ADR-024).
- **A folder id shared by the devices:** survives a rename, but a folder made on one
  computer and connected by hand on another would never match by name, and the id would
  need a place to live besides the notes.
- **An account-wide list of folders on the server:** empty folders would sync too, at the
  cost of a new table, endpoints and its own conflicts; the notes carrying the name is
  enough to rebuild the structure everywhere.
