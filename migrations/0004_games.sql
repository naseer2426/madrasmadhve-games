CREATE TABLE game_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  version INTEGER NOT NULL DEFAULT 0,
  config TEXT NOT NULL,
  run TEXT
);
INSERT INTO game_state (id, config) VALUES (1, '{"teamCount":4,"teams":[{"name":"","dialogue":""},{"name":"","dialogue":""},{"name":"","dialogue":""},{"name":"","dialogue":""}]}');
