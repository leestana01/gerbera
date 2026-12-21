import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from "node:crypto";
import type { User } from "../types.ts";
import { isDuplicate, type Database, type Db } from "./db.ts";
import { AppError } from "./store.ts";

export const SESSION_COOKIE = "gerbera_session";
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
export const SESSION_TTL = 30 * DAY;
const BRIEF_SESSION_TTL = DAY;
export const CODE_TTL = 10 * MINUTE;
export const RESET_TTL = 30 * MINUTE;
const MAX_ATTEMPTS = 5;
const KEY_LENGTH = 64;

/* ── 비밀번호 ───────────────────────────────────────────────────────── */

const derive = (password: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password.normalize("NFKC"), salt, KEY_LENGTH, (error, key) => (error ? reject(error) : resolve(key))),
  );

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString("base64url")}.${(await derive(password, salt)).toString("base64url")}`;
}

async function matches(password: string, stored: string): Promise<boolean> {
  const [salt, key] = stored.split(".").map((part) => Buffer.from(part, "base64url"));
  return timingSafeEqual(await derive(password, salt), key);
}

const COMMON = new Set([
  "password", "password1", "password12", "password123", "12345678", "123456789", "1234567890", "qwerty123", "qwertyuiop",
  "11111111", "00000000", "asdfasdf", "asdf1234", "qwer1234", "1q2w3e4r", "1q2w3e4r5t", "abcd1234", "iloveyou", "87654321",
]);

function assertStrong(password: string, email: string) {
  const lower = password.toLowerCase();
  if (COMMON.has(lower) || /^(.)\1+$/.test(password)) throw new AppError(400, "너무 흔한 비밀번호예요. 다른 비밀번호를 써 주세요.");
  if (lower === email || lower === email.split("@")[0]) throw new AppError(400, "이메일과 같은 비밀번호는 쓸 수 없어요.");
}

const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const newToken = () => randomBytes(32).toString("base64url");

/* ── 이메일 인증 ────────────────────────────────────────────────────── *
 * 요청한 브라우저만 아는 ticket 과 메일로 보낸 code 가 모두 있어야 완료된다.
 * 그래서 남의 이메일로 먼저 가입을 시작해 두어도 상대의 인증을 가로챌 수 없다. */

type Pending = { ticket: string; code: string };
const newCode = () => String(randomInt(0, 1_000_000)).padStart(6, "0");

async function issue(
  db: Db, input: { purpose: "signup" | "email"; email: string; userId?: string; name?: string; passwordHash?: string },
): Promise<Pending> {
  const pending = { ticket: newToken(), code: newCode() };
  await db.run(
    `INSERT INTO verifications (ticket_hash, purpose, email, user_id, name, password_hash, code_hash, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    sha(pending.ticket), input.purpose, input.email, input.userId ?? null, input.name ?? null, input.passwordHash ?? null,
    sha(pending.ticket + pending.code), Date.now() + CODE_TTL,
  );
  return pending;
}

type Verification = { email: string; userId: string | null; name: string | null; passwordHash: string | null };

async function redeem(db: Db, purpose: "signup" | "email", ticket: string, code: string): Promise<Verification> {
  const key = sha(ticket);
  // 먼저 횟수를 올린 뒤 비교해야 동시에 여러 번 시도해도 한도를 넘지 못한다.
  const counted = await db.run(
    "UPDATE verifications SET attempts = attempts + 1 WHERE ticket_hash = ? AND purpose = ? AND attempts < ? AND expires_at > ?",
    key, purpose, MAX_ATTEMPTS, Date.now(),
  );
  if (!counted) throw new AppError(410, "인증 번호가 만료됐어요. 새 번호를 받아 주세요.");
  const row = await db.get<Verification & { codeHash: string; attempts: number }>(
    `SELECT email, user_id AS userId, name, password_hash AS passwordHash, code_hash AS codeHash, attempts
     FROM verifications WHERE ticket_hash = ?`,
    key,
  );
  if (!row) throw new AppError(410, "인증 번호가 만료됐어요. 새 번호를 받아 주세요.");
  if (row.codeHash !== sha(ticket + code)) {
    const left = MAX_ATTEMPTS - row.attempts;
    throw new AppError(400, left > 0 ? `인증 번호가 맞지 않아요. ${left}번 더 시도할 수 있어요.` : "인증 번호를 여러 번 틀렸어요. 새 번호를 받아 주세요.");
  }
  await db.run("DELETE FROM verifications WHERE ticket_hash = ?", key);
  return row;
}

