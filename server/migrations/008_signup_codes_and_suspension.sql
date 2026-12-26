-- Cap codes per mailbox, so guesses stay limited whichever address they come from.
ALTER TABLE email_challenges
  ADD COLUMN sends smallint NOT NULL DEFAULT 1,
  ADD COLUMN window_started_at timestamptz NOT NULL DEFAULT now();

-- A suspended member cannot sign in. Their posts stay up and it can be undone.
ALTER TABLE users ADD COLUMN suspended_at timestamptz;
