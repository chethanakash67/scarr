-- Scores keep decimals. They are stored out of 100 and shown out of 5.
ALTER TABLE posts ALTER COLUMN score TYPE numeric(5,2);
-- Up to three tags. The old single tag column stays so an older release still runs.
ALTER TABLE posts ADD COLUMN tags text[] NOT NULL DEFAULT '{}' CHECK (cardinality(tags)<=3);
UPDATE posts SET tags=ARRAY[tag::text] WHERE tag IS NOT NULL;
CREATE INDEX posts_by_tags ON posts USING gin(tags) WHERE deleted_at IS NULL;
