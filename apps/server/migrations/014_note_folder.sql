-- Synced folders. A note may carry the name of the library folder it is
-- filed in, encrypted like its content ("ksp1.<key id>.<base64url>"), so
-- every device shows the same folders. NULL: no folder known. An update
-- without one keeps it (older apps), unless the note is written under
-- another key; deleting a note clears it.

ALTER TABLE notes ADD COLUMN folder text;
