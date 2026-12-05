-- Authorization is derived from GitHub at login time:
--   * member of AUTH_ORG (default dd-center), or
--   * any collaborator (read and above) on GITHUB_OWNER/GITHUB_REPO.
-- The reviewers table and the bootstrap token are gone; the session carries the
-- login and the role that GitHub reported.

ALTER TABLE sessions ADD COLUMN login TEXT;
ALTER TABLE sessions ADD COLUMN role TEXT NOT NULL DEFAULT 'reviewer';

-- Old sessions have no login attached and cannot be revalidated.
DELETE FROM sessions;

DROP TABLE IF EXISTS reviewers;
