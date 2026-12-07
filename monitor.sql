CREATE TABLE IF NOT EXISTS calls (
  id TEXT PRIMARY KEY, session TEXT NOT NULL, external TEXT, title TEXT, code TEXT,
  started INTEGER NOT NULL, ended INTEGER, state TEXT NOT NULL, detail TEXT, pid INTEGER, worker TEXT,
  UNIQUE(session, external)
);
CREATE INDEX IF NOT EXISTS by_session ON calls(session, started);
CREATE UNIQUE INDEX IF NOT EXISTS assigned ON calls(worker) WHERE worker IS NOT NULL;

CREATE TABLE IF NOT EXISTS operations (
  id TEXT PRIMARY KEY, call_id TEXT NOT NULL, parent TEXT, actor TEXT NOT NULL, method TEXT NOT NULL,
  target TEXT, state TEXT NOT NULL, detail TEXT, started INTEGER NOT NULL, ended INTEGER, line INTEGER, choice TEXT
);
CREATE INDEX IF NOT EXISTS by_call ON operations(call_id, started);
CREATE TABLE IF NOT EXISTS imported (session TEXT PRIMARY KEY, revision TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS titles (session TEXT PRIMARY KEY, title TEXT NOT NULL);
