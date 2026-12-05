-- Review state store. The vdb git repository remains the source of truth for
-- content; this database only tracks submissions, sessions and the audit trail.

CREATE TABLE IF NOT EXISTS reviewers (
  github_id  INTEGER PRIMARY KEY,
  login      TEXT NOT NULL,
  role       TEXT NOT NULL DEFAULT 'reviewer' CHECK (role IN ('reviewer', 'admin')),
  created_at INTEGER NOT NULL,
  created_by TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  id         TEXT PRIMARY KEY,
  github_id  INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS submissions (
  id            TEXT PRIMARY KEY,
  code_hash     TEXT NOT NULL UNIQUE,
  code_hint     TEXT NOT NULL,
  note          TEXT,
  contact       TEXT,
  status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at    INTEGER NOT NULL,
  ip_hash       TEXT,
  user_agent    TEXT,
  decided_at    INTEGER,
  decided_by    TEXT,
  decision_note TEXT,
  commit_sha    TEXT
);

CREATE INDEX IF NOT EXISTS idx_submissions_status ON submissions (status, created_at);

CREATE TABLE IF NOT EXISTS changes (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  submission_id TEXT NOT NULL REFERENCES submissions (id) ON DELETE CASCADE,
  file          TEXT NOT NULL,
  action        TEXT NOT NULL CHECK (action IN ('put', 'delete')),
  content       TEXT,
  base_blob_sha TEXT,
  result        TEXT NOT NULL DEFAULT 'pending' CHECK (result IN ('pending', 'applied', 'skipped', 'conflict')),
  UNIQUE (submission_id, file)
);

CREATE INDEX IF NOT EXISTS idx_changes_submission ON changes (submission_id);

CREATE TABLE IF NOT EXISTS audit_log (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  at            INTEGER NOT NULL,
  actor         TEXT NOT NULL,
  action        TEXT NOT NULL,
  submission_id TEXT,
  detail        TEXT
);

CREATE INDEX IF NOT EXISTS idx_audit_at ON audit_log (at);
