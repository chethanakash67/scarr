-- Notifications are read from likes, comments and follows, so undoing one or
-- deleting a post removes its notification. Activity before this counts as seen.
ALTER TABLE users
  ADD COLUMN notifications_seen_at timestamptz(3) NOT NULL DEFAULT now(),
  ADD COLUMN notify_likes boolean NOT NULL DEFAULT true,
  ADD COLUMN notify_comments boolean NOT NULL DEFAULT true,
  ADD COLUMN notify_follows boolean NOT NULL DEFAULT true;
CREATE INDEX recent_follows ON follows(following_id,created_at DESC);