export const findByEmail = (db: Db, email: string) =>
  db.get<User>("SELECT id, email, name FROM users WHERE email = ?", email);

/** 이미 가입된 이메일이면 taken 이 true. 화면에는 드러내지 않고 메일로만 알린다. */
export async function startSignup(
  db: Db, input: { email: string; name: string; password: string },
): Promise<Pending & { taken: boolean }> {
  assertStrong(input.password, input.email);
  const passwordHash = await hashPassword(input.password);
  const taken = (await findByEmail(db, input.email)) !== undefined;
  return { ...(await issue(db, { purpose: "signup", email: input.email, name: input.name, passwordHash })), taken };
}

export async function renewCode(db: Db, ticket: string): Promise<{ code: string; email: string; taken: boolean }> {
  const row = await db.get<{ email: string }>("SELECT email FROM verifications WHERE ticket_hash = ?", sha(ticket));
  if (!row) throw new AppError(410, "시간이 많이 지났어요. 처음부터 다시 해 주세요.");
  const code = newCode();
  await db.run(
    "UPDATE verifications SET code_hash = ?, attempts = 0, expires_at = ? WHERE ticket_hash = ?",
    sha(ticket + code), Date.now() + CODE_TTL, sha(ticket),
  );
  return { code, email: row.email, taken: (await findByEmail(db, row.email)) !== undefined };
}

export async function finishSignup(db: Db, ticket: string, code: string): Promise<User> {
  const { email, name, passwordHash } = await redeem(db, "signup", ticket, code);
  const user = { id: randomBytes(10).toString("hex"), email, name: name! };
  try {
    await db.run(
      "INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)",
      user.id, email, user.name, passwordHash!, Date.now(),
    );
  } catch (error) {
    if (isDuplicate(error)) throw new AppError(409, "이미 가입된 이메일이에요. 로그인해 주세요.");
    throw error;
  }
  return user;
}

/* ── 로그인 ─────────────────────────────────────────────────────────── */

// 없는 계정도 같은 시간이 걸리게 해서 가입 여부가 드러나지 않도록 한다.
const DUMMY_HASH = `${randomBytes(16).toString("base64url")}.${randomBytes(KEY_LENGTH).toString("base64url")}`;

export async function signIn(db: Db, email: string, password: string): Promise<User> {
  const row = await db.get<User & { hash: string }>(
    "SELECT id, email, name, password_hash AS hash FROM users WHERE email = ?", email,
  );
  const ok = await matches(password, row?.hash ?? DUMMY_HASH);
  if (!row || !ok) throw new AppError(401, "이메일 또는 비밀번호가 맞지 않아요.");
  return { id: row.id, email: row.email, name: row.name };
}

export const hasPassword = async (db: Db, userId: string) =>
  (await db.get<{ hash: string | null }>("SELECT password_hash AS hash FROM users WHERE id = ?", userId))?.hash != null;

/** 본인 확인. 카카오로만 가입해 비밀번호가 없는 계정은 지금 이메일을 다시 적게 한다. */
export async function confirmPassword(db: Db, user: User, password: string) {
  if (!(await hasPassword(db, user.id))) {
    if (password.trim().toLowerCase() !== user.email) throw new AppError(400, "지금 쓰는 이메일과 달라요.");
    return;
  }
  await signIn(db, user.email, password).catch((error) => {
    throw error instanceof AppError ? new AppError(400, "현재 비밀번호가 맞지 않아요.") : error;
  });
}

/* ── 비밀번호 변경·재설정 ───────────────────────────────────────────── */

export const rename = (db: Db, userId: string, name: string) => db.run("UPDATE users SET name = ? WHERE id = ?", name, userId);

export async function changePassword(db: Db, user: User, password: string, keepToken: string) {
  assertStrong(password, user.email);
  await db.run("UPDATE users SET password_hash = ? WHERE id = ?", await hashPassword(password), user.id);
  // 비밀번호가 바뀌면 다른 기기와, 아직 쓰지 않은 재설정 링크를 모두 무효로 한다.
  await db.run("DELETE FROM sessions WHERE user_id = ? AND token_hash != ?", user.id, sha(keepToken));
  await db.run("DELETE FROM password_resets WHERE user_id = ?", user.id);
}

