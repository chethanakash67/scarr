-- A story its writer published without their name. The writer stays linked here, and the API leaves
-- them out of every answer. It is chosen once, while publishing, and never changes.
ALTER TABLE posts
  ADD COLUMN is_anonymous boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT anonymous_not_pinned CHECK(NOT is_anonymous OR pinned_at IS NULL),
  -- When the writer allowed Scarr to share the story elsewhere, under which wording, and when they stopped.
  ADD COLUMN share_at timestamptz(3),
  ADD COLUMN share_terms smallint,
  ADD COLUMN share_ended_at timestamptz(3),
  ADD CONSTRAINT share_dates CHECK((share_at IS NULL)=(share_terms IS NULL) AND (share_ended_at IS NULL OR share_at IS NOT NULL));
CREATE INDEX shareable_posts ON posts(share_at DESC,id DESC) WHERE share_at IS NOT NULL;
-- An account that is waiting to be deleted. What it wrote is marked deleted as well, so everything
-- that leaves out deleted stories leaves it out too. closed_at tells what comes back if they stay.
ALTER TABLE users ADD COLUMN delete_after timestamptz(3);
CREATE INDEX leaving_users ON users(delete_after) WHERE delete_after IS NOT NULL;
ALTER TABLE posts ADD COLUMN closed_at timestamptz(3) CHECK(closed_at IS NULL OR deleted_at IS NOT NULL);
ALTER TABLE comments ADD COLUMN closed_at timestamptz(3) CHECK(closed_at IS NULL OR deleted_at IS NOT NULL);
