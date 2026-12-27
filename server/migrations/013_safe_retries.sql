-- The website sends one ID for each story it means to publish, so trying again after a lost
-- answer finds the first post instead of adding a second one.
ALTER TABLE posts ADD COLUMN submission_id uuid;
CREATE UNIQUE INDEX one_post_per_submission ON posts(user_id,submission_id) WHERE submission_id IS NOT NULL;
-- Counts edits, so an edit that started from an older version is noticed.
ALTER TABLE posts ADD COLUMN revision integer NOT NULL DEFAULT 0;
