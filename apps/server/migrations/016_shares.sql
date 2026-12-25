-- Sharing (ADR-036). An account shares one note, or every note under a tag,
-- with other people, who read it and never change it. What is shared is not
-- end-to-end encrypted: the owner's app uploads a plain copy beside the
-- encrypted note, and unsharing deletes it. The notes table is untouched.

CREATE TABLE shares (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id   uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    note_id    text,
    -- The tag's name, lowercase and without the "#".
    tag        text,
    -- What an invitation calls it: the note's title when it was shared.
    title      text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((note_id IS NULL) <> (tag IS NULL))
);

CREATE UNIQUE INDEX shares_owner_note ON shares (owner_id, note_id) WHERE note_id IS NOT NULL;
CREATE UNIQUE INDEX shares_owner_tag ON shares (owner_id, tag) WHERE tag IS NOT NULL;

-- Who a share is with: named by email address or by account id. An address
-- is kept whether or not it has an account, and matched with the accounts'
-- verified addresses when read; accepting fills user_id in.
CREATE TABLE share_people (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    share_id    uuid NOT NULL REFERENCES shares (id) ON DELETE CASCADE,
    email       text CHECK (email = lower(email)),
    user_id     uuid REFERENCES users (id) ON DELETE CASCADE,
    created_at  timestamptz NOT NULL DEFAULT now(),
    accepted_at timestamptz,
    CHECK (email IS NOT NULL OR user_id IS NOT NULL),
    CHECK (accepted_at IS NULL OR user_id IS NOT NULL),
    UNIQUE (share_id, email),
    UNIQUE (share_id, user_id)
);

CREATE INDEX share_people_email ON share_people (email);
CREATE INDEX share_people_user_id ON share_people (user_id);

-- The plain copies of the shared notes.
CREATE TABLE shared_notes (
    share_id        uuid NOT NULL REFERENCES shares (id) ON DELETE CASCADE,
    note_id         text NOT NULL,
    markdown        text NOT NULL,
    -- The revision of the encrypted note the copy was made from.
    source_revision bigint NOT NULL,
    updated_at      timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (share_id, note_id)
);

-- Moves with every change to what a user shares or is offered, so a device
-- reads the shares only when there is something new. Not a column of users,
-- and without a foreign key, on purpose: a change to one user's shares moves
-- the revisions of others, and must not wait for the users' row locks, which
-- the others' writes hold (two people sharing with each other would deadlock).
CREATE TABLE share_revisions (
    user_id  uuid PRIMARY KEY,
    revision bigint NOT NULL
);
