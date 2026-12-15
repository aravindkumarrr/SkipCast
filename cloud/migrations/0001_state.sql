CREATE TABLE IF NOT EXISTS state (
    owner TEXT NOT NULL,
    kind TEXT NOT NULL,
    key TEXT NOT NULL,
    payload TEXT NOT NULL,
    updated_at INTEGER NOT NULL DEFAULT (unixepoch('subsec') * 1000),
    PRIMARY KEY (owner, kind, key)
) WITHOUT ROWID;

CREATE INDEX IF NOT EXISTS state_recent ON state (owner, kind, updated_at DESC);
