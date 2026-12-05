-- Store the submitter IP (visible to reviewers/admins), and a free-form note
-- used when the author acknowledges an existing submission for the same account.

ALTER TABLE submissions ADD COLUMN ip TEXT;
ALTER TABLE submissions ADD COLUMN extra_note TEXT;
