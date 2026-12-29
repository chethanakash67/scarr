-- The draft a story was written in. Sending the same draft again with other tags finds the story.
ALTER TABLE posts ADD COLUMN draft_id varchar(40);
CREATE INDEX posts_by_draft ON posts(user_id,draft_id) WHERE draft_id IS NOT NULL;
-- One ID for each comment someone means to post, so trying again after a lost answer finds it.
ALTER TABLE comments ADD COLUMN submission_id uuid;
CREATE UNIQUE INDEX one_comment_per_submission ON comments(user_id,submission_id) WHERE submission_id IS NOT NULL;
-- Every draft that was published or discarded. drafts.ended holds only the newest few, and a device
-- can stay offline for longer than that. No words are kept here.
CREATE TABLE ended_drafts (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  did varchar(40) NOT NULL,
  -- The note without its time, so sending the same one again adds nothing.
  mark varchar(32) NOT NULL,
  note jsonb NOT NULL,
  ended_at timestamptz(3) NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id,did,mark)
);
INSERT INTO ended_drafts(user_id,did,mark,note)
  SELECT user_id,left(e->>'did',40),md5((e-'at')::text),e FROM drafts,jsonb_array_elements(ended) e WHERE e->>'did' IS NOT NULL
  ON CONFLICT DO NOTHING;
-- Pages of a feed are ranked as things stood when its first page was opened.
ALTER TABLE appreciations ADD COLUMN created_at timestamptz(3) NOT NULL DEFAULT '-infinity';
ALTER TABLE appreciations ALTER COLUMN created_at SET DEFAULT now();
-- Anything that was still being saved while its writer's account closed belongs with the rest.
UPDATE posts p SET deleted_at=now(),closed_at=now() FROM users u WHERE u.id=p.user_id AND u.delete_after IS NOT NULL AND p.deleted_at IS NULL;
UPDATE comments c SET deleted_at=now(),closed_at=now() FROM users u WHERE u.id=c.user_id AND u.delete_after IS NOT NULL AND c.deleted_at IS NULL;
