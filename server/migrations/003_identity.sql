-- Existing identities keep their UUIDs and social history. Never guess which
-- account to keep when an old database already contains conflicting aliases.
CREATE FUNCTION longhand_email_key(raw_email text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT CASE WHEN split_part(lower(btrim(raw_email)), '@', 2) IN ('gmail.com','googlemail.com')
    THEN replace(split_part(split_part(lower(btrim(raw_email)), '@', 1), '+', 1), '.', '') || '@gmail.com'
    ELSE lower(btrim(raw_email)) END
$$;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM users GROUP BY longhand_email_key(email) HAVING count(*) > 1)
  THEN RAISE EXCEPTION 'Existing Gmail aliases share a mailbox. Review the affected accounts before applying 003. No data merged.';
  END IF;
END $$;

ALTER TABLE users
  ALTER COLUMN password_hash DROP NOT NULL,
  ADD COLUMN email_key text GENERATED ALWAYS AS (longhand_email_key(email)) STORED UNIQUE,
  ADD COLUMN google_sub text UNIQUE,
  ADD COLUMN email_verified_at timestamptz,
  ADD COLUMN session_version integer NOT NULL DEFAULT 0,
  ADD CONSTRAINT login_method_required CHECK (password_hash IS NOT NULL OR google_sub IS NOT NULL);

CREATE TABLE email_challenges (
  id uuid PRIMARY KEY,
  email text NOT NULL,
  email_key text GENERATED ALWAYS AS (longhand_email_key(email)) STORED,
  purpose text NOT NULL CHECK (purpose IN ('signup','reset','google')),
  google_sub text,
  mac bytea NOT NULL,
  attempts smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now()+interval '10 minutes',
  UNIQUE(email_key,purpose),
  CHECK ((purpose='google') = (google_sub IS NOT NULL))
);
CREATE INDEX challenge_expiry ON email_challenges(expires_at);
