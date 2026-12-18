import { randomBytes } from "node:crypto";
import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import { itemDoneAfterMove, restoreStatus, statusAfterToggle } from "../apply.ts";
import type { Op } from "../ops.ts";
import type {
  Board, Bootstrap, Card, InviteInfo, Member, MyCard, Role, ScheduleNode, SearchHit, Status, User,
} from "../types.ts";
import { tx } from "./db.ts";

export class AppError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
const notFound = () => new AppError(404, "찾을 수 없어요. 이미 삭제되었거나 권한이 없을 수 있어요.");
const forbidden = () => new AppError(403, "일정 관리자만 할 수 있어요.");

const INVITE_TTL = 7 * 24 * 60 * 60 * 1000;
const MAX_DEPTH = 8;

const all = <T>(db: DatabaseSync, sql: string, ...args: SQLInputValue[]) =>
  db.prepare(sql).all(...args) as T[];
const get = <T>(db: DatabaseSync, sql: string, ...args: SQLInputValue[]) =>
  db.prepare(sql).get(...args) as T | undefined;
const run = (db: DatabaseSync, sql: string, ...args: SQLInputValue[]) => db.prepare(sql).run(...args);

/* ── 권한 ─────────────────────────────────────────────────────────────
 * 일정은 폴더처럼 중첩되고, 권한은 위에서 아래로 상속된다.
 * 어떤 일정에서의 역할 = 자신과 모든 상위 일정에서 받은 역할 중 가장 높은 것. */

const ANCESTORS = `
  WITH RECURSIVE up(id, parent_id, depth) AS (
    SELECT id, parent_id, 0 FROM schedules WHERE id = ?
    UNION ALL
    SELECT s.id, s.parent_id, up.depth + 1 FROM schedules s JOIN up ON s.id = up.parent_id
  )`;
const DESCENDANTS = `
  WITH RECURSIVE down(id, depth) AS (
    SELECT id, 0 FROM schedules WHERE id = ?
    UNION ALL
    SELECT s.id, down.depth + 1 FROM schedules s JOIN down ON s.parent_id = down.id
  )`;

export function roleOf(db: DatabaseSync, userId: string, scheduleId: string): Role | null {
  const row = get<{ role: Role }>(
    db,
    `${ANCESTORS} SELECT m.role FROM members m JOIN up ON m.schedule_id = up.id
     WHERE m.user_id = ? ORDER BY m.role = 'manager' DESC LIMIT 1`,
    scheduleId, userId,
  );
  return row?.role ?? null;
}

function requireMember(db: DatabaseSync, userId: string, scheduleId: string): Role {
  const role = roleOf(db, userId, scheduleId);
  if (!role) throw notFound();
  return role;
}

function requireManager(db: DatabaseSync, userId: string, scheduleId: string) {
  if (requireMember(db, userId, scheduleId) !== "manager") throw forbidden();
}

