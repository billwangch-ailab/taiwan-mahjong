CREATE TABLE rooms (
  code TEXT PRIMARY KEY NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0,
  data TEXT NOT NULL,
  touched INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX rooms_touched ON rooms (touched);
