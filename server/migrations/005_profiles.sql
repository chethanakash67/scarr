ALTER TABLE users
  ADD COLUMN display_name varchar(60) CHECK (length(trim(display_name)) > 0),
  ADD COLUMN headline varchar(100) NOT NULL DEFAULT '',
  ADD COLUMN about varchar(600) NOT NULL DEFAULT '',
  ADD COLUMN location varchar(80) NOT NULL DEFAULT '',
  ADD COLUMN website varchar(300) NOT NULL DEFAULT '',
  ADD COLUMN dob date,
  ADD COLUMN show_birthday boolean NOT NULL DEFAULT false,
  ADD COLUMN theme text NOT NULL DEFAULT 'clay' CHECK(theme IN ('clay','forest','ocean','plum')),
  ADD COLUMN home_feed text NOT NULL DEFAULT 'for-you' CHECK(home_feed IN ('for-you','following','latest','top')),
  ADD COLUMN avatar bytea CHECK(octet_length(avatar)<=131072),
  ADD COLUMN avatar_version uuid,
  ADD COLUMN needs_username boolean NOT NULL DEFAULT false;

-- Only mark handles matching the old random generator on upgrade.
UPDATE users SET needs_username=true WHERE username ~ '^reader_[0-9a-f]{12}$';

CREATE TABLE appreciations (
  giver_id uuid REFERENCES users(id) ON DELETE CASCADE,
  recipient_id uuid REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY(giver_id,recipient_id),
  CHECK(giver_id<>recipient_id)
);
CREATE INDEX appreciations_received ON appreciations(recipient_id);
