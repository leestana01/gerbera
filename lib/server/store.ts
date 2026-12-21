import { createHash, randomBytes } from "node:crypto";
import { datesAfterMove, itemDoneAfterMove, restoreStatus, statusAfterToggle } from "../apply.ts";
import type { Op } from "../ops.ts";
import type {
  Activity, Board, Bootstrap, Card, Invitation, InviteOutcome, LinkMode, Member, MyCard, Notice, PendingInvite, Role, ScheduleNode,
  SearchHit, ShareInfo, Status, TrashedCard, User,
} from "../types.ts";
import type { Database, Db } from "./db.ts";

export class AppError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
const notFound = () => new AppError(404, "찾을 수 없어요. 이미 삭제되었거나 권한이 없을 수 있어요.");
const forbidden = () => new AppError(403, "일정 관리자만 할 수 있어요.");
const inheritedOnly = () => new AppError(400, "상위 일정에서 물려받은 권한은 상위 일정에서 바꿀 수 있어요.");

const DAY = 24 * 60 * 60 * 1000;
export const INVITE_TTL = 14 * DAY;
const MAX_PENDING = 200;
/** 공유 링크는 관리자가 끌 때까지 유효하다. */
const NEVER = Number.MAX_SAFE_INTEGER;
const MAX_DEPTH = 8;

const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const newId = () => randomBytes(10).toString("hex");
const marks = (list: unknown[]) => list.map(() => "?").join(", ");

/* ── 권한 ─────────────────────────────────────────────────────────────
 * 일정은 폴더처럼 중첩되고, 권한은 위에서 아래로 상속된다.
 * 어떤 일정에서의 역할 = 자신과 모든 상위 일정에서 받은 역할 중 가장 높은 것. */

const ANCESTORS = `
  WITH RECURSIVE up AS (
    SELECT id, parent_id, 0 AS depth FROM schedules WHERE id = ?
    UNION ALL
    SELECT s.id, s.parent_id, up.depth + 1 FROM schedules s JOIN up ON s.id = up.parent_id
  )`;
const DESCENDANTS = `
  WITH RECURSIVE down AS (
    SELECT id, 0 AS depth FROM schedules WHERE id = ?
    UNION ALL
    SELECT s.id, down.depth + 1 FROM schedules s JOIN down ON s.parent_id = down.id
  )`;
/** 사용자가 볼 수 있는 모든 일정 */
const VISIBLE = `
  WITH RECURSIVE mine AS (
    SELECT schedule_id AS id, role FROM members WHERE user_id = ?
    UNION
    SELECT s.id, mine.role FROM schedules s JOIN mine ON s.parent_id = mine.id
  )`;

export async function roleOf(db: Db, userId: string, scheduleId: string): Promise<Role | null> {
  const row = await db.get<{ role: Role }>(
    `${ANCESTORS} SELECT m.role FROM members m JOIN up ON m.schedule_id = up.id
     WHERE m.user_id = ? ORDER BY m.role = 'manager' DESC LIMIT 1`,
    scheduleId, userId,
  );
  return row?.role ?? null;
}

async function requireMember(db: Db, userId: string, scheduleId: string): Promise<Role> {
  const role = await roleOf(db, userId, scheduleId);
  if (!role) throw notFound();
  return role;
}

export async function requireManager(db: Db, userId: string, scheduleId: string) {
  if ((await requireMember(db, userId, scheduleId)) !== "manager") throw forbidden();
}

async function membersOf(db: Db, scheduleId: string): Promise<Member[]> {
  const rows = await db.all<User & { role: Role; depth: number }>(
    `${ANCESTORS} SELECT u.id, u.email, u.name, m.role, up.depth
     FROM up JOIN members m ON m.schedule_id = up.id JOIN users u ON u.id = m.user_id
     ORDER BY up.depth`,
    scheduleId,
  );
  const members = new Map<string, Member>();
  for (const { depth, ...row } of rows) {
    const seen = members.get(row.id);
    if (!seen) members.set(row.id, { ...row, inherited: depth > 0 });
    else if (row.role === "manager" && seen.role !== "manager") {
      members.set(row.id, { ...seen, role: "manager", inherited: true });
    }
  }
  return [...members.values()].sort(
    (a, b) => Number(b.role === "manager") - Number(a.role === "manager") || a.name.localeCompare(b.name, "ko"),
  );
}

async function requireSomeManager(db: Db, scheduleId: string) {
  if (!(await membersOf(db, scheduleId)).some((m) => m.role === "manager")) {
    throw new AppError(409, "일정에는 관리자가 한 명 이상 있어야 해요. 다른 사람을 먼저 관리자로 지정해 주세요.");
  }
}

/** 관리자가 아니게 된 사람이 보낸, 아직 수락되지 않은 초대를 거둔다. */
const withdrawInvites = (db: Db, userId: string, scheduleIds: string[]) =>
  db.run(`DELETE FROM email_invites WHERE invited_by = ? AND schedule_id IN (${marks(scheduleIds)})`, userId, ...scheduleIds);

/** 권한 구조가 바뀐 뒤, 더 이상 접근할 수 없는 사람을 담당자에서 뺀다. */
async function pruneAssignees(db: Db, scheduleId: string) {
  for (const { id } of await db.all<{ id: string }>(`${DESCENDANTS} SELECT id FROM down`, scheduleId)) {
    const allowed = (await membersOf(db, id)).map((m) => m.id);
    await db.run(
      `DELETE a FROM card_assignees a JOIN cards c ON c.id = a.card_id
       WHERE c.schedule_id = ? ${allowed.length ? `AND a.user_id NOT IN (${marks(allowed)})` : ""}`,
      id, ...allowed,
    );
  }
}

/* ── 잠금 ─────────────────────────────────────────────────────────────
 * 같은 일정 트리에 대한 쓰기는 최상위 일정 행을 잠가 한 번에 하나씩 처리한다.
 * 그래야 카드 순서나 '관리자 한 명 이상' 같은 규칙이 동시 요청에도 깨지지 않는다. */

async function lockTrees(db: Db, scheduleIds: string[]) {
  const locked = new Set<string>();
  for (;;) {
    const roots = new Set<string>();
    for (const id of scheduleIds) {
      const root = await db.get<{ id: string }>(`${ANCESTORS} SELECT id FROM up WHERE parent_id IS NULL`, id);
      if (root) roots.add(root.id);
    }
    const missing = [...roots].filter((id) => !locked.has(id)).sort();
    if (missing.length === 0) return;
    // 기다리는 동안 트리가 다른 곳으로 옮겨졌을 수 있으므로 잠근 뒤 다시 확인한다.
    await db.all(`SELECT id FROM schedules WHERE id IN (${marks(missing)}) ORDER BY id FOR UPDATE`, ...missing);
    missing.forEach((id) => locked.add(id));
  }
}

