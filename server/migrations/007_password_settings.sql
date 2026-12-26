-- A settings code belongs to one signed-in account and credential version.
ALTER TABLE email_challenges
  DROP CONSTRAINT email_challenges_purpose_check,
  ADD CONSTRAINT email_challenges_purpose_check CHECK (purpose IN ('signup','reset','google','login','password')),
  ADD COLUMN password_user uuid REFERENCES users(id) ON DELETE CASCADE,
  ADD COLUMN password_version integer,
  ADD CONSTRAINT password_challenge_binding CHECK (
    (purpose='password' AND password_user IS NOT NULL AND password_version IS NOT NULL)
    OR (purpose<>'password' AND password_user IS NULL AND password_version IS NULL)
  );
