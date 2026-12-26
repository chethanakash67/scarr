-- Account removal includes dependent content, including previously hidden posts.
ALTER TABLE posts DROP CONSTRAINT posts_user_id_fkey,
  ADD FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE likes DROP CONSTRAINT likes_user_id_fkey,
  ADD FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE likes DROP CONSTRAINT likes_post_id_fkey,
  ADD FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE;

-- Bind password login challenges to the account and password version checked.
ALTER TABLE email_challenges DROP CONSTRAINT email_challenges_purpose_check,
  ADD CHECK (purpose IN ('signup','reset','google','login')),
  ADD COLUMN login_user uuid REFERENCES users(id) ON DELETE CASCADE,
  ADD COLUMN login_version integer,
  ADD CHECK ((purpose='login') = (login_user IS NOT NULL AND login_version IS NOT NULL));

-- The retired launcher created all fixtures with the same random bcrypt hash,
-- reserved address suffix and timestamp. Never match a real user by name alone.
WITH fixtures AS (
  SELECT id, count(*) OVER (PARTITION BY password_hash,created_at) AS batch_size
  FROM users
  WHERE username IN ('meera','arjun_writes','sundaychai','noor','vinay','mira_k','rishi','leela','kabir','annaj','madhav','tanya','raghav','diya','sanjay','amara','jay','sam')
    AND email = username || '@example.invalid'
    AND email_verified_at IS NULL AND google_sub IS NULL
)
DELETE FROM users WHERE id IN (SELECT id FROM fixtures WHERE batch_size > 1);