async function schedulesOf(db: Db, op: Op): Promise<string[]> {
  const via = async (sql: string, id: string) => (await db.all<{ id: string }>(sql, id)).map((r) => r.id);
  const CARD = "SELECT schedule_id AS id FROM cards WHERE id = ?";
  const LIST = "SELECT c.schedule_id AS id FROM checklists l JOIN cards c ON c.id = l.card_id WHERE l.id = ?";
  switch (op.type) {
    case "schedule.create":
      return op.parentId ? [op.parentId] : [];
    case "schedule.move":
      return op.parentId ? [op.id, op.parentId] : [op.id];
    case "schedule.rename":
    case "schedule.delete":
      return [op.id];
    case "comment.create":
    case "checklist.create":
      return via(CARD, op.cardId);
    case "comment.delete":
      return via("SELECT c.schedule_id AS id FROM activities a JOIN cards c ON c.id = a.card_id WHERE a.id = ?", op.id);
    case "item.create":
      return via(LIST, op.checklistId);
    default:
      if ("scheduleId" in op) return [op.scheduleId];
      if (op.type.startsWith("card.")) return via(CARD, op.id);
      if (op.type.startsWith("checklist.")) return via(LIST, op.id);
      return via(
        `SELECT c.schedule_id AS id FROM items i JOIN checklists l ON l.id = i.checklist_id
         JOIN cards c ON c.id = l.card_id WHERE i.id = ?`,
        op.id,
      );
  }
}

/* ── 조회 ───────────────────────────────────────────────────────────── */

export async function bootstrap(db: Db, user: User): Promise<Bootstrap> {
  const schedules = await db.all<ScheduleNode>(
    `${VISIBLE}
     SELECT s.id, s.parent_id AS parentId, s.name,
       IF(MAX(mine.role = 'manager'), 'manager', 'member') AS role,
       (SELECT COUNT(*) FROM cards c JOIN card_assignees a ON a.card_id = c.id
        WHERE c.schedule_id = s.id AND c.deleted_at IS NULL AND a.user_id = ? AND c.status IN ('todo', 'doing')) AS mine
     FROM mine JOIN schedules s ON s.id = mine.id
     GROUP BY s.id ORDER BY s.created_at, s.id`,
    user.id, user.id,
  );
  const unread = await db.get<{ n: number }>(
    "SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL", user.id,
  );
  // 상위 일정에 권한이 없으면 최상위처럼 보여 준다.
  const visible = new Set(schedules.map((s) => s.id));
  const login = await db.get<{ password: number; kakao: number }>(
    "SELECT password_hash IS NOT NULL AS password, kakao_id IS NOT NULL AS kakao FROM users WHERE id = ?", user.id,
  );
  return {
    user: { id: user.id, email: user.email, name: user.name },
    account: { password: Boolean(login?.password), kakao: Boolean(login?.kakao), kakaoReady: Boolean(process.env.KAKAO_REST_API_KEY) },
    schedules: schedules.map((s) => ({ ...s, parentId: s.parentId && visible.has(s.parentId) ? s.parentId : null })),
    unread: unread!.n,
    invitations: await db.all<Invitation>(
      `SELECT i.id, s.name AS scheduleName, u.name AS inviterName, i.role
       FROM email_invites i JOIN schedules s ON s.id = i.schedule_id LEFT JOIN users u ON u.id = i.invited_by
       WHERE i.email = ? AND i.expires_at > ? ORDER BY i.created_at DESC`,
      user.email, Date.now(),
    ),
  };
}

export async function getBoard(db: Db, userId: string, scheduleId: string): Promise<Board> {
  const role = await requireMember(db, userId, scheduleId);
  const [schedule, members, rows, assignees, lists, items, requests] = await Promise.all([
    db.get<{ id: string; name: string; parentId: string | null }>(
      "SELECT id, name, parent_id AS parentId FROM schedules WHERE id = ?", scheduleId,
    ),
    membersOf(db, scheduleId),
    db.all<Omit<Card, "assignees" | "checklists">>(
      `SELECT id, title, description, status, prev_status AS prevStatus, due_date AS dueDate, delete_by AS deleteBy,
         delete_reason AS deleteReason, created_by AS createdBy, created_at AS createdAt,
         completed_at AS completedAt, shared_at AS sharedAt,
         (SELECT COUNT(*) FROM activities a WHERE a.card_id = cards.id AND a.kind = 'comment') AS comments
       FROM cards WHERE schedule_id = ? AND deleted_at IS NULL ORDER BY position, created_at DESC`,
      scheduleId,
    ),
    db.all<{ cardId: string; userId: string }>(
      `SELECT a.card_id AS cardId, a.user_id AS userId FROM card_assignees a
       JOIN cards c ON c.id = a.card_id WHERE c.schedule_id = ? ORDER BY a.position`,
      scheduleId,
    ),
    db.all<{ id: string; cardId: string; title: string }>(
      `SELECT l.id, l.card_id AS cardId, l.title FROM checklists l JOIN cards c ON c.id = l.card_id
       WHERE c.schedule_id = ? AND l.deleted_at IS NULL ORDER BY l.position`,
      scheduleId,
    ),
    db.all<{ id: string; listId: string; title: string; done: number; cardId: string | null }>(
      `SELECT i.id, i.checklist_id AS listId, i.title, i.done, i.card_id AS cardId FROM items i
       JOIN checklists l ON l.id = i.checklist_id JOIN cards c ON c.id = l.card_id
       WHERE c.schedule_id = ? AND i.deleted_at IS NULL ORDER BY i.position`,
      scheduleId,
    ),
    role === "manager"
      ? db.get<{ n: number }>("SELECT COUNT(*) AS n FROM join_requests WHERE schedule_id = ? AND denied_at IS NULL", scheduleId)
      : undefined,
  ]);
  if (!schedule) throw notFound();

  // 조회 사이에 바뀐 행이 있을 수 있으므로, 짝이 없는 것은 건너뛴다.
  const cards = rows.map((c): Card => ({ ...c, assignees: [], checklists: [] }));
  const byCard = new Map(cards.map((c) => [c.id, c]));
  for (const a of assignees) byCard.get(a.cardId)?.assignees.push(a.userId);
  const byList = new Map<string, Card["checklists"][number]>();
  for (const l of lists) {
    const list = { id: l.id, title: l.title, items: [] };
    byList.set(l.id, list);
    byCard.get(l.cardId)?.checklists.push(list);
  }
  for (const i of items) {
    // 지워진 카드와의 연결은 되돌리기를 위해 DB 에만 남아 있다.
    const cardId = i.cardId && byCard.has(i.cardId) ? i.cardId : null;
    byList.get(i.listId)?.items.push({ id: i.id, title: i.title, done: i.done === 1, cardId });
  }
  return { ...schedule, role, members, requests: requests?.n ?? 0, cards };
}

export function myCards(db: Db, userId: string): Promise<MyCard[]> {
  const count = (extra: string) =>
    `(SELECT COUNT(*) FROM items i JOIN checklists l ON l.id = i.checklist_id
      WHERE l.card_id = c.id AND l.deleted_at IS NULL AND i.deleted_at IS NULL ${extra})`;
  return db.all<MyCard>(
    `SELECT c.id, c.title, c.status, c.due_date AS dueDate, s.id AS scheduleId, s.name AS scheduleName,
       ${count("")} AS total, ${count("AND i.done = 1")} AS done
     FROM cards c JOIN card_assignees a ON a.card_id = c.id JOIN schedules s ON s.id = c.schedule_id
     WHERE a.user_id = ? AND c.deleted_at IS NULL AND c.status IN ('todo', 'doing')
     ORDER BY c.due_date IS NULL, c.due_date, c.status = 'todo', c.created_at DESC`,
    userId,
  );
}

