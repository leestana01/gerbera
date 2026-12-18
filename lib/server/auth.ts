import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { User } from "../types.ts";
import { AppError } from "./store.ts";

export const SESSION_COOKIE = "gerbera_session";
export const SESSION_TTL = 30 * 24 * 60 * 60 * 1000;
const KEY_LENGTH = 64;

const derive = (password: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password.normalize("NFKC"), salt, KEY_LENGTH, (error, key) => (error ? reject(error) : resolve(key))),
  );

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString("base64url")}.${(await derive(password, salt)).toString("base64url")}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, key] = stored.split(".").map((part) => Buffer.from(part, "base64url"));
  return timingSafeEqual(await derive(password, salt), key);
}

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const newId = () => randomBytes(10).toString("hex");

export async function signUp(db: DatabaseSync, input: { username: string; name: string; password: string }): Promise<User> {
  const passwordHash = await hashPassword(input.password);
  const user = { id: newId(), username: input.username, name: input.name };
  const { changes } = db
    .prepare("INSERT INTO users (id, username, name, password_hash, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (username) DO NOTHING")
    .run(user.id, user.username, user.name, passwordHash, Date.now());
  if (!changes) throw new AppError(409, "이미 사용 중인 아이디예요.");
  return user;
}

// 없는 아이디도 같은 시간이 걸리게 해서 가입 여부가 드러나지 않도록 한다.
const DUMMY_HASH = `${randomBytes(16).toString("base64url")}.${randomBytes(KEY_LENGTH).toString("base64url")}`;

export async function signIn(db: DatabaseSync, username: string, password: string): Promise<User> {
  const row = db
    .prepare("SELECT id, username, name, password_hash AS hash FROM users WHERE username = ?")
    .get(username) as (User & { hash: string }) | undefined;
  const ok = await verifyPassword(password, row?.hash ?? DUMMY_HASH);
  if (!row || !ok) throw new AppError(401, "아이디 또는 비밀번호가 맞지 않아요.");
  return { id: row.id, username: row.username, name: row.name };
}

export async function updateProfile(
  db: DatabaseSync, user: User, input: { name: string; currentPassword?: string; newPassword?: string }, keepToken: string,
) {
  if (input.newPassword) {
    await signIn(db, user.username, input.currentPassword ?? "").catch(() => {
      throw new AppError(400, "현재 비밀번호가 맞지 않아요.");
    });
    db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(await hashPassword(input.newPassword), user.id);
    // 비밀번호가 바뀌면 다른 기기는 모두 로그아웃한다.
    db.prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash != ?").run(user.id, hashToken(keepToken));
  }
  db.prepare("UPDATE users SET name = ? WHERE id = ?").run(input.name, user.id);
}

export function createSession(db: DatabaseSync, userId: string): string {
  const token = randomBytes(32).toString("base64url");
  db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(Date.now());
  db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)").run(
    hashToken(token), userId, Date.now() + SESSION_TTL,
  );
  return token;
}

export function userFromToken(db: DatabaseSync, token: string | undefined): User | null {
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT u.id, u.username, u.name FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`,
    )
    .get(hashToken(token), Date.now()) as User | undefined;
  return row ? { ...row } : null;
}

/** 쓰고 있는 세션은 만료 전에 연장한다. 연장했으면 true. */
export function extendSession(db: DatabaseSync, token: string): boolean {
  const now = Date.now();
  return (
    db
      .prepare("UPDATE sessions SET expires_at = ? WHERE token_hash = ? AND expires_at BETWEEN ? AND ?")
      .run(now + SESSION_TTL, hashToken(token), now, now + SESSION_TTL / 2).changes > 0
  );
}

export function destroySession(db: DatabaseSync, token: string) {
  db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(token));
}

/* 파드가 하나뿐이므로 시도 횟수는 메모리에 둔다. */
const attempts = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  if (attempts.size > 10_000) for (const [k, v] of attempts) if (v.resetAt < now) attempts.delete(k);
  const entry = attempts.get(key);
  if (!entry || entry.resetAt < now) attempts.set(key, { count: 1, resetAt: now + windowMs });
  else if (++entry.count > limit) throw new AppError(429, "시도가 너무 많아요. 잠시 후 다시 해 주세요.");
}
