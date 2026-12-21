CREATE TABLE circle_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  version INTEGER NOT NULL DEFAULT 0,
  data TEXT NOT NULL
);
INSERT INTO circle_state (id, data) VALUES (1, '{"multipliers":[3,5,10],"teams":[],"rounds":[],"adjustments":[]}');