export function search(db: Db, userId: string, query: string): Promise<SearchHit[]> {
  const like = `%${query.replace(/[\\%_]/g, "\\$&")}%`;
  return db.all<SearchHit>(
    `${VISIBLE}
     SELECT DISTINCT c.id, c.title, c.status, s.id AS scheduleId, s.name AS scheduleName, c.created_at
     FROM cards c JOIN mine ON mine.id = c.schedule_id JOIN schedules s ON s.id = c.schedule_id
     WHERE c.deleted_at IS NULL AND (c.title LIKE ? OR c.description LIKE ?)
     ORDER BY c.status IN ('todo', 'doing') DESC, c.created_at DESC LIMIT 20`,
    userId, like, like,
  );
}

export async function getTimeline(db: Db, userId: string, cardId: string): Promise<Activity[]> {
  await cardFor(db, userId, cardId);
  return db.all<Activity>(
    `SELECT a.id, a.kind, a.text, a.user_id AS userId, u.name AS userName, a.created_at AS createdAt
     FROM activities a LEFT JOIN users u ON u.id = a.user_id WHERE a.card_id = ? ORDER BY a.seq`,
    cardId,
  );
}

/** 아직 되돌릴 수 있는 삭제된 카드 */
export async function getTrash(db: Db, userId: string, scheduleId: string): Promise<TrashedCard[]> {
  await requireManager(db, userId, scheduleId);
  return db.all<TrashedCard>(
    `SELECT id, title, deleted_at AS deletedAt FROM cards
     WHERE schedule_id = ? AND deleted_at IS NOT NULL ORDER BY deleted_at DESC LIMIT 100`,
    scheduleId,
  );
}

export async function getNotices(db: Db, userId: string): Promise<Notice[]> {
  const rows = await db.all<Omit<Notice, "gone" | "unread"> & { gone: number; unread: number }>(
    `SELECT n.id, n.kind, n.text, u.name AS actorName, c.id AS cardId, c.title AS cardTitle,
       s.id AS scheduleId, s.name AS scheduleName, (c.id IS NOT NULL AND c.deleted_at IS NOT NULL) AS gone,
       n.created_at AS createdAt, n.read_at IS NULL AS unread
     FROM notifications n LEFT JOIN cards c ON c.id = n.card_id
     JOIN schedules s ON s.id = COALESCE(n.schedule_id, c.schedule_id)
     LEFT JOIN users u ON u.id = n.actor_id
     WHERE n.user_id = ? ORDER BY n.id DESC LIMIT 50`,
    userId,
  );
  return rows.map((r) => ({ ...r, gone: r.gone === 1, unread: r.unread === 1 }));
}

/** 화면에 실제로 보여 준 것까지만 읽음으로 바꾼다. */
export const readNotices = (db: Db, userId: string, upTo: number) =>
  db.run("UPDATE notifications SET read_at = ? WHERE user_id = ? AND id <= ? AND read_at IS NULL", Date.now(), userId, upTo);

/* ── 공유 ─────────────────────────────────────────────────────────────
 * 들어오는 길은 세 가지이고, 모두 관리자의 결정을 거친다.
 *  1. 이메일 초대: 관리자가 주소를 지정한다. 이미 함께 일하는 사람은 바로 추가되고,
 *     그 밖의 사람은 가입 여부와 상관없이 '초대됨' 이 된다 (가입 여부를 알려 주지 않기 위해).
 *  2. 공유 링크: 관리자가 켠 동안만. 기본은 승인 후 참여.
 *  3. 참여 요청: 권한이 없는 사람이 요청하고 관리자가 승인한다. */

/** 어떤 일정에서든 이미 함께하고 있는 사람들 */
const colleaguesOf = (db: Db, userId: string) =>
  db.all<User>(
    `${VISIBLE}, up AS (
       SELECT id FROM mine
       UNION SELECT s.parent_id FROM schedules s JOIN up ON s.id = up.id WHERE s.parent_id IS NOT NULL
     )
     SELECT DISTINCT u.id, u.email, u.name FROM members m JOIN users u ON u.id = m.user_id
     WHERE m.schedule_id IN (SELECT id FROM up) AND u.id != ? ORDER BY u.name`,
    userId, userId,
  );

export async function getShare(db: Db, userId: string, scheduleId: string): Promise<ShareInfo> {
  await requireManager(db, userId, scheduleId);
  const now = Date.now();
  const [link, invites, requests, people, members] = await Promise.all([
    db.get<NonNullable<ShareInfo["link"]>>("SELECT token, mode FROM invites WHERE schedule_id = ? AND expires_at > ?", scheduleId, now),
    db.all<PendingInvite & { createdAt: number; expiresAt: number }>(
      `SELECT id, email, role, mail, created_at AS createdAt, expires_at AS expiresAt
       FROM email_invites WHERE schedule_id = ? ORDER BY created_at DESC`,
      scheduleId,
    ),
    db.all<User>(
      `SELECT u.id, u.email, u.name FROM join_requests r JOIN users u ON u.id = r.user_id
       WHERE r.schedule_id = ? AND r.denied_at IS NULL ORDER BY r.created_at`,
      scheduleId,
    ),
    colleaguesOf(db, userId),
    membersOf(db, scheduleId),
  ]);
  const here = new Set(members.map((m) => m.id));
  return {
    link: link ?? null,
    invites: invites.map(({ createdAt, expiresAt, ...i }) => ({
      ...i,
      expired: expiresAt <= now,
      // 보내는 도중 서버가 바뀌면 결과가 남지 않는다. 오래 걸리면 실패로 본다.
      mail: i.mail === "sending" && createdAt < now - 2 * 60_000 ? "failed" : i.mail,
    })),
    requests,
    people: people.filter((p) => !here.has(p.id)),
  };
}

/** 멤버로 넣거나, 더 높은 권한을 받았으면 올린다. 기다리던 초대와 요청은 정리한다. */
async function join(db: Db, user: { id: string; email: string }, scheduleId: string, role: Role): Promise<boolean> {
  const current = await roleOf(db, user.id, scheduleId);
  const changes = !current || (role === "manager" && current !== "manager");
  if (changes) {
    await db.run(
      "INSERT INTO members (schedule_id, user_id, role) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE role = VALUES(role)",
      scheduleId, user.id, role,
    );
  }
  await db.run("DELETE FROM join_requests WHERE schedule_id = ? AND user_id = ?", scheduleId, user.id);
  await db.run("DELETE FROM email_invites WHERE schedule_id = ? AND email = ?", scheduleId, user.email);
  return changes;
}

export type Outgoing = InviteOutcome & { inviteId?: string; token?: string };

