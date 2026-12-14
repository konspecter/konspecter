-- Synced secrets (ADR-035). An account's Secrets settings (the PIN, the
-- secret tags, whether they are hidden in navigation) as one envelope,
-- encrypted with the content key like a note, so every device has the same
-- ones. pin_reset_at is set when the owner resets the PIN on the site: the
-- server cannot open the envelope, so the devices take it without its PIN.
-- The next write clears it. A key reset deletes the row with the notes.

CREATE TABLE secret_settings (
    user_id      uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    content      text NOT NULL,
    revision     bigint NOT NULL,
    pin_reset_at timestamptz,
    updated_at   timestamptz NOT NULL DEFAULT now()
);
