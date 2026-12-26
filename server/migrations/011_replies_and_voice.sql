-- thread_id is the top-level comment a reply is shown under. reply_to is the comment it
-- answers. Removing an account must not remove what other people replied.
ALTER TABLE comments
  ADD COLUMN thread_id uuid REFERENCES comments(id) ON DELETE SET NULL,
  ADD COLUMN reply_to uuid REFERENCES comments(id) ON DELETE SET NULL;
CREATE INDEX comment_threads ON comments(thread_id,created_at,id) WHERE thread_id IS NOT NULL;
CREATE INDEX comment_answers ON comments(reply_to) WHERE reply_to IS NOT NULL;
-- Pauses between spoken words and how many words followed. Never the words or any audio.
ALTER TABLE posts ADD COLUMN voice_log jsonb;