/** allow 는 이 주소로 지금 메일을 더 보내도 되는지 답한다. */
export function inviteByEmail(
  db: Database, me: User, scheduleId: string, emails: string[], role: Role, allow: (email: string) => boolean,
): Promise<{ scheduleName: string; results: Outgoing[] }> {
  return db.tx(async (t) => {
    await lockTrees(t, [scheduleId]);
    await requireManager(t, me.id, scheduleId);
    const schedule = await t.get<{ name: string }>("SELECT name FROM schedules WHERE id = ?", scheduleId);
    const colleagues = new Map((await colleaguesOf(t, me.id)).map((u) => [u.email.toLowerCase(), u]));
    const members = new Map((await membersOf(t, scheduleId)).map((m) => [m.email.toLowerCase(), m]));
    const pending = await t.get<{ n: number }>("SELECT COUNT(*) AS n FROM email_invites WHERE schedule_id = ?", scheduleId);
    if (pending!.n + emails.length > MAX_PENDING) throw new AppError(400, "답을 기다리는 초대가 너무 많아요. 쓰지 않는 초대를 먼저 취소해 주세요.");

    const results: Outgoing[] = [];
    for (const email of new Set(emails)) {
      const member = members.get(email);
      if (member && (member.role === "manager" || role === "member")) {
        results.push({ email, status: "already" });
        continue;
      }
      if (!allow(email)) {
        results.push({ email, status: "limited" });
        continue;
      }
      const known = member ?? colleagues.get(email);
      if (known) {
        await join(t, known, scheduleId, role);
        await notify(t, me.id, { id: null, scheduleId }, "added", [known.id]);
        results.push({ email, status: "added" });
        continue;
      }
      const token = randomBytes(24).toString("base64url");
      const id = newId();
      // 다시 초대하면 예전 메일의 링크 대신 새 링크만 쓸 수 있다.
      await t.run("DELETE FROM email_invites WHERE schedule_id = ? AND email = ?", scheduleId, email);
      await t.run(
        `INSERT INTO email_invites (id, schedule_id, email, role, token_hash, invited_by, mail, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, 'sending', ?, ?)`,
        id, scheduleId, email, role, sha(token), me.id, Date.now(), Date.now() + INVITE_TTL,
      );
      results.push({ email, status: "invited", inviteId: id, token });
    }
    return { scheduleName: schedule!.name, results };
  });
}

export const markInviteMail = (db: Db, id: string, mail: "sent" | "failed") =>
  db.run("UPDATE email_invites SET mail = ? WHERE id = ?", mail, id);

export type InvitePeek = { scheduleId: string; name: string } & (
  | { kind: "link"; mode: LinkMode }
  | { kind: "email"; id: string; email: string; role: Role; inviterName: string | null; hasAccount: boolean }
);

export async function peekInvite(db: Db, token: string): Promise<InvitePeek | null> {
  const link = await db.get<{ scheduleId: string; name: string; mode: LinkMode }>(
    `SELECT s.id AS scheduleId, s.name, i.mode FROM invites i JOIN schedules s ON s.id = i.schedule_id
     WHERE i.token = ? AND i.expires_at > ?`,
    token, Date.now(),
  );
  if (link) return { kind: "link", ...link };
  const mail = await db.get<{
    scheduleId: string; name: string; id: string; email: string; role: Role; inviterName: string | null; hasAccount: number;
  }>(
    `SELECT s.id AS scheduleId, s.name, i.id, i.email, i.role, u.name AS inviterName,
       EXISTS (SELECT 1 FROM users x WHERE x.email = i.email) AS hasAccount
     FROM email_invites i JOIN schedules s ON s.id = i.schedule_id LEFT JOIN users u ON u.id = i.invited_by
     WHERE i.token_hash = ? AND i.expires_at > ?`,
    sha(token), Date.now(),
  );
  return mail ? { ...mail, kind: "email", hasAccount: mail.hasAccount === 1 } : null;
}

/** joined 가 false 면 관리자의 승인을 기다린다. managers 는 새 요청을 메일로 알릴 사람들. */
export type JoinResult = { scheduleId: string; joined: boolean; managers: User[]; scheduleName: string };
const invalidInvite = () => new AppError(410, "만료되었거나 취소된 초대예요. 일정 관리자에게 다시 요청해 주세요.");

export function redeemInvite(db: Database, user: User, token: string): Promise<JoinResult> {
  return db.tx(async (t) => {
    const first = await peekInvite(t, token);
    if (!first) throw invalidInvite();
    await lockTrees(t, [first.scheduleId]);
    const invite = await peekInvite(t, token); // 기다리는 동안 취소되거나 링크 설정이 바뀌었을 수 있다.
    if (!invite) throw invalidInvite();
    const mine = invite.kind === "email" && invite.email.toLowerCase() === user.email.toLowerCase();
    if (mine) return accept(t, user, invite.id);
    if (invite.kind === "link" && invite.mode === "open") {
      await join(t, user, invite.scheduleId, "member");
      return { scheduleId: invite.scheduleId, joined: true, managers: [], scheduleName: invite.name };
    }
    // 승인이 필요한 링크이거나, 다른 사람에게 온 초대 메일을 전달받은 경우
    return askToJoin(t, user, invite.scheduleId);
  });
}

async function accept(t: Db, user: User, inviteId: string): Promise<JoinResult> {
  const invite = await t.get<{ scheduleId: string; name: string; role: Role; invitedBy: string | null }>(
    `SELECT i.schedule_id AS scheduleId, s.name, i.role, i.invited_by AS invitedBy
     FROM email_invites i JOIN schedules s ON s.id = i.schedule_id WHERE i.id = ? AND i.email = ? AND i.expires_at > ?`,
    inviteId, user.email, Date.now(),
  );
  if (!invite) throw invalidInvite();
  await join(t, user, invite.scheduleId, invite.role);
  await notify(t, user.id, { id: null, scheduleId: invite.scheduleId }, "joined", [invite.invitedBy]);
  return { scheduleId: invite.scheduleId, joined: true, managers: [], scheduleName: invite.name };
}

/** 앱 안에서 초대에 답한다. */
export function answerInvitation(db: Database, user: User, inviteId: string, yes: boolean): Promise<{ scheduleId: string }> {
  return db.tx(async (t) => {
    const invite = await t.get<{ scheduleId: string; invitedBy: string | null }>(
      "SELECT schedule_id AS scheduleId, invited_by AS invitedBy FROM email_invites WHERE id = ? AND email = ?", inviteId, user.email,
    );
    if (!invite) throw invalidInvite();
    await lockTrees(t, [invite.scheduleId]);
    if (yes) return accept(t, user, inviteId);
    if (await t.run("DELETE FROM email_invites WHERE id = ?", inviteId)) {
      await notify(t, user.id, { id: null, scheduleId: invite.scheduleId }, "declined", [invite.invitedBy]);
    }
    return { scheduleId: invite.scheduleId };
  });
}

async function askToJoin(t: Db, user: User, scheduleId: string): Promise<JoinResult> {
  const schedule = await t.get<{ name: string }>("SELECT name FROM schedules WHERE id = ?", scheduleId);
  const waiting = { scheduleId, joined: false, managers: [], scheduleName: schedule?.name ?? "" };
  if (!schedule) return waiting;
  if (await roleOf(t, user.id, scheduleId)) return { ...waiting, joined: true };
  // 거절된 뒤 7일 동안은 다시 요청해도 관리자를 귀찮게 하지 않는다 (sweep 참고).
  if (await t.get("SELECT 1 AS x FROM join_requests WHERE schedule_id = ? AND user_id = ?", scheduleId, user.id)) return waiting;
  await t.run("INSERT INTO join_requests (schedule_id, user_id, created_at) VALUES (?, ?, ?)", scheduleId, user.id, Date.now());
  const managers = (await membersOf(t, scheduleId)).filter((m) => m.role === "manager");
  await notify(t, user.id, { id: null, scheduleId }, "join_requested", managers.map((m) => m.id));
  return { ...waiting, managers };
}

