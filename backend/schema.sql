PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS cache (
    namespace TEXT NOT NULL, key TEXT NOT NULL, payload TEXT NOT NULL,
    PRIMARY KEY(namespace,key)
);
CREATE TABLE IF NOT EXISTS usage (
    id INTEGER PRIMARY KEY, model TEXT NOT NULL, timestamp REAL NOT NULL,
    input INTEGER NOT NULL, output INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS usage_window ON usage(model,timestamp);

