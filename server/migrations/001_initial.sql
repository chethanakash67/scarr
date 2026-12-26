CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username varchar(24) UNIQUE NOT NULL CHECK (username ~ '^[a-z0-9_]{3,24}$'),
  email text UNIQUE NOT NULL CHECK (email = lower(email)),
  password_hash text NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT now()
);
CREATE TABLE posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id),
  body text NOT NULL,
  char_count integer NOT NULL CHECK (char_count BETWEEN 80 AND 5000 AND char_count = char_length(body)),
  score smallint NOT NULL CHECK (score BETWEEN 0 AND 100),
  score_breakdown jsonb NOT NULL,
  keystroke_log jsonb NOT NULL CHECK (jsonb_array_length(keystroke_log) <= 20000),
  used_voice boolean NOT NULL DEFAULT false,
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  deleted_at timestamptz(3)
);
CREATE TABLE likes (
  user_id uuid NOT NULL REFERENCES users(id),
  post_id uuid NOT NULL REFERENCES posts(id),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, post_id)
);
CREATE INDEX posts_created_idx ON posts (created_at DESC, id DESC);
CREATE INDEX posts_user_idx ON posts (user_id, created_at DESC, id DESC);
CREATE INDEX likes_post_idx ON likes (post_id);
