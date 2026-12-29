-- A story hidden by an administrator has both dates set, so everything that leaves out deleted
-- stories leaves it out too. Only a hidden story can be restored, never one its writer deleted.
ALTER TABLE posts ADD COLUMN hidden_at timestamptz(3) CHECK(hidden_at IS NULL OR deleted_at IS NOT NULL);
CREATE INDEX hidden_posts ON posts(hidden_at DESC,id DESC) WHERE hidden_at IS NOT NULL;
-- An open report is pending until someone starts on it. A closed one was resolved or dismissed.
ALTER TABLE reports
  ADD COLUMN reviewing_at timestamptz(3),
  ADD COLUMN outcome varchar(12) CHECK(outcome IN ('resolved','dismissed'));
CREATE INDEX closed_reports ON reports(resolved_at DESC,id DESC) WHERE resolved_at IS NOT NULL;
-- What administrators did. No links to other tables, so an entry stays when its subject is gone.
CREATE TABLE moderation_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  admin_id uuid NOT NULL,
  admin_name varchar(24) NOT NULL,
  action varchar(24) NOT NULL,
  target_kind varchar(12) NOT NULL,
  target_id uuid NOT NULL,
  target_name varchar(24) NOT NULL,
  reason varchar(500) NOT NULL DEFAULT '',
  previous jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX moderation_by_target ON moderation_log(target_id,id DESC);
-- Members without a password confirm with an emailed code before their account is deleted.
ALTER TABLE email_challenges
  DROP CONSTRAINT email_challenges_purpose_check,
  ADD CONSTRAINT email_challenges_purpose_check CHECK (purpose IN ('signup','reset','google','login','password','delete')),
  DROP CONSTRAINT password_challenge_binding,
  ADD CONSTRAINT password_challenge_binding CHECK (
    (purpose IN ('password','delete') AND password_user IS NOT NULL AND password_version IS NOT NULL)
    OR (purpose NOT IN ('password','delete') AND password_user IS NULL AND password_version IS NULL)
  );