export async function startReset(db: Db, email: string): Promise<string | null> {
  const user = await findByEmail(db, email);
  if (!user) return null;
  const token = newToken();
  await db.run(
    "INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES (?, ?, ?)", sha(token), user.id, Date.now() + RESET_TTL,
  );
  return token;
}

export const peekReset = (db: Db, token: string) =>
  db.get<User>(
    `SELECT u.id, u.email, u.name FROM password_resets r JOIN users u ON u.id = r.user_id
     WHERE r.token_hash = ? AND r.expires_at > ?`,
    sha(token), Date.now(),
  );

export async function finishReset(db: Database, token: string, password: string): Promise<User> {
  const user = await peekReset(db, token);
  if (!user) throw new AppError(410, "만료되었거나 이미 사용한 링크예요. 다시 요청해 주세요.");
  assertStrong(password, user.email);
  const hash = await hashPassword(password);
  await db.tx(async (t) => {
    // 지운 행 수로 확인해 같은 링크가 동시에 두 번 쓰이지 않게 한다.
    if (!(await t.run("DELETE FROM password_resets WHERE token_hash = ?", sha(token)))) {
      throw new AppError(410, "만료되었거나 이미 사용한 링크예요. 다시 요청해 주세요.");
    }
    await t.run("DELETE FROM password_resets WHERE user_id = ?", user.id);
    await t.run("UPDATE users SET password_hash = ? WHERE id = ?", hash, user.id);
    await t.run("DELETE FROM sessions WHERE user_id = ?", user.id);
  });
  return user;
}

/* ── 이메일 변경 ────────────────────────────────────────────────────── */

export async function startEmailChange(db: Db, user: User, email: string): Promise<Pending> {
  if (email === user.email) throw new AppError(400, "지금 쓰고 있는 이메일이에요.");
  if (await findByEmail(db, email)) throw new AppError(409, "다른 계정에서 쓰고 있는 이메일이에요.");
  return issue(db, { purpose: "email", email, userId: user.id });
}

export async function finishEmailChange(db: Db, user: User, ticket: string, code: string): Promise<string> {
  const { email, userId } = await redeem(db, "email", ticket, code);
  if (userId !== user.id) throw new AppError(403, "허용되지 않은 요청이에요.");
  try {
    await db.run("UPDATE users SET email = ? WHERE id = ?", email, user.id);
  } catch (error) {
    if (isDuplicate(error)) throw new AppError(409, "다른 계정에서 쓰고 있는 이메일이에요.");
    throw error;
  }
  await db.run("DELETE FROM password_resets WHERE user_id = ?", user.id);
  return email;
}

/* ── 카카오 ─────────────────────────────────────────────────────────── *
 * 한 이메일에는 한 계정만 있다. 카카오 계정은 그 계정에 붙는 로그인 수단이다.
 * 이미 가입된 이메일이면 바로 들어가지 않고, 그 계정으로 로그인해야 연결된다.
 * 카카오 쪽 이메일만으로 기존 계정을 열어 주면 그 이메일의 주인이 아닌 사람도 들어갈 수 있다. */

export type KakaoSignIn =
  | { kind: "signed-in"; user: User }
  | { kind: "existing"; token: string; email: string }
  | { kind: "no-email" };

export async function kakaoSignIn(
  db: Db, profile: { id: string; email: string | null; name: string | null }, retried = false,
): Promise<KakaoSignIn> {
  const linked = await db.get<User>("SELECT id, email, name FROM users WHERE kakao_id = ?", profile.id);
  if (linked) return { kind: "signed-in", user: linked };
  if (!profile.email) return { kind: "no-email" };
  if (await findByEmail(db, profile.email)) {
    const token = newToken();
    await db.run(
      "INSERT INTO kakao_pending (token_hash, kakao_id, email, expires_at) VALUES (?, ?, ?, ?)",
      sha(token), profile.id, profile.email, Date.now() + RESET_TTL,
    );
    return { kind: "existing", token, email: profile.email };
  }
  const user = { id: randomBytes(10).toString("hex"), email: profile.email, name: profile.name ?? profile.email.split("@")[0].slice(0, 30) };
  try {
    await db.run(
      "INSERT INTO users (id, email, name, password_hash, kakao_id, created_at) VALUES (?, ?, ?, NULL, ?, ?)",
      user.id, user.email, user.name, profile.id, Date.now(),
    );
  } catch (error) {
    // 두 번 눌렀거나 그 사이 같은 이메일로 가입했다. 다시 보면 둘 중 하나로 정리된다.
    if (isDuplicate(error) && !retried) return kakaoSignIn(db, profile, true);
    throw error;
  }
  return { kind: "signed-in", user };
}