/** 주소만 아는 사람의 요청. 일정이 없어도 같은 답을 해서 존재 여부를 알려 주지 않는다. */
export const requestAccess = (db: Database, user: User, scheduleId: string): Promise<JoinResult> =>
  db.tx(async (t) => {
    await lockTrees(t, [scheduleId]);
    return askToJoin(t, user, scheduleId);
  });

/** 이 일정이 바뀌었을 때 알려야 하는 사람들 (하위 일정만 볼 수 있는 사람 포함). */
export async function audienceOf(db: Db, scheduleId: string): Promise<string[]> {
  const rows = await db.all<{ id: string }>(
    `${ANCESTORS}, down AS (
       SELECT id FROM schedules WHERE id = ?
       UNION ALL SELECT s.id FROM schedules s JOIN down ON s.parent_id = down.id
     )
     SELECT DISTINCT user_id AS id FROM members
     WHERE schedule_id IN (SELECT id FROM up) OR schedule_id IN (SELECT id FROM down)`,
    scheduleId, scheduleId,
  );
  return rows.map((r) => r.id);
}

/* ── 탈퇴 ───────────────────────────────────────────────────────────── */

/**
 * 나만 관리하는 일정에 다른 사람이 있으면 막고, 혼자 쓰던 일정은 함께 지운다.
 * 카드와 댓글은 동료들의 기록이므로 작성자만 비운 채 남긴다. 변경을 알려야 할 동료를 돌려준다.
 */
export function deleteAccount(db: Database, userId: string): Promise<string[]> {
  return db.tx(async (t) => {
    const managed = (await t.all<{ id: string }>(
      "SELECT schedule_id AS id FROM members WHERE user_id = ?", userId,
    )).map((r) => r.id);
    await lockTrees(t, managed);
    const colleagues = new Set<string>();
    const alone: string[] = [];
    const blocked: string[] = [];
    for (const id of managed) {
      (await audienceOf(t, id)).forEach((other) => other !== userId && colleagues.add(other));
      if ((await membersOf(t, id)).some((m) => m.id !== userId && m.role === "manager")) continue;
      const others = (await audienceOf(t, id)).some((other) => other !== userId);
      if (others) blocked.push((await t.get<{ name: string }>("SELECT name FROM schedules WHERE id = ?", id))!.name);
      else alone.push(id);
    }
    if (blocked.length) {
      throw new AppError(409, `다른 멤버가 있는 일정에 관리자가 없게 돼요. 먼저 관리자를 넘기거나 일정을 삭제해 주세요: ${blocked.join(", ")}`);
    }
    for (const id of alone) await t.run("DELETE FROM schedules WHERE id = ?", id);
    await t.run("DELETE FROM users WHERE id = ?", userId);
    return [...colleagues];
  });
}

/* ── 변경 ───────────────────────────────────────────────────────────── */

type CardRow = {
  id: string; scheduleId: string; title: string; status: Status; prevStatus: Status | null;
  deleteBy: string | null; createdBy: string | null; deletedAt: number | null;
  completedAt: number | null; sharedAt: number | null;
};

async function cardFor(db: Db, userId: string, cardId: string, deleted = false): Promise<CardRow> {
  const card = await db.get<CardRow>(
    `SELECT id, schedule_id AS scheduleId, title, status, prev_status AS prevStatus, delete_by AS deleteBy,
       created_by AS createdBy, deleted_at AS deletedAt, completed_at AS completedAt, shared_at AS sharedAt FROM cards WHERE id = ?`,
    cardId,
  );
  if (!card || (card.deletedAt !== null && !deleted)) throw notFound();
  await requireMember(db, userId, card.scheduleId);
  return card;
}

async function checklistFor(db: Db, userId: string, id: string, deleted = false) {
  const row = await db.get<{ id: string; cardId: string; deletedAt: number | null }>(
    "SELECT id, card_id AS cardId, deleted_at AS deletedAt FROM checklists WHERE id = ?", id,
  );
  if (!row || (row.deletedAt !== null && !deleted)) throw notFound();
  return { ...row, scheduleId: (await cardFor(db, userId, row.cardId)).scheduleId };
}

async function itemFor(db: Db, userId: string, id: string, deleted = false) {
  const row = await db.get<{ id: string; listId: string; title: string; done: number; cardId: string | null; deletedAt: number | null }>(
    `SELECT i.id, i.checklist_id AS listId, i.title, i.done, c.id AS cardId, i.deleted_at AS deletedAt
     FROM items i LEFT JOIN cards c ON c.id = i.card_id AND c.deleted_at IS NULL WHERE i.id = ?`,
    id,
  );
  if (!row || (row.deletedAt !== null && !deleted)) throw notFound();
  return { ...row, scheduleId: (await checklistFor(db, userId, row.listId)).scheduleId };
}

async function log(db: Db, cardId: string, userId: string, kind: Activity["kind"], text: string | null, id = newId()) {
  await db.run(
    "INSERT INTO activities (id, card_id, user_id, kind, text, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    id, cardId, userId, kind, text, Date.now(),
  );
}

async function notify(
  db: Db, me: string, card: { id: string | null; scheduleId: string }, kind: Notice["kind"], to: (string | null)[], text: string | null = null,
) {
  const reachable = new Set((await membersOf(db, card.scheduleId)).map((m) => m.id));
  for (const userId of new Set(to)) {
    if (!userId || userId === me || !reachable.has(userId)) continue;
    await db.run(
      "INSERT INTO notifications (user_id, actor_id, card_id, schedule_id, kind, text, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      userId, me, card.id, card.id ? null : card.scheduleId, kind, text && [...text].slice(0, 200).join(""), Date.now(),
    );
  }
}

const assigneesOf = async (db: Db, cardId: string) =>
  (await db.all<{ id: string }>("SELECT user_id AS id FROM card_assignees WHERE card_id = ? ORDER BY position", cardId)).map((r) => r.id);

async function reorder(db: Db, card: CardRow, status: Status, where: { beforeId: string | null } | "top") {
  const column = (await db.all<{ id: string }>(
    `SELECT id FROM cards WHERE schedule_id = ? AND status = ? AND deleted_at IS NULL AND id != ?
     ORDER BY position, created_at DESC`,
    card.scheduleId, status, card.id,
  )).map((r) => r.id);
  let at = column.length;
  if (where === "top") at = 0;
  else if (where.beforeId) {
    const i = column.indexOf(where.beforeId);
    if (i >= 0) at = i;
  }
  column.splice(at, 0, card.id);
  await db.run(
    `UPDATE cards SET position = FIELD(id, ${marks(column)}) WHERE id IN (${marks(column)})`, ...column, ...column,
  );
}

