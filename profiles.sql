CREATE TABLE IF NOT EXISTS avatars (
 person TEXT PRIMARY KEY, rev TEXT NOT NULL, image TEXT NOT NULL
) WITHOUT ROWID;
INSERT OR IGNORE INTO chat_profiles(person,nickname)
 SELECT person,nickname FROM visits WHERE trim(nickname) <> '';
