-- A number for every story and account that never changes and is never used again. A sitemap file is a
-- fixed range of 10,000 of them, so deleting one record cannot move another to a different file. The
-- numbers stay inside the database. Older versions of the API can go on adding rows: they get one too.
LOCK TABLE users,posts IN ACCESS EXCLUSIVE MODE;
ALTER TABLE users ADD COLUMN sitemap_number bigint;
ALTER TABLE posts ADD COLUMN sitemap_number bigint;
-- In the order the files had until now, so nothing moves when this is applied either.
UPDATE users SET sitemap_number=o.n FROM (SELECT id,row_number() OVER (ORDER BY created_at,id) AS n FROM users) o WHERE o.id=users.id;
UPDATE posts SET sitemap_number=o.n FROM (SELECT id,row_number() OVER (ORDER BY created_at,id) AS n FROM posts) o WHERE o.id=posts.id;
ALTER TABLE users ALTER COLUMN sitemap_number SET NOT NULL;
ALTER TABLE posts ALTER COLUMN sitemap_number SET NOT NULL;
-- ALWAYS: no query can change one by mistake.
ALTER TABLE users ALTER COLUMN sitemap_number ADD GENERATED ALWAYS AS IDENTITY;
ALTER TABLE posts ALTER COLUMN sitemap_number ADD GENERATED ALWAYS AS IDENTITY;
SELECT setval(pg_get_serial_sequence('users','sitemap_number'),coalesce(max(sitemap_number),0)+1,false) FROM users;
SELECT setval(pg_get_serial_sequence('posts','sitemap_number'),coalesce(max(sitemap_number),0)+1,false) FROM posts;
CREATE UNIQUE INDEX users_sitemap_number ON users(sitemap_number);
CREATE UNIQUE INDEX posts_sitemap_number ON posts(sitemap_number);
