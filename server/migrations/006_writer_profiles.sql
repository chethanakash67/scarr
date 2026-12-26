ALTER TABLE users
  ADD COLUMN writer jsonb NOT NULL DEFAULT '{}',
  ADD COLUMN show_replies boolean NOT NULL DEFAULT false,
  ADD COLUMN cover_photo bytea CHECK(octet_length(cover_photo)<=524288),
  ADD COLUMN cover_version uuid;

ALTER TABLE posts ADD COLUMN pinned_at timestamptz(3);
CREATE INDEX profile_pins ON posts(user_id,pinned_at DESC) WHERE pinned_at IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX profile_replies ON comments(user_id,created_at DESC,id DESC) WHERE deleted_at IS NULL;

CREATE TABLE bookmarks (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  saved_at timestamptz(3) NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id,post_id)
);
CREATE INDEX recent_bookmarks ON bookmarks(user_id,saved_at DESC,post_id DESC);