function membersOf(db: DatabaseSync, scheduleId: string): Member[] {
  const rows = all<User & { role: Role; depth: number }>(
    db,
    `${ANCESTORS} SELECT u.id, u.username, u.name, m.role, up.depth
     FROM up JOIN members m ON m.schedule_id = up.id JOIN users u ON u.id = m.user_id
     ORDER BY up.depth, u.name`,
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

function requireSomeManager(db: DatabaseSync, scheduleId: string) {
  if (!membersOf(db, scheduleId).some((m) => m.role === "manager")) {
    throw new AppError(409, "일정에는 관리자가 한 명 이상 있어야 해요.");
  }
}

/** 권한 구조가 바뀐 뒤, 더 이상 접근할 수 없는 사람을 담당자에서 뺀다. */
function pruneAssignees(db: DatabaseSync, scheduleId: string) {
  for (const { id } of all<{ id: string }>(db, `${DESCENDANTS} SELECT id FROM down`, scheduleId)) {
    const ids = JSON.stringify(membersOf(db, id).map((m) => m.id));
    run(
      db,
      `DELETE FROM card_assignees WHERE card_id IN (SELECT id FROM cards WHERE schedule_id = ?)
       AND user_id NOT IN (SELECT value FROM json_each(?))`,
      id, ids,
    );
  }
}

/* ── 조회 ───────────────────────────────────────────────────────────── */

export function bootstrap(db: DatabaseSync, user: User): Bootstrap {
  const schedules = all<ScheduleNode>(
    db,
    `WITH RECURSIVE mine(id, role) AS (
       SELECT schedule_id, role FROM members WHERE user_id = ?1
       UNION
       SELECT s.id, mine.role FROM schedules s JOIN mine ON s.parent_id = mine.id
     )
     SELECT s.id, s.parent_id AS parentId, s.name,
       CASE WHEN MAX(mine.role = 'manager') THEN 'manager' ELSE 'member' END AS role,
       (SELECT COUNT(*) FROM cards c JOIN card_assignees a ON a.card_id = c.id
        WHERE c.schedule_id = s.id AND a.user_id = ?1 AND c.status IN ('todo', 'doing')) AS mine
     FROM mine JOIN schedules s ON s.id = mine.id
     GROUP BY s.id ORDER BY s.created_at, s.id`,
    user.id,
  );
  // 상위 일정에 권한이 없으면 최상위처럼 보여 준다.
  const visible = new Set(schedules.map((s) => s.id));
  return {
    user: { id: user.id, username: user.username, name: user.name },
    schedules: schedules.map((s) => ({
      ...s,
      parentId: s.parentId && visible.has(s.parentId) ? s.parentId : null,
    })),
  };
}

export function getBoard(db: DatabaseSync, userId: string, scheduleId: string): Board {
  const role = requireMember(db, userId, scheduleId);
  const schedule = get<{ id: string; name: string; parentId: string | null }>(
    db, "SELECT id, name, parent_id AS parentId FROM schedules WHERE id = ?", scheduleId,
  )!;
  const cards = all<Omit<Card, "assignees" | "checklists">>(
    db,
    `SELECT id, title, description, status, prev_status AS prevStatus, due_date AS dueDate,
       created_by AS createdBy, created_at AS createdAt
     FROM cards WHERE schedule_id = ? ORDER BY position, created_at DESC`,
    scheduleId,
  ).map((c): Card => ({ ...c, assignees: [], checklists: [] }));
  const byId = new Map(cards.map((c) => [c.id, c]));

  for (const a of all<{ cardId: string; userId: string }>(
    db,
    `SELECT a.card_id AS cardId, a.user_id AS userId FROM card_assignees a
     JOIN cards c ON c.id = a.card_id WHERE c.schedule_id = ? ORDER BY a.rowid`,
    scheduleId,
  )) byId.get(a.cardId)!.assignees.push(a.userId);

  const lists = new Map<string, Card["checklists"][number]>();
  for (const l of all<{ id: string; cardId: string; title: string }>(
    db,
    `SELECT l.id, l.card_id AS cardId, l.title FROM checklists l
     JOIN cards c ON c.id = l.card_id WHERE c.schedule_id = ? ORDER BY l.position`,
    scheduleId,
  )) {
    const list = { id: l.id, title: l.title, items: [] };
    lists.set(l.id, list);
    byId.get(l.cardId)!.checklists.push(list);
  }
  for (const i of all<{ id: string; listId: string; title: string; done: number; cardId: string | null }>(
    db,
    `SELECT i.id, i.checklist_id AS listId, i.title, i.done, i.card_id AS cardId FROM items i
     JOIN checklists l ON l.id = i.checklist_id JOIN cards c ON c.id = l.card_id
     WHERE c.schedule_id = ? ORDER BY i.position`,
    scheduleId,
  )) lists.get(i.listId)!.items.push({ id: i.id, title: i.title, done: i.done === 1, cardId: i.cardId });

  return { ...schedule, role, members: membersOf(db, scheduleId), cards };
}

export function myCards(db: DatabaseSync, userId: string): MyCard[] {
  return all<MyCard>(
    db,
    `SELECT c.id, c.title, c.status, c.due_date AS dueDate, s.id AS scheduleId, s.name AS scheduleName,
       (SELECT COUNT(*) FROM items i JOIN checklists l ON l.id = i.checklist_id WHERE l.card_id = c.id) AS total,
       (SELECT COUNT(*) FROM items i JOIN checklists l ON l.id = i.checklist_id WHERE l.card_id = c.id AND i.done) AS done
     FROM cards c JOIN card_assignees a ON a.card_id = c.id JOIN schedules s ON s.id = c.schedule_id
     WHERE a.user_id = ? AND c.status IN ('todo', 'doing')
     ORDER BY c.due_date IS NULL, c.due_date, c.status = 'todo', c.created_at DESC`,
    userId,
  );
}

export function search(db: DatabaseSync, userId: string, query: string): SearchHit[] {
  const like = `%${query.replace(/[\\%_]/g, "\\$&")}%`;
  return all<SearchHit>(
    db,
    `WITH RECURSIVE mine(id) AS (
       SELECT schedule_id FROM members WHERE user_id = ?
       UNION SELECT s.id FROM schedules s JOIN mine ON s.parent_id = mine.id
     )
     SELECT c.id, c.title, c.status, s.id AS scheduleId, s.name AS scheduleName
     FROM cards c JOIN mine ON mine.id = c.schedule_id JOIN schedules s ON s.id = c.schedule_id
     WHERE c.title LIKE ? ESCAPE '\\' OR c.description LIKE ? ESCAPE '\\'
     ORDER BY c.status IN ('todo', 'doing') DESC, c.created_at DESC LIMIT 20`,
    userId, like, like,
  );
}

export function getInvite(db: DatabaseSync, userId: string, scheduleId: string): InviteInfo {
  requireManager(db, userId, scheduleId);
  return get<NonNullable<InviteInfo>>(
    db, "SELECT token, expires_at AS expiresAt FROM invites WHERE schedule_id = ? AND expires_at > ?",
    scheduleId, Date.now(),
  ) ?? null;
}

export function peekInvite(db: DatabaseSync, token: string): { scheduleId: string; name: string } | null {
  return get<{ scheduleId: string; name: string }>(
    db,
    `SELECT s.id AS scheduleId, s.name FROM invites i JOIN schedules s ON s.id = i.schedule_id
     WHERE i.token = ? AND i.expires_at > ?`,
    token, Date.now(),
  ) ?? null;
}

export function acceptInvite(db: DatabaseSync, userId: string, token: string): string {
  const invite = peekInvite(db, token);
  if (!invite) throw new AppError(404, "만료되었거나 잘못된 초대 링크예요.");
  if (!roleOf(db, userId, invite.scheduleId)) {
    run(db, "INSERT INTO members (schedule_id, user_id, role) VALUES (?, ?, 'member')", invite.scheduleId, userId);
  }
  return invite.scheduleId;
}

/** 이 일정이 바뀌었을 때 알려야 하는 사람들 (하위 일정만 볼 수 있는 사람 포함). */
export function audienceOf(db: DatabaseSync, scheduleId: string): string[] {
  return all<{ id: string }>(
    db,
    `${ANCESTORS}, down(id) AS (
       SELECT id FROM schedules WHERE id = ?
       UNION ALL SELECT s.id FROM schedules s JOIN down ON s.parent_id = down.id
     )
     SELECT DISTINCT user_id AS id FROM members
     WHERE schedule_id IN (SELECT id FROM up UNION SELECT id FROM down)`,
    scheduleId, scheduleId,
  ).map((r) => r.id);
}

/* ── 변경 ───────────────────────────────────────────────────────────── */

type CardRow = { id: string; scheduleId: string; title: string; status: Status; prevStatus: Status | null };

function cardFor(db: DatabaseSync, userId: string, cardId: string): CardRow {
  const card = get<CardRow>(
    db,
    "SELECT id, schedule_id AS scheduleId, title, status, prev_status AS prevStatus FROM cards WHERE id = ?",
    cardId,
  );
  if (!card) throw notFound();
  requireMember(db, userId, card.scheduleId);
  return card;
}

function checklistFor(db: DatabaseSync, userId: string, id: string) {
  const row = get<{ id: string; cardId: string }>(db, "SELECT id, card_id AS cardId FROM checklists WHERE id = ?", id);
  if (!row) throw notFound();
  return { ...row, scheduleId: cardFor(db, userId, row.cardId).scheduleId };
}

function itemFor(db: DatabaseSync, userId: string, id: string) {
  const row = get<{ id: string; listId: string; title: string; done: number; cardId: string | null }>(
    db, "SELECT id, checklist_id AS listId, title, done, card_id AS cardId FROM items WHERE id = ?", id,
  );
  if (!row) throw notFound();
  return { ...row, scheduleId: checklistFor(db, userId, row.listId).scheduleId };
}

function placeCard(db: DatabaseSync, card: CardRow, status: Status, where: { beforeId: string | null } | "top") {
  const column = all<{ id: string }>(
    db,
    "SELECT id FROM cards WHERE schedule_id = ? AND status = ? AND id != ? ORDER BY position, created_at DESC",
    card.scheduleId, status, card.id,
  ).map((r) => r.id);
  let at = column.length;
  if (where === "top") at = 0;
  else if (where.beforeId) {
    const i = column.indexOf(where.beforeId);
    if (i >= 0) at = i;
  }
  column.splice(at, 0, card.id);
  run(
    db, "UPDATE cards SET status = ?, prev_status = ? WHERE id = ?",
    status, card.status === status ? card.prevStatus : card.status, card.id,
  );
  const setPosition = db.prepare("UPDATE cards SET position = ? WHERE id = ?");
  column.forEach((id, i) => setPosition.run(i, id));

  const done = itemDoneAfterMove(status);
  if (done !== undefined) run(db, "UPDATE items SET done = ? WHERE card_id = ?", Number(done), card.id);
}

function insertCard(db: DatabaseSync, userId: string, id: string, scheduleId: string, title: string, status: Status) {
  run(
    db,
    `INSERT INTO cards (id, schedule_id, title, status, position, created_by, created_at)
     VALUES (?1, ?2, ?3, ?4,
       (SELECT COALESCE(MIN(position), 1) - 1 FROM cards WHERE schedule_id = ?2 AND status = ?4), ?5, ?6)`,
    id, scheduleId, title, status, userId, Date.now(),
  );
  run(db, "INSERT INTO card_assignees (card_id, user_id) VALUES (?, ?)", id, userId);
}

export type OpResult = {
  /** 변경을 알려야 하는 일정과 사람 */
  scheduleId: string;
  audience: string[];
  data?: unknown;
};

/** 모든 쓰기는 여기를 지난다. 권한 검사와 변경이 한 트랜잭션 안에서 일어난다. */
export function execute(db: DatabaseSync, userId: string, op: Op): OpResult {
  return tx(db, () => {
    // 삭제·이동·내보내기 이후에는 대상자를 구할 수 없으므로 전후를 합친다.
    const before: string[] = [];
    const note = (id: string) => before.push(...audienceOf(db, id));
    const { scheduleId, data } = perform(db, userId, op, note);
    return { scheduleId, data, audience: [...new Set([...before, ...audienceOf(db, scheduleId)])] };
  });
}

function perform(
  db: DatabaseSync, me: string, op: Op, note: (scheduleId: string) => void,
): { scheduleId: string; data?: unknown } {
  switch (op.type) {
    case "schedule.create": {
      if (op.parentId) {
        requireMember(db, me, op.parentId);
        const { depth } = get<{ depth: number }>(db, `${ANCESTORS} SELECT MAX(depth) AS depth FROM up`, op.parentId)!;
        if (depth + 2 > MAX_DEPTH) throw new AppError(400, `일정은 ${MAX_DEPTH}단계까지 만들 수 있어요.`);
      }
      run(
        db, "INSERT INTO schedules (id, parent_id, name, created_at) VALUES (?, ?, ?, ?)",
        op.id, op.parentId, op.name, Date.now(),
      );
      if (roleOf(db, me, op.id) !== "manager") {
        run(db, "INSERT INTO members (schedule_id, user_id, role) VALUES (?, ?, 'manager')", op.id, me);
      }
      return { scheduleId: op.id };
    }
    case "schedule.rename":
      requireManager(db, me, op.id);
      run(db, "UPDATE schedules SET name = ? WHERE id = ?", op.name, op.id);
      return { scheduleId: op.id };
    case "schedule.move": {
      requireManager(db, me, op.id);
      // 하위 일정 관리자가 폴더째 빼내 상위 관리자의 권한을 끊을 수 없게 한다.
      const from = get<{ parentId: string | null }>(db, "SELECT parent_id AS parentId FROM schedules WHERE id = ?", op.id)!;
      if (from.parentId && roleOf(db, me, from.parentId) !== "manager") {
        throw new AppError(403, "상위 일정의 관리자만 옮길 수 있어요.");
      }
      note(op.id);
      if (op.parentId) {
        requireMember(db, me, op.parentId);
        const below = all<{ id: string; depth: number }>(db, `${DESCENDANTS} SELECT id, depth FROM down`, op.id);
        if (below.some((d) => d.id === op.parentId)) {
          throw new AppError(400, "자기 자신이나 하위 일정 안으로는 옮길 수 없어요.");
        }
        const { depth } = get<{ depth: number }>(db, `${ANCESTORS} SELECT MAX(depth) AS depth FROM up`, op.parentId)!;
        if (depth + 2 + Math.max(...below.map((d) => d.depth)) > MAX_DEPTH) {
          throw new AppError(400, `일정은 ${MAX_DEPTH}단계까지 만들 수 있어요.`);
        }
      }
      run(db, "UPDATE schedules SET parent_id = ? WHERE id = ?", op.parentId, op.id);
      // 상속받던 관리 권한을 잃지 않도록 옮긴 사람을 직접 관리자로 남긴다.
      if (roleOf(db, me, op.id) !== "manager") {
        run(
          db,
          `INSERT INTO members (schedule_id, user_id, role) VALUES (?, ?, 'manager')
           ON CONFLICT DO UPDATE SET role = 'manager'`,
          op.id, me,
        );
      }
      pruneAssignees(db, op.id);
      return { scheduleId: op.id };
    }
    case "schedule.delete":
      requireManager(db, me, op.id);
      note(op.id);
      run(db, "DELETE FROM schedules WHERE id = ?", op.id);
      return { scheduleId: op.id };

    case "member.role": {
      requireManager(db, me, op.scheduleId);
      const { changes } = run(
        db, "UPDATE members SET role = ? WHERE schedule_id = ? AND user_id = ?", op.role, op.scheduleId, op.userId,
      );
      if (!changes) throw new AppError(400, "상위 일정에서 물려받은 권한은 상위 일정에서 바꿀 수 있어요.");
      requireSomeManager(db, op.scheduleId);
      return { scheduleId: op.scheduleId };
    }
    case "member.remove": {
      if (op.userId === me) requireMember(db, me, op.scheduleId);
      else requireManager(db, me, op.scheduleId);
      note(op.scheduleId);
      const direct = get(
        db, "SELECT 1 FROM members WHERE schedule_id = ? AND user_id = ?", op.scheduleId, op.userId,
      );
      if (!direct) throw new AppError(400, "상위 일정에서 물려받은 권한은 상위 일정에서 바꿀 수 있어요.");
      // 하위 일정에 직접 부여된 권한까지 거둬야 실제로 내보내진다.
      const below = all<{ id: string }>(db, `${DESCENDANTS} SELECT id FROM down`, op.scheduleId);
      for (const { id } of below) {
        run(db, "DELETE FROM members WHERE schedule_id = ? AND user_id = ?", id, op.userId);
      }
      for (const { id } of below) requireSomeManager(db, id);
      pruneAssignees(db, op.scheduleId);
      return { scheduleId: op.scheduleId };
    }
    case "invite.create": {
      requireManager(db, me, op.scheduleId);
      const invite = { token: randomBytes(18).toString("base64url"), expiresAt: Date.now() + INVITE_TTL };
      run(
        db,
        `INSERT INTO invites (schedule_id, token, expires_at) VALUES (?, ?, ?)
         ON CONFLICT (schedule_id) DO UPDATE SET token = excluded.token, expires_at = excluded.expires_at`,
        op.scheduleId, invite.token, invite.expiresAt,
      );
      return { scheduleId: op.scheduleId, data: invite };
    }
    case "invite.revoke":
      requireManager(db, me, op.scheduleId);
      run(db, "DELETE FROM invites WHERE schedule_id = ?", op.scheduleId);
      return { scheduleId: op.scheduleId };

    case "card.create":
      requireMember(db, me, op.scheduleId);
      insertCard(db, me, op.id, op.scheduleId, op.title, "todo");
      return { scheduleId: op.scheduleId };
    case "card.update": {
      const card = cardFor(db, me, op.id);
      if (op.title !== undefined) {
        run(db, "UPDATE cards SET title = ? WHERE id = ?", op.title, card.id);
        run(db, "UPDATE items SET title = ? WHERE card_id = ?", op.title, card.id);
      }
      if (op.description !== undefined) run(db, "UPDATE cards SET description = ? WHERE id = ?", op.description, card.id);
      if (op.dueDate !== undefined) run(db, "UPDATE cards SET due_date = ? WHERE id = ?", op.dueDate, card.id);
      return { scheduleId: card.scheduleId };
    }
    case "card.assign": {
      const card = cardFor(db, me, op.id);
      const allowed = new Set(membersOf(db, card.scheduleId).map((m) => m.id));
      if (op.userIds.some((id) => !allowed.has(id))) throw new AppError(400, "일정 멤버만 담당자로 지정할 수 있어요.");
      run(db, "DELETE FROM card_assignees WHERE card_id = ?", card.id);
      for (const id of new Set(op.userIds)) {
        run(db, "INSERT INTO card_assignees (card_id, user_id) VALUES (?, ?)", card.id, id);
      }
      return { scheduleId: card.scheduleId };
    }
    case "card.move": {
      const card = cardFor(db, me, op.id);
      placeCard(db, card, op.status, { beforeId: op.beforeId });
      return { scheduleId: card.scheduleId };
    }
    case "card.restore": {
      const card = cardFor(db, me, op.id);
      if (card.status === "delete_requested") placeCard(db, card, restoreStatus(card.prevStatus), "top");
      return { scheduleId: card.scheduleId };
    }
    case "card.delete": {
      const card = cardFor(db, me, op.id);
      requireManager(db, me, card.scheduleId);
      run(db, "DELETE FROM cards WHERE id = ?", card.id);
      return { scheduleId: card.scheduleId };
    }

    case "checklist.create": {
      const card = cardFor(db, me, op.cardId);
      run(
        db,
        `INSERT INTO checklists (id, card_id, title, position)
         VALUES (?1, ?2, ?3, (SELECT COALESCE(MAX(position), 0) + 1 FROM checklists WHERE card_id = ?2))`,
        op.id, card.id, op.title,
      );
      return { scheduleId: card.scheduleId };
    }
    case "checklist.rename": {
      const list = checklistFor(db, me, op.id);
      run(db, "UPDATE checklists SET title = ? WHERE id = ?", op.title, list.id);
      return { scheduleId: list.scheduleId };
    }
    case "checklist.delete": {
      const list = checklistFor(db, me, op.id);
      run(db, "DELETE FROM checklists WHERE id = ?", list.id);
      return { scheduleId: list.scheduleId };
    }

    case "item.create": {
      const list = checklistFor(db, me, op.checklistId);
      run(
        db,
        `INSERT INTO items (id, checklist_id, title, position)
         VALUES (?1, ?2, ?3, (SELECT COALESCE(MAX(position), 0) + 1 FROM items WHERE checklist_id = ?2))`,
        op.id, list.id, op.title,
      );
      return { scheduleId: list.scheduleId };
    }
    case "item.rename": {
      const item = itemFor(db, me, op.id);
      run(db, "UPDATE items SET title = ? WHERE id = ?", op.title, item.id);
      if (item.cardId) run(db, "UPDATE cards SET title = ? WHERE id = ?", op.title, item.cardId);
      return { scheduleId: item.scheduleId };
    }
    case "item.toggle": {
      const item = itemFor(db, me, op.id);
      run(db, "UPDATE items SET done = ? WHERE id = ?", Number(op.done), item.id);
      if (item.cardId) {
        const card = cardFor(db, me, item.cardId);
        const after = statusAfterToggle(card, op.done);
        if (after.status !== card.status) placeCard(db, card, after.status, "top");
        else run(db, "UPDATE cards SET prev_status = ? WHERE id = ?", after.prevStatus, card.id);
      }
      return { scheduleId: item.scheduleId };
    }
    case "item.delete": {
      const item = itemFor(db, me, op.id);
      run(db, "DELETE FROM items WHERE id = ?", item.id);
      return { scheduleId: item.scheduleId };
    }
    case "item.promote": {
      const item = itemFor(db, me, op.id);
      if (item.cardId) throw new AppError(409, "이미 백로그 카드로 추가된 아이템이에요.");
      insertCard(db, me, op.cardId, item.scheduleId, item.title, item.done ? "done" : "todo");
      run(db, "UPDATE items SET card_id = ? WHERE id = ?", op.cardId, item.id);
      return { scheduleId: item.scheduleId };
    }
  }
}