async function placeCard(
  db: Db, me: string, card: CardRow, status: Status, where: { beforeId: string | null } | "top",
  how: { kind?: "restored"; reason?: string | null } = {},
) {
  const moved = card.status !== status;
  const requested = status === "delete_requested";
  if (moved) {
    const { completedAt, sharedAt } = datesAfterMove(card, status, Date.now());
    await db.run(
      "UPDATE cards SET status = ?, prev_status = ?, delete_by = ?, delete_reason = ?, completed_at = ?, shared_at = ? WHERE id = ?",
      status, card.status, requested ? me : null, requested ? how.reason || null : null, completedAt, sharedAt, card.id,
    );
  }
  // 공유 완료는 날짜순으로만 보므로 순서를 매기지 않는다. 계속 쌓이는 곳이라 매번 다시 매기면 느려진다.
  if (status !== "shared") await reorder(db, card, status, where);
  if (!moved) return;

  const done = itemDoneAfterMove(status);
  if (done !== undefined) await db.run("UPDATE items SET done = ? WHERE card_id = ?", Number(done), card.id);

  if (requested) {
    await log(db, card.id, me, "delete_requested", how.reason || null);
    const managers = (await membersOf(db, card.scheduleId)).filter((m) => m.role === "manager").map((m) => m.id);
    await notify(db, me, card, "delete_requested", managers, how.reason || null);
  } else {
    await log(db, card.id, me, how.kind ?? "status", status);
    if (card.status === "delete_requested") await notify(db, me, card, "restored", [card.deleteBy]);
  }
}

async function insertCard(db: Db, me: string, id: string, scheduleId: string, title: string, status: Status) {
  const now = Date.now();
  const first = await db.get<{ position: number }>(
    "SELECT COALESCE(MIN(position), 1) - 1 AS position FROM cards WHERE schedule_id = ? AND status = ?", scheduleId, status,
  );
  await db.run(
    `INSERT INTO cards (id, schedule_id, title, description, status, position, created_by, created_at, completed_at)
     VALUES (?, ?, ?, '', ?, ?, ?, ?, ?)`,
    id, scheduleId, title, status, first!.position, me, now, status === "done" ? now : null,
  );
  await db.run("INSERT INTO card_assignees (card_id, user_id, position) VALUES (?, ?, 0)", id, me);
  await log(db, id, me, "created", null);
}

const nextPosition = async (db: Db, table: "checklists" | "items", parent: string, id: string) =>
  (await db.get<{ n: number }>(`SELECT COALESCE(MAX(position), 0) + 1 AS n FROM ${table} WHERE ${parent} = ?`, id))!.n;

/** 응답만 끊기고 저장은 된 요청을 다시 보내도 실패하지 않게 한다. */
const exists = async (db: Db, table: "schedules" | "cards" | "checklists" | "items" | "activities", id: string) =>
  (await db.get(`SELECT 1 AS x FROM ${table} WHERE id = ?`, id)) !== undefined;

export type OpResult = {
  /** 변경을 알려야 하는 일정과 사람 */
  scheduleId: string;
  audience: string[];
  /** 참여 요청이 승인되어 메일로 알릴 사람 */
  welcomed?: User;
};

/** 모든 쓰기는 여기를 지난다. 권한 검사와 변경이 한 트랜잭션 안에서 일어난다. */
export function execute(db: Database, userId: string, op: Op): Promise<OpResult> {
  return db.tx(async (t) => {
    await lockTrees(t, await schedulesOf(t, op));
    // 삭제·이동·내보내기 이후에는 대상자를 구할 수 없으므로 전후를 합친다.
    const before: string[] = [];
    const note = async (id: string) => void before.push(...(await audienceOf(t, id)));
    const { scheduleId, welcomed } = await perform(t, userId, op, note);
    return { scheduleId, welcomed, audience: [...new Set([...before, ...(await audienceOf(t, scheduleId))])] };
  });
}