/** linked: 연결됨, taken: 다른 계정에 이미 연결된 카카오 계정, other: 이 계정에 다른 카카오 계정이 연결되어 있음 */
export type KakaoLink = "linked" | "taken" | "other";

export async function linkKakao(db: Db, userId: string, kakaoId: string): Promise<KakaoLink> {
  try {
    if (await db.run("UPDATE users SET kakao_id = ? WHERE id = ? AND kakao_id IS NULL", kakaoId, userId)) return "linked";
  } catch (error) {
    if (isDuplicate(error)) return "taken";
    throw error;
  }
  const row = await db.get<{ kakaoId: string | null }>("SELECT kakao_id AS kakaoId FROM users WHERE id = ?", userId);
  return row?.kakaoId === kakaoId ? "linked" : "other";
}

/** 카카오 로그인 때 미뤄 둔 연결을, 같은 이메일의 계정으로 로그인했을 때 마친다. */
export async function claimKakao(db: Db, token: string, user: User): Promise<KakaoLink | null> {
  const row = await db.get<{ kakaoId: string; email: string }>(
    "SELECT kakao_id AS kakaoId, email FROM kakao_pending WHERE token_hash = ? AND expires_at > ?", sha(token), Date.now(),
  );
  await db.run("DELETE FROM kakao_pending WHERE token_hash = ?", sha(token));
  if (!row || row.email !== user.email) return null;
  return linkKakao(db, user.id, row.kakaoId);
}

export async function unlinkKakao(db: Db, userId: string) {
  if (!(await hasPassword(db, userId))) throw new AppError(400, "비밀번호를 먼저 정해야 카카오 연결을 끊을 수 있어요.");
  await db.run("UPDATE users SET kakao_id = NULL WHERE id = ?", userId);
}

/* ── 세션 ───────────────────────────────────────────────────────────── */

export async function createSession(db: Db, userId: string, persistent = true): Promise<string> {
  const token = newToken();
  await db.run(
    "INSERT INTO sessions (token_hash, user_id, persistent, expires_at) VALUES (?, ?, ?, ?)",
    sha(token), userId, Number(persistent), Date.now() + (persistent ? SESSION_TTL : BRIEF_SESSION_TTL),
  );
  return token;
}

export async function userFromToken(db: Db, token: string): Promise<User | null> {
  const row = await db.get<User>(
    `SELECT u.id, u.email, u.name FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ?`,
    sha(token), Date.now(),
  );
  return row ?? null;
}

/** 쓰고 있는 세션은 만료 전에 연장한다. 쿠키도 다시 구워야 하면 true. */
export async function extendSession(db: Db, token: string): Promise<boolean> {
  const now = Date.now();
  const extend = (persistent: number, ttl: number) =>
    db.run(
      "UPDATE sessions SET expires_at = ? WHERE token_hash = ? AND persistent = ? AND expires_at BETWEEN ? AND ?",
      now + ttl, sha(token), persistent, now, now + ttl / 2,
    );
  await extend(0, BRIEF_SESSION_TTL);
  return (await extend(1, SESSION_TTL)) > 0;
}

export const destroySession = (db: Db, token: string) => db.run("DELETE FROM sessions WHERE token_hash = ?", sha(token));

/* 파드가 하나뿐이므로 시도 횟수는 메모리에 둔다. */
const attempts = new Map<string, { count: number; resetAt: number }>();

export function withinLimit(key: string, limit: number, windowMs: number): boolean {
  try {
    rateLimit(key, limit, windowMs);
    return true;
  } catch {
    return false;
  }
}

export function rateLimit(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  if (attempts.size > 10_000) for (const [k, v] of attempts) if (v.resetAt < now) attempts.delete(k);
  const entry = attempts.get(key);
  if (!entry || entry.resetAt < now) attempts.set(key, { count: 1, resetAt: now + windowMs });
  else if (++entry.count > limit) {
    const minutes = Math.ceil((entry.resetAt - now) / MINUTE);
    throw new AppError(429, `시도가 너무 많아요. ${minutes}분 뒤에 다시 해 주세요.`);
  }
}
