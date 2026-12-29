-- "I've been there". Who reacted is never shown to anyone else, only how many did.
CREATE TABLE been_there (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id,post_id)
);
CREATE INDEX been_there_post ON been_there(post_id,created_at);
ALTER TABLE users ADD COLUMN notify_been boolean NOT NULL DEFAULT true;
-- The story that led to this one. It is set once, while publishing, so a story can only point
-- to an older one: no circles, and one connection per story. Deleting the older story keeps this one.
ALTER TABLE posts
  ADD COLUMN related_to uuid REFERENCES posts(id) ON DELETE SET NULL CHECK(related_to<>id),
  ADD COLUMN experience_type varchar(20)
    CHECK(experience_type IN ('failure','achievement','experiment','realisation','unexpected','memory'));
CREATE INDEX related_posts ON posts(related_to,created_at DESC,id DESC) WHERE related_to IS NOT NULL;
-- One private draft per member. `ended` notes which drafts were published or discarded, so a
-- device that was offline does not bring them back.
CREATE TABLE drafts (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  revision integer NOT NULL DEFAULT 1,
  content jsonb,
  ended jsonb NOT NULL DEFAULT '[]',
  updated_at timestamptz(3) NOT NULL DEFAULT now()
);
