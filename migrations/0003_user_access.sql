ALTER TABLE user ADD COLUMN username TEXT;
ALTER TABLE user ADD COLUMN display_username TEXT;
ALTER TABLE user ADD COLUMN role TEXT NOT NULL DEFAULT 'player' CHECK (role IN ('admin', 'leader', 'player'));
ALTER TABLE user ADD COLUMN groups TEXT NOT NULL DEFAULT '[]';
CREATE UNIQUE INDEX user_username_idx ON user(username);
ALTER TABLE user ADD COLUMN access_version INTEGER NOT NULL DEFAULT 0;
