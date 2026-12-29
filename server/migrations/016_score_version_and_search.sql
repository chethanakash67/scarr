-- Which rule gave a story its score. Stories keep the score and rule they were published with.
ALTER TABLE posts ADD COLUMN score_version smallint NOT NULL DEFAULT 1;
