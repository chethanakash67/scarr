-- Visits per day by where they came from and the kind of page they began on, and how many of those same
-- visits went on to a second story. Both numbers are in one row, so a share can be worked out. There is
-- no person, address, story or device in here. Totals from before stay in reading_counts as they were:
-- they never knew which visit a second story belonged to.
CREATE TABLE reading_visits(
  day date NOT NULL,source text NOT NULL,landing text NOT NULL,
  visits integer NOT NULL DEFAULT 0 CHECK(visits>=0),
  went_on integer NOT NULL DEFAULT 0 CHECK(went_on BETWEEN 0 AND visits),
  PRIMARY KEY(day,source,landing)
);
