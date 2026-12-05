-- Case numbers replace the secret lookup code, review gains an "observed"
-- state with configurable reasons, and reason lists become editable data.

PRAGMA foreign_keys = OFF;

DROP TABLE IF EXISTS submissions_new;
DROP TABLE IF EXISTS changes_new;

CREATE TABLE submissions_new (
  id                TEXT PRIMARY KEY,
  case_no           TEXT NOT NULL,
  note              TEXT,
  contact           TEXT,
  status            TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'observed', 'approved', 'rejected')),
  created_at        INTEGER NOT NULL,
  ip_hash           TEXT,
  user_agent        TEXT,
  decided_at        INTEGER,
  decided_by        TEXT,
  decision_note     TEXT,
  decision_reasons  TEXT,
  commit_sha        TEXT
);

INSERT INTO submissions_new (
  id, case_no, note, contact, status, created_at, ip_hash, user_agent,
  decided_at, decided_by, decision_note, decision_reasons, commit_sha
)
SELECT
  id,
  -- SQLite has no %y, so take the last two digits of %Y.
  'C-' || substr(strftime('%Y%m%d', created_at / 1000, 'unixepoch'), 3) || '-' || upper(substr(hex(randomblob(2)), 1, 4)),
  note, contact, status, created_at, ip_hash, user_agent,
  decided_at, decided_by, decision_note, NULL, commit_sha
FROM submissions;

CREATE TABLE changes_new (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  submission_id TEXT NOT NULL REFERENCES submissions_new (id) ON DELETE CASCADE,
  file          TEXT NOT NULL,
  action        TEXT NOT NULL CHECK (action IN ('put', 'delete')),
  content       TEXT,
  base_blob_sha TEXT,
  result        TEXT NOT NULL DEFAULT 'pending' CHECK (result IN ('pending', 'applied', 'skipped', 'conflict')),
  UNIQUE (submission_id, file)
);

INSERT INTO changes_new (id, submission_id, file, action, content, base_blob_sha, result)
SELECT id, submission_id, file, action, content, base_blob_sha, result FROM changes;

DROP TABLE changes;
DROP TABLE submissions;
ALTER TABLE submissions_new RENAME TO submissions;
ALTER TABLE changes_new RENAME TO changes;

CREATE UNIQUE INDEX IF NOT EXISTS idx_submissions_case_no ON submissions (case_no);
CREATE INDEX IF NOT EXISTS idx_submissions_status ON submissions (status, created_at);
CREATE INDEX IF NOT EXISTS idx_changes_submission ON changes (submission_id);

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS review_reasons (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  kind   TEXT NOT NULL CHECK (kind IN ('observe', 'reject')),
  label  TEXT NOT NULL,
  sort   INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);

INSERT INTO review_reasons (kind, label, sort) VALUES
  ('observe', '信息可能还会变动，先观察', 10),
  ('observe', '需要补充来源或证明', 20),
  ('observe', '账号疑似仍在变更', 30),
  ('reject', '资料与事实不符', 10),
  ('reject', '重复提交，已有同类条目', 20),
  ('reject', '缺少必要的账号信息', 30),
  ('reject', '不属于虚拟主播 / 社团', 40);
