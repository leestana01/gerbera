import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";

/** 배열 순서가 곧 스키마 버전이다. 배포된 항목은 고치지 말고 뒤에 추가한다. */
const MIGRATIONS = [
  `
  CREATE TABLE users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX sessions_user ON sessions(user_id);

  CREATE TABLE schedules (
    id TEXT PRIMARY KEY,
    parent_id TEXT REFERENCES schedules(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX schedules_parent ON schedules(parent_id);
  CREATE TABLE members (
    schedule_id TEXT NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('manager', 'member')),
    PRIMARY KEY (schedule_id, user_id)
  ) STRICT;
  CREATE INDEX members_user ON members(user_id);
  CREATE TABLE invites (
    schedule_id TEXT PRIMARY KEY REFERENCES schedules(id) ON DELETE CASCADE,
    token TEXT NOT NULL UNIQUE,
    expires_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE cards (
    id TEXT PRIMARY KEY,
    schedule_id TEXT NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL CHECK (status IN ('todo', 'doing', 'done', 'delete_requested')),
    prev_status TEXT,
    position INTEGER NOT NULL,
    due_date TEXT,
    created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX cards_schedule ON cards(schedule_id, status, position);
  CREATE TABLE card_assignees (
    card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (card_id, user_id)
  ) STRICT;
  CREATE INDEX card_assignees_user ON card_assignees(user_id);
  CREATE TABLE checklists (
    id TEXT PRIMARY KEY,
    card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    position INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX checklists_card ON checklists(card_id);
  CREATE TABLE items (
    id TEXT PRIMARY KEY,
    checklist_id TEXT NOT NULL REFERENCES checklists(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    done INTEGER NOT NULL DEFAULT 0,
    position INTEGER NOT NULL,
    card_id TEXT UNIQUE REFERENCES cards(id) ON DELETE SET NULL
  ) STRICT;
  CREATE INDEX items_checklist ON items(checklist_id);
  `,
];

export function openDb(path: string): DatabaseSync {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA foreign_keys = ON; PRAGMA journal_mode = DELETE; PRAGMA synchronous = FULL;");
  const { user_version: version } = db.prepare("PRAGMA user_version").get() as { user_version: number };
  for (let i = version; i < MIGRATIONS.length; i++) {
    tx(db, () => {
      db.exec(MIGRATIONS[i]);
      db.exec(`PRAGMA user_version = ${i + 1}`);
    });
  }
  return db;
}

export function tx<T>(db: DatabaseSync, fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

const holder = globalThis as typeof globalThis & { __gerberaDb?: DatabaseSync };

export function getDb(): DatabaseSync {
  if (!holder.__gerberaDb) {
    const dir = resolve(/* turbopackIgnore: true */ process.env.DATA_DIR ?? "data");
    mkdirSync(dir, { recursive: true });
    const url = pathToFileURL(join(dir, "gerbera.db"));
    // NFS 의 원격 파일 락은 멈출 수 있다. 파드가 항상 하나(Recreate)일 때만 락을 끈다.
    if (process.env.SQLITE_NOLOCK === "1") url.searchParams.set("nolock", "1");
    holder.__gerberaDb = openDb(url.href);
  }
  return holder.__gerberaDb;
}