async function perform(
  db: Db, me: string, op: Op, note: (scheduleId: string) => Promise<void>,
): Promise<{ scheduleId: string; welcomed?: User }> {
  const depthOf = async (id: string) =>
    (await db.get<{ depth: number }>(`${ANCESTORS} SELECT MAX(depth) AS depth FROM up`, id))!.depth;
  const tooDeep = () => new AppError(400, `일정은 ${MAX_DEPTH}단계까지 만들 수 있어요.`);

  switch (op.type) {
    case "schedule.create": {
      if (op.parentId) {
        await requireMember(db, me, op.parentId);
        if ((await depthOf(op.parentId)) + 2 > MAX_DEPTH) throw tooDeep();
      }
      if (await exists(db, "schedules", op.id)) {
        await requireMember(db, me, op.id);
        return { scheduleId: op.id };
      }
      await db.run(
        "INSERT INTO schedules (id, parent_id, name, created_at) VALUES (?, ?, ?, ?)", op.id, op.parentId, op.name, Date.now(),
      );
      if ((await roleOf(db, me, op.id)) !== "manager") {
        await db.run("INSERT INTO members (schedule_id, user_id, role) VALUES (?, ?, 'manager')", op.id, me);
      }
      return { scheduleId: op.id };
    }
    case "schedule.rename":
      await requireManager(db, me, op.id);
      await db.run("UPDATE schedules SET name = ? WHERE id = ?", op.name, op.id);
      return { scheduleId: op.id };
    case "schedule.move": {
      await requireManager(db, me, op.id);
      // 하위 일정 관리자가 폴더째 빼내 상위 관리자의 권한을 끊을 수 없게 한다.
      const from = await db.get<{ parentId: string | null }>("SELECT parent_id AS parentId FROM schedules WHERE id = ?", op.id);
      if (from!.parentId && (await roleOf(db, me, from!.parentId)) !== "manager") {
        throw new AppError(403, "상위 일정의 관리자만 옮길 수 있어요.");
      }
      await note(op.id);
      if (op.parentId) {
        await requireMember(db, me, op.parentId);
        const below = await db.all<{ id: string; depth: number }>(`${DESCENDANTS} SELECT id, depth FROM down`, op.id);
        if (below.some((d) => d.id === op.parentId)) {
          throw new AppError(400, "자기 자신이나 하위 일정 안으로는 옮길 수 없어요.");
        }
        if ((await depthOf(op.parentId)) + 2 + Math.max(...below.map((d) => d.depth)) > MAX_DEPTH) throw tooDeep();
      }
      await db.run("UPDATE schedules SET parent_id = ? WHERE id = ?", op.parentId, op.id);
      // 상속받던 관리 권한을 잃지 않도록 옮긴 사람을 직접 관리자로 남긴다.
      if ((await roleOf(db, me, op.id)) !== "manager") {
        await db.run(
          "INSERT INTO members (schedule_id, user_id, role) VALUES (?, ?, 'manager') ON DUPLICATE KEY UPDATE role = 'manager'",
          op.id, me,
        );
      }
      await pruneAssignees(db, op.id);
      return { scheduleId: op.id };
    }
    case "schedule.delete":
      await requireManager(db, me, op.id);
      await note(op.id);
      await db.run("DELETE FROM schedules WHERE id = ?", op.id);
      return { scheduleId: op.id };

    case "member.role": {
      await requireManager(db, me, op.scheduleId);
      const direct = await db.get("SELECT 1 AS x FROM members WHERE schedule_id = ? AND user_id = ?", op.scheduleId, op.userId);
      if (!direct) throw inheritedOnly();
      await db.run("UPDATE members SET role = ? WHERE schedule_id = ? AND user_id = ?", op.role, op.scheduleId, op.userId);
      await requireSomeManager(db, op.scheduleId);
      if (op.role === "member") await withdrawInvites(db, op.userId, [op.scheduleId]);
      return { scheduleId: op.scheduleId };
    }
    case "member.remove": {
      if (op.userId === me) await requireMember(db, me, op.scheduleId);
      else await requireManager(db, me, op.scheduleId);
      await note(op.scheduleId);
      const direct = await db.get("SELECT 1 AS x FROM members WHERE schedule_id = ? AND user_id = ?", op.scheduleId, op.userId);
      if (!direct) throw inheritedOnly();
      // 하위 일정에 직접 부여된 권한까지 거둬야 실제로 내보내진다.
      const below = (await db.all<{ id: string }>(`${DESCENDANTS} SELECT id FROM down`, op.scheduleId)).map((r) => r.id);
      await db.run(`DELETE FROM members WHERE user_id = ? AND schedule_id IN (${marks(below)})`, op.userId, ...below);
      for (const id of below) await requireSomeManager(db, id);
      await pruneAssignees(db, op.scheduleId);
      await db.run(
        `DELETE n FROM notifications n JOIN cards c ON c.id = n.card_id
         WHERE n.user_id = ? AND c.schedule_id IN (${marks(below)})`,
        op.userId, ...below,
      );
      await db.run(`DELETE FROM notifications WHERE user_id = ? AND schedule_id IN (${marks(below)})`, op.userId, ...below);
      await withdrawInvites(db, op.userId, below);
      return { scheduleId: op.scheduleId };
    }
    case "link.set":
      await requireManager(db, me, op.scheduleId);
      if (op.mode === "off") await db.run("DELETE FROM invites WHERE schedule_id = ?", op.scheduleId);
      else {
        await db.run(
          `INSERT INTO invites (schedule_id, token, expires_at, mode) VALUES (?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE mode = VALUES(mode), expires_at = VALUES(expires_at)`,
          op.scheduleId, randomBytes(18).toString("base64url"), NEVER, op.mode,
        );
      }
      return { scheduleId: op.scheduleId };
    case "link.reset":
      await requireManager(db, me, op.scheduleId);
      await db.run(
        "UPDATE invites SET token = ?, expires_at = ? WHERE schedule_id = ?", randomBytes(18).toString("base64url"), NEVER, op.scheduleId,
      );
      return { scheduleId: op.scheduleId };
    case "invite.cancel":
      await requireManager(db, me, op.scheduleId);
      await db.run("DELETE FROM email_invites WHERE id = ? AND schedule_id = ?", op.id, op.scheduleId);
      return { scheduleId: op.scheduleId };
    case "request.approve": {
      await requireManager(db, me, op.scheduleId);
      const user = await db.get<User>(
        `SELECT u.id, u.email, u.name FROM join_requests r JOIN users u ON u.id = r.user_id
         WHERE r.schedule_id = ? AND r.user_id = ? AND r.denied_at IS NULL`,
        op.scheduleId, op.userId,
      );
      if (!user) {
        // 다른 관리자가 먼저 승인했으면 그대로 성공이다.
        if (await roleOf(db, op.userId, op.scheduleId)) return { scheduleId: op.scheduleId };
        throw new AppError(409, "이미 처리된 요청이에요.");
      }
      await join(db, user, op.scheduleId, "member");
      await notify(db, me, { id: null, scheduleId: op.scheduleId }, "join_approved", [user.id]);
      return { scheduleId: op.scheduleId, welcomed: user };
    }
    case "request.deny":
      await requireManager(db, me, op.scheduleId);
      await db.run(
        "UPDATE join_requests SET denied_at = ? WHERE schedule_id = ? AND user_id = ? AND denied_at IS NULL", Date.now(), op.scheduleId, op.userId,
      );
      return { scheduleId: op.scheduleId };

    case "card.create":
      await requireMember(db, me, op.scheduleId);
      if (await exists(db, "cards", op.id)) return { scheduleId: (await cardFor(db, me, op.id)).scheduleId };
      await insertCard(db, me, op.id, op.scheduleId, op.title, "todo");
      return { scheduleId: op.scheduleId };
    case "card.update": {
      const card = await cardFor(db, me, op.id);
      if (op.title !== undefined) {
        await db.run("UPDATE cards SET title = ? WHERE id = ?", op.title, card.id);
        await db.run("UPDATE items SET title = ? WHERE card_id = ?", op.title, card.id);
      }
      if (op.description !== undefined) await db.run("UPDATE cards SET description = ? WHERE id = ?", op.description, card.id);
      if (op.dueDate !== undefined) await db.run("UPDATE cards SET due_date = ? WHERE id = ?", op.dueDate, card.id);
      return { scheduleId: card.scheduleId };
    }
    case "card.assign": {
      const card = await cardFor(db, me, op.id);
      const members = new Map((await membersOf(db, card.scheduleId)).map((m) => [m.id, m.name]));
      const next = [...new Set(op.userIds)];
      if (next.some((id) => !members.has(id))) throw new AppError(400, "일정 멤버만 담당자로 지정할 수 있어요.");
      const prev = await assigneesOf(db, card.id);
      await db.run("DELETE FROM card_assignees WHERE card_id = ?", card.id);
      for (const [i, id] of next.entries()) {
        await db.run("INSERT INTO card_assignees (card_id, user_id, position) VALUES (?, ?, ?)", card.id, id, i);
      }
      await notify(db, me, card, "assigned", next.filter((id) => !prev.includes(id)));
      // 잘못 눌렀다 바로 뺀 경우, 아직 읽지 않은 알림은 거둔다.
      for (const id of prev.filter((p) => !next.includes(p))) {
        await db.run(
          "DELETE FROM notifications WHERE user_id = ? AND card_id = ? AND kind = 'assigned' AND read_at IS NULL", id, card.id,
        );
      }
      // 여러 명을 이어서 고르면 기록은 하나로 합친다.
      const names = next.map((id) => members.get(id)).join(", ");
      const last = await db.get<{ id: string; kind: string; userId: string | null; createdAt: number }>(
        "SELECT id, kind, user_id AS userId, created_at AS createdAt FROM activities WHERE card_id = ? ORDER BY seq DESC LIMIT 1", card.id,
      );
      if (last?.kind === "assigned" && last.userId === me && Date.now() - last.createdAt < 120_000) {
        await db.run("UPDATE activities SET text = ? WHERE id = ?", names, last.id);
      } else await log(db, card.id, me, "assigned", names);
      return { scheduleId: card.scheduleId };
    }
    case "card.move": {
      const card = await cardFor(db, me, op.id);
      await placeCard(db, me, card, op.status, { beforeId: op.beforeId });
      return { scheduleId: card.scheduleId };
    }
    case "card.share":
    case "card.unshare": {
      await requireMember(db, me, op.scheduleId);
      const [from, to] = op.type === "card.share" ? ["done", "shared"] : ["shared", "done"];
      // 그새 다른 사람이 옮기거나 지운 카드는 건너뛴다.
      const ids = (await db.all<{ id: string }>(
        `SELECT id FROM cards WHERE schedule_id = ? AND status = ? AND deleted_at IS NULL AND id IN (${marks(op.ids)})`,
        op.scheduleId, from, ...op.ids,
      )).map((r) => r.id);
      if (ids.length > 0) {
        const now = Date.now();
        await db.run(
          `UPDATE cards SET status = ?, completed_at = COALESCE(completed_at, ?), shared_at = ? WHERE id IN (${marks(ids)})`,
          to, now, to === "shared" ? now : null, ...ids,
        );
        await db.run(
          `INSERT INTO activities (id, card_id, user_id, kind, text, created_at) VALUES ${ids.map(() => "(?, ?, ?, 'status', ?, ?)").join(", ")}`,
          ...ids.flatMap((id) => [newId(), id, me, to, now]),
        );
      }
      return { scheduleId: op.scheduleId };
    }
    case "card.requestDelete": {
      const card = await cardFor(db, me, op.id);
      await placeCard(db, me, card, "delete_requested", "top", { reason: op.reason });
      return { scheduleId: card.scheduleId };
    }
    case "card.restore": {
      const card = await cardFor(db, me, op.id);
      if (card.status === "delete_requested") {
        await placeCard(db, me, card, restoreStatus(card.prevStatus), "top", { kind: "restored" });
      }
      return { scheduleId: card.scheduleId };
    }
    case "card.delete": {
      const card = await cardFor(db, me, op.id);
      await requireManager(db, me, card.scheduleId);
      await db.run("UPDATE cards SET deleted_at = ? WHERE id = ?", Date.now(), card.id);
      await notify(db, me, card, "deleted", [card.deleteBy, ...(await assigneesOf(db, card.id))]);
      return { scheduleId: card.scheduleId };
    }
    case "card.undelete": {
      const card = await cardFor(db, me, op.id, true);
      await requireManager(db, me, card.scheduleId);
      await db.run("UPDATE cards SET deleted_at = NULL WHERE id = ?", card.id);
      await db.run("DELETE FROM notifications WHERE card_id = ? AND kind = 'deleted'", card.id);
      // 지워진 동안 아이템 쪽에서 바뀐 내용이 있으면 아이템을 따른다.
      const item = await db.get<{ title: string; done: number }>("SELECT title, done FROM items WHERE card_id = ?", card.id);
      if (item) {
        await db.run("UPDATE cards SET title = ? WHERE id = ?", item.title, card.id);
        const after = statusAfterToggle(card, item.done === 1);
        if (after.status !== card.status) await placeCard(db, me, card, after.status, "top");
      }
      return { scheduleId: card.scheduleId };
    }

    case "comment.create": {
      const card = await cardFor(db, me, op.cardId);
      if (await exists(db, "activities", op.id)) return { scheduleId: card.scheduleId };
      const earlier = await db.all<{ id: string | null }>(
        "SELECT DISTINCT user_id AS id FROM activities WHERE card_id = ? AND kind = 'comment'", card.id,
      );
      await log(db, card.id, me, "comment", op.text, op.id);
      await notify(
        db, me, card, "comment",
        [card.createdBy, ...(await assigneesOf(db, card.id)), ...earlier.map((r) => r.id)], op.text,
      );
      return { scheduleId: card.scheduleId };
    }
    case "comment.delete": {
      const comment = await db.get<{ cardId: string; userId: string | null }>(
        "SELECT card_id AS cardId, user_id AS userId FROM activities WHERE id = ? AND kind = 'comment'", op.id,
      );
      if (!comment) throw notFound();
      const card = await cardFor(db, me, comment.cardId);
      if (comment.userId !== me) await requireManager(db, me, card.scheduleId);
      await db.run("DELETE FROM activities WHERE id = ?", op.id);
      return { scheduleId: card.scheduleId };
    }

    case "checklist.create": {
      const card = await cardFor(db, me, op.cardId);
      if (await exists(db, "checklists", op.id)) return { scheduleId: card.scheduleId };
      const position = await nextPosition(db, "checklists", "card_id", card.id);
      await db.run("INSERT INTO checklists (id, card_id, title, position) VALUES (?, ?, ?, ?)", op.id, card.id, op.title, position);
      return { scheduleId: card.scheduleId };
    }
    case "checklist.rename": {
      const list = await checklistFor(db, me, op.id);
      await db.run("UPDATE checklists SET title = ? WHERE id = ?", op.title, list.id);
      return { scheduleId: list.scheduleId };
    }
    case "checklist.delete": {
      const list = await checklistFor(db, me, op.id);
      await db.run("UPDATE checklists SET deleted_at = ? WHERE id = ?", Date.now(), list.id);
      return { scheduleId: list.scheduleId };
    }
    case "checklist.undelete": {
      const list = await checklistFor(db, me, op.id, true);
      await db.run("UPDATE checklists SET deleted_at = NULL WHERE id = ?", list.id);
      return { scheduleId: list.scheduleId };
    }

    case "item.create": {
      const list = await checklistFor(db, me, op.checklistId);
      if (await exists(db, "items", op.id)) return { scheduleId: list.scheduleId };
      const position = await nextPosition(db, "items", "checklist_id", list.id);
      await db.run("INSERT INTO items (id, checklist_id, title, position) VALUES (?, ?, ?, ?)", op.id, list.id, op.title, position);
      return { scheduleId: list.scheduleId };
    }
    case "item.rename": {
      const item = await itemFor(db, me, op.id);
      await db.run("UPDATE items SET title = ? WHERE id = ?", op.title, item.id);
      if (item.cardId) await db.run("UPDATE cards SET title = ? WHERE id = ?", op.title, item.cardId);
      return { scheduleId: item.scheduleId };
    }
    case "item.toggle": {
      const item = await itemFor(db, me, op.id);
      await db.run("UPDATE items SET done = ? WHERE id = ?", Number(op.done), item.id);
      if (item.cardId) {
        const card = await cardFor(db, me, item.cardId);
        const after = statusAfterToggle(card, op.done);
        if (after.status !== card.status) await placeCard(db, me, card, after.status, "top");
        else await db.run("UPDATE cards SET prev_status = ? WHERE id = ?", after.prevStatus, card.id);
      }
      return { scheduleId: item.scheduleId };
    }
    case "item.delete": {
      const item = await itemFor(db, me, op.id);
      await db.run("UPDATE items SET deleted_at = ? WHERE id = ?", Date.now(), item.id);
      return { scheduleId: item.scheduleId };
    }
    case "item.undelete": {
      const item = await itemFor(db, me, op.id, true);
      await db.run("UPDATE items SET deleted_at = NULL WHERE id = ?", item.id);
      return { scheduleId: item.scheduleId };
    }
    case "item.promote": {
      const item = await itemFor(db, me, op.id);
      if (item.cardId === op.cardId) return { scheduleId: item.scheduleId };
      if (item.cardId) throw new AppError(409, "이미 백로그 카드로 추가된 아이템이에요.");
      await insertCard(db, me, op.cardId, item.scheduleId, item.title, item.done ? "done" : "todo");
      await db.run("UPDATE items SET card_id = ? WHERE id = ?", op.cardId, item.id);
      return { scheduleId: item.scheduleId };
    }
  }
}
