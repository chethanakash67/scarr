-- Totals per day for the optional reading counts. There is no person, address, story or device in here,
-- and the table stays empty unless SCARR_MEASURE=on is set.
CREATE TABLE reading_counts(
  day date NOT NULL,name text NOT NULL,page text NOT NULL,detail text NOT NULL DEFAULT '',
  count integer NOT NULL DEFAULT 0 CHECK(count>=0),PRIMARY KEY(day,name,page,detail)
);
