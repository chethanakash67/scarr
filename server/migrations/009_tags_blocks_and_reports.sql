-- One optional kind of experience per post. The API holds the list of names.
ALTER TABLE posts ADD COLUMN tag varchar(24);
CREATE INDEX posts_by_tag ON posts(tag,created_at DESC,id DESC) WHERE tag IS NOT NULL AND deleted_at IS NULL;

CREATE TABLE blocks (
  blocker_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  PRIMARY KEY(blocker_id,blocked_id),
  CHECK(blocker_id<>blocked_id)
);
CREATE INDEX blocks_reverse ON blocks(blocked_id,blocker_id);

-- user_id is the member reported. A reported comment also keeps its post.
CREATE TABLE reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid REFERENCES users(id) ON DELETE SET NULL,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id uuid REFERENCES posts(id) ON DELETE CASCADE,
  comment_id uuid REFERENCES comments(id) ON DELETE CASCADE,
  reason varchar(24) NOT NULL,
  details varchar(500) NOT NULL DEFAULT '',
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  resolved_at timestamptz(3),
  CHECK(comment_id IS NULL OR post_id IS NOT NULL)
);
CREATE UNIQUE INDEX one_open_report ON reports(reporter_id,user_id,
  coalesce(post_id,'00000000-0000-0000-0000-000000000000'),
  coalesce(comment_id,'00000000-0000-0000-0000-000000000000')) WHERE resolved_at IS NULL;
CREATE INDEX open_reports ON reports(created_at,id) WHERE resolved_at IS NULL;
