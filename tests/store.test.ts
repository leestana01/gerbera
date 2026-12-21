import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { applyOp } from "../lib/apply.ts";
import { opSchema, type Op } from "../lib/ops.ts";
import {
  changePassword, claimKakao, confirmPassword, createSession, kakaoSignIn, linkKakao, unlinkKakao, destroySession, finishEmailChange, finishReset, finishSignup, peekReset,
  renewCode, signIn, startEmailChange, startReset, startSignup, userFromToken,
} from "../lib/server/auth.ts";
import { openDb, sweep, type Database } from "../lib/server/db.ts";
import {
  answerInvitation, bootstrap, deleteAccount, execute, getBoard, getNotices, getShare, getTimeline, getTrash, inviteByEmail, markInviteMail,
  myCards, peekInvite, readNotices, redeemInvite, requestAccess, roleOf, search,
} from "../lib/server/store.ts";
import type { Board, User } from "../lib/types.ts";

const uid = () => randomBytes(10).toString("hex");
let db: Database;
let boss: User, staff: User, outsider: User;
let root: string;

const make = async (name: string) => {
  const user = { id: uid(), email: `${name}@example.com`, name };
  await db.run("INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?, ?, ?, 'x.x', 0)", user.id, user.email, name);
  return user;
};
const linkOf = async (manager: User, scheduleId: string, mode: "open" | "approve" = "open") => {
  await execute(db, manager.id, { type: "link.set", scheduleId, mode });
  return (await getShare(db, manager.id, scheduleId)).link!.token;
};
const joinByLink = async (manager: User, user: User, scheduleId: string) =>
  redeemInvite(db, user, await linkOf(manager, scheduleId));
const invite = async (email: string, role: "manager" | "member" = "member", by = boss, scheduleId = root) =>
  (await inviteByEmail(db, by, scheduleId, [email], role, () => true)).results[0];
/** 서버에 반영하고, 같은 op 를 낙관적으로 적용한 결과가 서버 상태와 일치하는지도 매번 확인한다. */
async function act(user: User, op: Op, board?: string) {
  opSchema.parse(op);
  const before = board ? await getBoard(db, user.id, board) : null;
  const result = await execute(db, user.id, op);
  if (before) assert.deepEqual(normalize(applyOp(before, op, user.id)), normalize(await getBoard(db, user.id, board!)));
  return result;
}
/** 열 사이의 상대 순서는 의미가 없으므로 열별로 묶어 비교한다. */
const normalize = (b: Board) => ({
  ...b,
  cards: Map.groupBy(b.cards.map((c) => ({ ...c, createdAt: 0, completedAt: c.completedAt !== null, sharedAt: c.sharedAt !== null, assignees: [...c.assignees].sort() })), (c) => c.status),
});
const card = async (id: string) => (await getBoard(db, boss.id, root)).cards.find((c) => c.id === id)!;
const column = async (status: string) =>
  (await getBoard(db, boss.id, root)).cards.filter((c) => c.status === status).map((c) => c.title);

before(async () => {
  const { MYSQL_HOST = "127.0.0.1", MYSQL_PORT = "3306", MYSQL_USER = "root", MYSQL_PASSWORD, MYSQL_DATABASE = "gerbera_test" } = process.env;
  // 매번 모든 행을 지우므로 테스트 전용 스키마에서만 실행한다.
  if (!MYSQL_DATABASE.endsWith("_test")) throw new Error("MYSQL_DATABASE 는 _test 로 끝나야 합니다.");
  db = await openDb({ host: MYSQL_HOST, port: Number(MYSQL_PORT), user: MYSQL_USER, password: MYSQL_PASSWORD, database: MYSQL_DATABASE, ssl: { rejectUnauthorized: false } });
});
after(() => db.close());

beforeEach(async () => {
  for (const table of ["schedules", "verifications", "users"]) await db.run(`DELETE FROM ${table}`);
  boss = await make("boss");
  staff = await make("staff");
  outsider = await make("outsider");
  root = uid();
  await execute(db, boss.id, { type: "schedule.create", id: root, parentId: null, name: "출시" });
  await joinByLink(boss, staff, root);
});

async function cardWithItem() {
  const [c, l, i] = [uid(), uid(), uid()];
  await act(staff, { type: "card.create", id: c, scheduleId: root, title: "부모" }, root);
  await act(staff, { type: "checklist.create", id: l, cardId: c, title: "준비" }, root);
  await act(staff, { type: "item.create", id: i, checklistId: l, title: "아이템" }, root);
  return { c, l, i, item: async () => (await card(c)).checklists[0].items[0] };
}

test("카드를 만들면 만든 사람이 담당자가 되고 맨 위에 놓인다", async () => {
  const [a, b] = [uid(), uid()];
  await act(staff, { type: "card.create", id: a, scheduleId: root, title: "A" }, root);
  await act(staff, { type: "card.create", id: b, scheduleId: root, title: "B" }, root);
  assert.deepEqual(await column("todo"), ["B", "A"]);
  assert.deepEqual((await card(a)).assignees, [staff.id]);
});

test("담당자는 여러 명 지정할 수 있고, 멤버가 아니면 거부된다", async () => {
  const id = uid();
  await act(staff, { type: "card.create", id, scheduleId: root, title: "A" }, root);
  await act(staff, { type: "card.assign", id, userIds: [staff.id, boss.id] }, root);
  assert.equal((await card(id)).assignees.length, 2);
  await assert.rejects(act(staff, { type: "card.assign", id, userIds: [outsider.id] }), /멤버만/);
  assert.equal((await card(id)).assignees.length, 2);
});

test("카드 삭제는 관리자만 할 수 있고, 멤버는 요청만 할 수 있다", async () => {
  const id = uid();
  await act(staff, { type: "card.create", id, scheduleId: root, title: "A" }, root);
  await act(staff, { type: "card.move", id, status: "doing", beforeId: null }, root);
  await act(staff, { type: "card.move", id, status: "delete_requested", beforeId: null }, root);
  await assert.rejects(act(staff, { type: "card.delete", id }), { status: 403 });
  await act(boss, { type: "card.restore", id }, root);
  assert.equal((await card(id)).status, "doing");
  await act(boss, { type: "card.delete", id }, root);
  assert.equal((await card(id)), undefined);
});

test("외부인은 존재 여부조차 알 수 없다", async () => {
  const { c, l, i } = await cardWithItem();
  const ops: Op[] = [
    { type: "card.create", id: uid(), scheduleId: root, title: "x" },
    { type: "card.update", id: c, title: "x" },
    { type: "card.move", id: c, status: "done", beforeId: null },
    { type: "card.delete", id: c },
    { type: "checklist.rename", id: l, title: "x" },
    { type: "item.toggle", id: i, done: true },
    { type: "item.promote", id: i, cardId: uid() },
    { type: "schedule.create", id: uid(), parentId: root, name: "x" },
    { type: "schedule.rename", id: root, name: "x" },
    { type: "schedule.delete", id: root },
    { type: "link.set", scheduleId: root, mode: "open" },
    { type: "member.remove", scheduleId: root, userId: staff.id },
  ];
  for (const op of ops) await assert.rejects(execute(db, outsider.id, op), { status: 404 }, op.type);
  await assert.rejects(getBoard(db, outsider.id, root), { status: 404 });
  assert.deepEqual((await bootstrap(db, outsider)).schedules, []);
});

test("멤버는 일정 설정을 바꿀 수 없다", async () => {
  const ops: Op[] = [
    { type: "schedule.rename", id: root, name: "x" },
    { type: "schedule.delete", id: root },
    { type: "schedule.move", id: root, parentId: null },
    { type: "member.role", scheduleId: root, userId: staff.id, role: "manager" },
    { type: "member.remove", scheduleId: root, userId: boss.id },
    { type: "link.set", scheduleId: root, mode: "open" },
  ];
  for (const op of ops) await assert.rejects(execute(db, staff.id, op), { status: 403 }, op.type);
});

test("아이템을 카드로 추가하면 제목과 완료 여부가 양방향으로 연동된다", async () => {
  const { i, item } = await cardWithItem();
  const linked = uid();
  await act(staff, { type: "item.promote", id: i, cardId: linked }, root);
  assert.equal((await item()).cardId, linked);
  assert.equal((await card(linked)).title, "아이템");
  assert.deepEqual((await card(linked)).assignees, [staff.id]);
  await assert.rejects(act(staff, { type: "item.promote", id: i, cardId: uid() }), { status: 409 });

  await act(staff, { type: "card.move", id: linked, status: "doing", beforeId: null }, root);
  await act(staff, { type: "item.toggle", id: i, done: true }, root);
  assert.equal((await card(linked)).status, "done");
  await act(staff, { type: "item.toggle", id: i, done: false }, root);
  assert.equal((await card(linked)).status, "doing");
  await act(staff, { type: "card.move", id: linked, status: "done", beforeId: null }, root);
  assert.equal((await item()).done, true);
  await act(staff, { type: "card.move", id: linked, status: "todo", beforeId: null }, root);
  assert.equal((await item()).done, false);

  await act(staff, { type: "card.update", id: linked, title: "새 이름" }, root);
  assert.equal((await item()).title, "새 이름");
  await act(staff, { type: "item.rename", id: i, title: "또 새 이름" }, root);
  assert.equal((await card(linked)).title, "또 새 이름");
});

test("삭제 요청 중인 카드는 체크해도 열을 옮기지 않고, 복원할 때 반영된다", async () => {
  const { i, item } = await cardWithItem();
  const linked = uid();
  await act(staff, { type: "item.promote", id: i, cardId: linked }, root);
  await act(staff, { type: "card.move", id: linked, status: "delete_requested", beforeId: null }, root);
  await act(staff, { type: "item.toggle", id: i, done: true }, root);
  assert.equal((await card(linked)).status, "delete_requested");
  await act(staff, { type: "card.restore", id: linked }, root);
  assert.equal((await card(linked)).status, "done");
  assert.equal((await item()).done, true);
});

test("연결된 카드나 아이템을 지워도 나머지 한쪽은 남는다", async () => {
  const { i, item, c } = await cardWithItem();
  const [first, second] = [uid(), uid()];
  await act(staff, { type: "item.promote", id: i, cardId: first }, root);
  await act(boss, { type: "card.delete", id: first }, root);
  assert.equal((await item()).cardId, null);
  await act(staff, { type: "item.toggle", id: i, done: true }, root);
  await act(staff, { type: "item.promote", id: i, cardId: second }, root);
  assert.equal((await card(second)).status, "done");
  await act(staff, { type: "item.delete", id: i }, root);
  assert.ok((await card(second)));
  assert.equal((await card(c)).checklists[0].items.length, 0);
});

test("카드 순서를 원하는 위치로 옮길 수 있다", async () => {
  const ids = [uid(), uid(), uid()];
  for (const [i, title] of ["A", "B", "C"].entries()) {
    await act(staff, { type: "card.create", id: ids[i], scheduleId: root, title }, root);
  }
  await act(staff, { type: "card.move", id: ids[0], status: "todo", beforeId: ids[2] }, root);
  assert.deepEqual(await column("todo"), ["A", "C", "B"]);
  await act(staff, { type: "card.move", id: ids[2], status: "todo", beforeId: null }, root);
  assert.deepEqual(await column("todo"), ["A", "B", "C"]);
});

test("권한은 하위 일정으로 상속되고 상위로는 새지 않는다", async () => {
  const child = uid();
  await execute(db, staff.id, { type: "schedule.create", id: child, parentId: root, name: "하위" });
  assert.equal(await roleOf(db, staff.id, child), "manager");
  assert.equal(await roleOf(db, staff.id, root), "member");
  assert.equal(await roleOf(db, boss.id, child), "manager");
  await joinByLink(staff, outsider, child);
  assert.equal(await roleOf(db, outsider.id, root), null);
  assert.deepEqual((await bootstrap(db, outsider)).schedules.map((s) => [s.id, s.parentId]), [[child, null]]);
});

test("일정에는 항상 관리자가 남는다", async () => {
  await assert.rejects(act(boss, { type: "member.role", scheduleId: root, userId: boss.id, role: "member" }), { status: 409 });
  await assert.rejects(act(boss, { type: "member.remove", scheduleId: root, userId: boss.id }), { status: 409 });
  assert.equal(await roleOf(db, boss.id, root), "manager");
  await act(boss, { type: "member.role", scheduleId: root, userId: staff.id, role: "manager" });
  await act(boss, { type: "member.remove", scheduleId: root, userId: boss.id });
  assert.equal(await roleOf(db, boss.id, root), null);
});

test("내보낸 멤버는 하위 일정과 담당자에서도 빠진다", async () => {
  const [child, id] = [uid(), uid()];
  await execute(db, staff.id, { type: "schedule.create", id: child, parentId: root, name: "하위" });
  await execute(db, staff.id, { type: "card.create", id, scheduleId: child, title: "A" });
  assert.equal((await myCards(db, staff.id)).length, 1);
  const { audience } = await execute(db, boss.id, { type: "member.remove", scheduleId: root, userId: staff.id });
  assert.ok(audience.includes(staff.id));
  assert.equal(await roleOf(db, staff.id, child), null);
  assert.equal((await myCards(db, staff.id)).length, 0);
  assert.deepEqual((await getBoard(db, boss.id, child)).cards[0].assignees, []);
});

test("일정은 자기 하위로 옮길 수 없고, 밖으로 옮기면 상속이 끊긴다", async () => {
  const child = uid();
  await execute(db, boss.id, { type: "schedule.create", id: child, parentId: root, name: "하위" });
  await assert.rejects(act(boss, { type: "schedule.move", id: root, parentId: child }), { status: 400 });
  await act(boss, { type: "member.role", scheduleId: root, userId: staff.id, role: "member" });
  const own = uid();
  await execute(db, staff.id, { type: "schedule.create", id: own, parentId: root, name: "staff 것" });
  await assert.rejects(act(staff, { type: "schedule.move", id: own, parentId: null }), { status: 403 });
  await act(boss, { type: "schedule.move", id: child, parentId: null });
  assert.equal(await roleOf(db, boss.id, child), "manager");
  assert.equal(await roleOf(db, staff.id, child), null);
});

test("검색은 접근할 수 있는 일정 안에서만, 와일드카드는 글자 그대로 찾는다", async () => {
  await execute(db, staff.id, { type: "card.create", id: uid(), scheduleId: root, title: "100% 완료" });
  await execute(db, staff.id, { type: "card.create", id: uid(), scheduleId: root, title: "다른 카드" });
  assert.deepEqual((await search(db, boss.id, "%")).map((h) => h.title), ["100% 완료"]);
  assert.deepEqual(await search(db, outsider.id, "카드"), []);
});

test("동시에 들어온 요청에도 카드 순서와 관리자 규칙이 깨지지 않는다", async () => {
  await Promise.all(
    Array.from({ length: 12 }, (_, i) =>
      execute(db, i % 2 ? boss.id : staff.id, { type: "card.create", id: uid(), scheduleId: root, title: `동시 ${i}` })),
  );
  const ids = (await getBoard(db, boss.id, root)).cards.map((c) => c.id);
  assert.equal(ids.length, 12);
  await Promise.all(ids.map((id) => execute(db, staff.id, { type: "card.move", id, status: "doing", beforeId: null })));
  const positions = await db.all<{ position: number }>("SELECT position FROM cards WHERE status = 'doing' ORDER BY position");
  assert.deepEqual(positions.map((p) => p.position), Array.from({ length: 12 }, (_, i) => i + 1));

  // 관리자 두 명이 동시에 나가려 하면 한 명만 성공한다.
  await act(boss, { type: "member.role", scheduleId: root, userId: staff.id, role: "manager" });
  const left = await Promise.allSettled(
    [boss, staff].map((u) => execute(db, u.id, { type: "member.remove", scheduleId: root, userId: u.id })),
  );
  assert.deepEqual(left.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
});

test("응답을 못 받아 다시 보낸 요청은 두 번 반영되지 않는다", async () => {
  const { c, l, i } = await cardWithItem();
  const [comment, linked] = [uid(), uid()];
  const ops: Op[] = [
    { type: "schedule.create", id: root, parentId: null, name: "출시" },
    { type: "card.create", id: c, scheduleId: root, title: "부모" },
    { type: "checklist.create", id: l, cardId: c, title: "준비" },
    { type: "item.create", id: i, checklistId: l, title: "아이템" },
    { type: "comment.create", id: comment, cardId: c, text: "안녕" },
    { type: "comment.create", id: comment, cardId: c, text: "안녕" },
    { type: "item.promote", id: i, cardId: linked },
    { type: "item.promote", id: i, cardId: linked },
  ];
  for (const op of ops) await act(staff, op);
  const board = await getBoard(db, boss.id, root);
  assert.equal(board.cards.length, 2);
  assert.equal((await card(c)).comments, 1);
  assert.equal((await card(c)).checklists[0].items.length, 1);
});

test("삭제한 카드·체크리스트·아이템은 되돌릴 수 있고, 연결도 되살아난다", async () => {
  const { c, l, i, item } = await cardWithItem();
  const linked = uid();
  await act(staff, { type: "item.promote", id: i, cardId: linked }, root);
  await act(boss, { type: "card.delete", id: linked }, root);
  assert.deepEqual((await getTrash(db, boss.id, root)).map((t) => t.id), [linked]);
  await assert.rejects(getTrash(db, staff.id, root), { status: 403 });
  await act(staff, { type: "item.rename", id: i, title: "바뀐 이름" }, root);
  await act(staff, { type: "item.toggle", id: i, done: true }, root);
  await assert.rejects(act(staff, { type: "card.undelete", id: linked }), { status: 403 });
  await act(boss, { type: "card.undelete", id: linked });
  assert.equal((await item()).cardId, linked);
  assert.equal((await card(linked)).title, "바뀐 이름");
  assert.equal((await card(linked)).status, "done");

  await act(staff, { type: "item.delete", id: i }, root);
  await act(staff, { type: "item.undelete", id: i });
  await act(staff, { type: "checklist.delete", id: l }, root);
  await assert.rejects(act(staff, { type: "item.toggle", id: i, done: false }), { status: 404 });
  await act(staff, { type: "checklist.undelete", id: l });
  assert.equal((await card(c)).checklists[0].items.length, 1);
});

test("30일이 지난 삭제 항목과 만료된 인증 정보만 정리한다", async () => {
  const [old, recent] = [uid(), uid()];
  for (const id of [old, recent]) {
    await act(boss, { type: "card.create", id, scheduleId: root, title: id });
    await act(boss, { type: "card.delete", id });
  }
  await db.run("UPDATE cards SET deleted_at = ? WHERE id = ?", Date.now() - 31 * 86_400_000, old);
  const token = await createSession(db, boss.id);
  await sweep(db);
  assert.deepEqual((await getTrash(db, boss.id, root)).map((t) => t.id), [recent]);
  assert.ok(await userFromToken(db, token));
});

test("삭제를 요청하면 이유와 함께 관리자에게 알리고, 결과는 요청한 사람에게 알린다", async () => {
  const id = uid();
  await act(staff, { type: "card.create", id, scheduleId: root, title: "A" }, root);
  await act(staff, { type: "card.requestDelete", id, reason: "중복" }, root);
  assert.equal((await card(id)).deleteBy, staff.id);
  assert.equal((await bootstrap(db, boss)).unread, 1);
  const [notice] = await getNotices(db, boss.id);
  assert.deepEqual([notice.kind, notice.text, notice.actorName], ["delete_requested", "중복", "staff"]);
  await act(boss, { type: "card.restore", id }, root);
  assert.equal((await card(id)).deleteReason, null);
  assert.equal((await getNotices(db, staff.id))[0].kind, "restored");
  await act(boss, { type: "card.delete", id }, root);
  assert.equal((await getNotices(db, staff.id))[0].gone, true);
  await act(boss, { type: "card.undelete", id });
  assert.ok(!(await getNotices(db, staff.id)).some((n) => n.kind === "deleted"));
});

test("댓글과 담당자 지정은 관련된 사람에게만, 본인은 빼고 알린다", async () => {
  const id = uid();
  await act(staff, { type: "card.create", id, scheduleId: root, title: "A" }, root);
  await act(boss, { type: "comment.create", id: uid(), cardId: id, text: "확인했어요" }, root);
  await act(staff, { type: "comment.create", id: uid(), cardId: id, text: "고마워요" }, root);
  assert.deepEqual((await getNotices(db, staff.id)).map((n) => n.text), ["확인했어요"]);
  assert.deepEqual((await getNotices(db, boss.id)).map((n) => n.text), ["고마워요"]);

  await act(staff, { type: "card.assign", id, userIds: [staff.id, boss.id] }, root);
  assert.equal((await getNotices(db, boss.id)).length, 2);
  await act(staff, { type: "card.assign", id, userIds: [staff.id] }, root);
  assert.equal((await getNotices(db, boss.id)).length, 1, "바로 취소한 지정은 알림도 거둔다");

  await readNotices(db, boss.id, (await getNotices(db, boss.id))[0].id);
  assert.equal((await bootstrap(db, boss)).unread, 0);
  assert.deepEqual((await getTimeline(db, boss.id, id)).map((a) => a.kind), ["created", "comment", "comment", "assigned"]);
  await assert.rejects(getTimeline(db, outsider.id, id), { status: 404 });
});

test("댓글은 쓴 사람과 관리자만 지울 수 있다", async () => {
  const [id, mine, theirs] = [uid(), uid(), uid()];
  await act(staff, { type: "card.create", id, scheduleId: root, title: "A" });
  await act(boss, { type: "comment.create", id: theirs, cardId: id, text: "관리자" });
  await act(staff, { type: "comment.create", id: mine, cardId: id, text: "멤버" });
  await assert.rejects(act(staff, { type: "comment.delete", id: theirs }), { status: 403 });
  await assert.rejects(act(outsider, { type: "comment.delete", id: mine }), { status: 404 });
  await act(boss, { type: "comment.delete", id: mine });
  assert.equal((await card(id)).comments, 1);
});

const PASSWORD = "correct horse";
async function join(email: string) {
  const { ticket, code } = await startSignup(db, { email, name: "새사람", password: PASSWORD });
  return finishSignup(db, ticket, code);
}

test("이메일을 확인해야 가입되고, 번호는 다섯 번까지만 시도할 수 있다", async () => {
  const { ticket, code } = await startSignup(db, { email: "new@example.com", name: "새사람", password: PASSWORD });
  await assert.rejects(signIn(db, "new@example.com", PASSWORD), { status: 401 });
  const wrong = code === "000000" ? "111111" : "000000";
  const tries = await Promise.allSettled(Array.from({ length: 8 }, () => finishSignup(db, ticket, wrong)));
  assert.equal(tries.filter((t) => t.status === "rejected" && t.reason.status === 400).length, 5);
  await assert.rejects(finishSignup(db, ticket, code), { status: 410 });

  const renewed = await renewCode(db, ticket);
  const user = await finishSignup(db, ticket, renewed.code);
  assert.equal((await signIn(db, "new@example.com", PASSWORD)).id, user.id);
  await assert.rejects(finishSignup(db, ticket, renewed.code), { status: 410 });
});

test("가입된 이메일로는 다시 가입할 수 없고, 약한 비밀번호는 거부된다", async () => {
  await join("new@example.com");
  const again = await startSignup(db, { email: "new@example.com", name: "다른 사람", password: PASSWORD });
  assert.equal(again.taken, true);
  await assert.rejects(finishSignup(db, again.ticket, again.code), { status: 409 });
  for (const password of ["password123", "aaaaaaaaaa", "weak@example.com"]) {
    await assert.rejects(startSignup(db, { email: "weak@example.com", name: "x", password }), { status: 400 });
  }
});

test("비밀번호 재설정 링크는 한 번만 쓸 수 있고, 모든 기기에서 로그아웃시킨다", async () => {
  const user = await join("new@example.com");
  assert.equal(await startReset(db, "ghost@example.com"), null);
  const session = await createSession(db, user.id);
  const [first, second] = [(await startReset(db, user.email))!, (await startReset(db, user.email))!];
  assert.equal((await peekReset(db, first))?.email, user.email);
  const used = await Promise.allSettled([finishReset(db, first, "brand new one"), finishReset(db, first, "brand new two")]);
  assert.deepEqual(used.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
  assert.equal(await peekReset(db, second), undefined);
  assert.equal(await userFromToken(db, session), null);
  await assert.rejects(signIn(db, user.email, PASSWORD), { status: 401 });

  const expired = (await startReset(db, user.email))!;
  await db.run("UPDATE password_resets SET expires_at = 1");
  await assert.rejects(finishReset(db, expired, "brand new three"), { status: 410 });
});

test("비밀번호와 이메일을 바꿀 수 있다", async () => {
  const user = await join("new@example.com");
  await assert.rejects(confirmPassword(db, user, "wrong"), { status: 400 });
  const [here, there] = [await createSession(db, user.id), await createSession(db, user.id, false)];
  await changePassword(db, user, "another one", here);
  assert.ok(await userFromToken(db, here));
  assert.equal(await userFromToken(db, there), null);

  await assert.rejects(startEmailChange(db, user, boss.email), { status: 409 });
  const { ticket, code } = await startEmailChange(db, user, "moved@example.com");
  await assert.rejects(finishEmailChange(db, boss, ticket, code), { status: 403 });
  const retry = await startEmailChange(db, user, "moved@example.com");
  await finishEmailChange(db, user, retry.ticket, retry.code);
  assert.equal((await signIn(db, "moved@example.com", "another one")).id, user.id);
  await destroySession(db, here);
  assert.equal(await userFromToken(db, here), null);
});

test("탈퇴하면 혼자 쓰던 일정은 사라지고, 함께 쓰던 기록은 남는다", async () => {
  const [solo, id] = [uid(), uid()];
  await act(staff, { type: "schedule.create", id: solo, parentId: null, name: "개인" });
  await act(staff, { type: "card.create", id, scheduleId: root, title: "A" });
  await act(staff, { type: "comment.create", id: uid(), cardId: id, text: "남겨요" });
  await assert.rejects(deleteAccount(db, boss.id), { status: 409 });
  assert.deepEqual(await deleteAccount(db, staff.id), [boss.id]);
  assert.equal(await db.get("SELECT 1 AS x FROM schedules WHERE id = ?", solo), undefined);
  assert.deepEqual((await card(id)).assignees, []);
  assert.equal((await getTimeline(db, boss.id, id)).at(-1)?.userName, null);
});

/* ── 공유와 초대 ────────────────────────────────────────────────────── */

const rejects = (status: number) => (error: unknown) => (error as { status?: number }).status === status;

test("초대와 공유 설정은 관리자만 할 수 있다", async () => {
  await assert.rejects(invite("new@example.com", "member", staff), rejects(403));
  await assert.rejects(getShare(db, staff.id, root), rejects(403));
  await assert.rejects(invite("new@example.com", "member", outsider), rejects(404));
  for (const op of [
    { type: "link.set", scheduleId: root, mode: "open" }, { type: "link.reset", scheduleId: root },
    { type: "request.approve", scheduleId: root, userId: outsider.id }, { type: "request.deny", scheduleId: root, userId: outsider.id },
    { type: "invite.cancel", scheduleId: root, id: uid() },
  ] as Op[]) await assert.rejects(execute(db, staff.id, op), rejects(403), op.type);
});

test("가입하지 않은 사람: 초대 → 가입 → 앱 안에서 수락", async () => {
  const sent = await invite("new@example.com");
  assert.equal(sent.status, "invited");
  assert.equal((await peekInvite(db, sent.token!))!.kind, "email");
  const user = await make("new");
  const [waiting] = (await bootstrap(db, user)).invitations;
  assert.deepEqual([waiting.scheduleName, waiting.inviterName, waiting.role], ["출시", "boss", "member"]);
  await answerInvitation(db, user, waiting.id, true);
  assert.equal(await roleOf(db, user.id, root), "member");
  assert.equal((await bootstrap(db, user)).invitations.length, 0);
  assert.equal((await getShare(db, boss.id, root)).invites.length, 0);
  assert.equal((await getNotices(db, boss.id))[0].kind, "joined");
  await assert.rejects(redeemInvite(db, user, sent.token!), rejects(410));
});

test("함께 일한 적 없는 가입자는 바로 추가되지 않고, 가입 여부도 드러나지 않는다", async () => {
  const known = await invite(outsider.email);
  const unknown = await invite("ghost@example.com");
  assert.equal(known.status, unknown.status);
  assert.equal(await roleOf(db, outsider.id, root), null);
  const shape = (await getShare(db, boss.id, root)).invites.map((i) => Object.keys(i).sort().join());
  assert.equal(shape[0], shape[1]);
  assert.ok(!(await getShare(db, boss.id, root)).people.some((p) => p.id === outsider.id));
});

test("다른 일정에서 함께하는 사람은 바로 추가되고 알림을 받는다", async () => {
  const other = uid();
  await execute(db, boss.id, { type: "schedule.create", id: other, parentId: null, name: "다른 일정" });
  assert.deepEqual((await getShare(db, boss.id, other)).people.map((p) => p.id), [staff.id]);
  assert.equal((await invite(staff.email, "manager", boss, other)).status, "added");
  assert.equal(await roleOf(db, staff.id, other), "manager");
  const [notice] = await getNotices(db, staff.id);
  assert.deepEqual([notice.kind, notice.cardId, notice.scheduleId, notice.gone], ["added", null, other, false]);
});

test("이미 멤버이면 초대하지 않고, 더 높은 권한이면 올린다", async () => {
  assert.equal((await invite(staff.email)).status, "already");
  assert.equal((await invite(boss.email)).status, "already");
  assert.equal((await invite(staff.email, "manager")).status, "added");
  assert.equal(await roleOf(db, staff.id, root), "manager");
  assert.equal((await invite(staff.email)).status, "already");
  assert.equal(await roleOf(db, staff.id, root), "manager");
});

test("다시 초대하면 한 건만 남고 예전 메일의 링크는 쓸 수 없다", async () => {
  const first = await invite(outsider.email);
  await markInviteMail(db, first.inviteId!, "failed");
  assert.equal((await getShare(db, boss.id, root)).invites[0].mail, "failed");
  const second = await invite(outsider.email, "manager");
  assert.equal((await getShare(db, boss.id, root)).invites.length, 1);
  await assert.rejects(redeemInvite(db, outsider, first.token!), rejects(410));
  assert.equal((await redeemInvite(db, outsider, second.token!)).joined, true);
  assert.equal(await roleOf(db, outsider.id, root), "manager");
});

test("취소·만료·거절된 초대로는 들어올 수 없다", async () => {
  const canceled = await invite(outsider.email);
  await execute(db, boss.id, { type: "invite.cancel", scheduleId: root, id: canceled.inviteId! });
  await assert.rejects(redeemInvite(db, outsider, canceled.token!), rejects(410));

  const expired = await invite(outsider.email);
  await db.run("UPDATE email_invites SET expires_at = 1 WHERE id = ?", expired.inviteId!);
  await assert.rejects(redeemInvite(db, outsider, expired.token!), rejects(410));
  await assert.rejects(answerInvitation(db, outsider, expired.inviteId!, true), rejects(410));
  assert.equal((await bootstrap(db, outsider)).invitations.length, 0);
  assert.equal((await getShare(db, boss.id, root)).invites[0].expired, true);

  const declined = await invite(outsider.email);
  await answerInvitation(db, outsider, declined.inviteId!, false);
  assert.equal((await getNotices(db, boss.id))[0].kind, "declined");
  await assert.rejects(redeemInvite(db, outsider, declined.token!), rejects(410));
  assert.equal(await roleOf(db, outsider.id, root), null);
});

test("남에게 온 초대 메일로는 바로 들어올 수 없고 승인을 거친다", async () => {
  const sent = await invite("ceo@example.com", "manager");
  const result = await redeemInvite(db, outsider, sent.token!);
  assert.deepEqual([result.joined, result.managers.map((m) => m.id)], [false, [boss.id]]);
  assert.equal(await roleOf(db, outsider.id, root), null);
  await assert.rejects(answerInvitation(db, outsider, sent.inviteId!, true), rejects(410));
  // 원래 받은 사람의 초대는 그대로 남아 있다.
  assert.equal((await getShare(db, boss.id, root)).invites.length, 1);
  await execute(db, boss.id, { type: "request.approve", scheduleId: root, userId: outsider.id });
  assert.equal(await roleOf(db, outsider.id, root), "member"); // 초대의 관리자 권한을 물려받지 않는다.
});

test("승인이 필요한 링크: 요청 → 거절 → 재요청은 조용히 → 승인", async () => {
  const token = await linkOf(boss, root, "approve");
  assert.equal((await redeemInvite(db, outsider, token)).managers.length, 1);
  assert.equal((await redeemInvite(db, outsider, token)).managers.length, 0); // 두 번 눌러도 메일은 한 번
  assert.equal((await getBoard(db, boss.id, root)).requests, 1);
  assert.equal((await getBoard(db, staff.id, root)).requests, 0);
  assert.equal((await getNotices(db, staff.id)).length, 0);
  await execute(db, boss.id, { type: "request.deny", scheduleId: root, userId: outsider.id });
  assert.equal((await redeemInvite(db, outsider, token)).managers.length, 0);
  assert.equal((await getBoard(db, boss.id, root)).requests, 0);
  await assert.rejects(execute(db, boss.id, { type: "request.approve", scheduleId: root, userId: outsider.id }), rejects(409));
  await db.run("UPDATE join_requests SET denied_at = 1");
  await sweep(db);
  assert.equal((await redeemInvite(db, outsider, token)).managers.length, 1);
  const { welcomed } = await execute(db, boss.id, { type: "request.approve", scheduleId: root, userId: outsider.id });
  assert.equal(welcomed?.id, outsider.id);
  assert.equal((await getNotices(db, outsider.id))[0].kind, "join_approved");
  // 다른 관리자가 뒤늦게 눌러도 오류가 아니다.
  await execute(db, boss.id, { type: "request.approve", scheduleId: root, userId: outsider.id });
});

test("링크를 끄거나 바꾸면 예전 링크는 바로 막힌다", async () => {
  const first = await linkOf(boss, root);
  await execute(db, boss.id, { type: "link.reset", scheduleId: root });
  await assert.rejects(redeemInvite(db, outsider, first), rejects(410));
  const second = await linkOf(boss, root, "approve");
  assert.equal((await redeemInvite(db, outsider, second)).joined, false); // 같은 링크라도 설정이 바뀌면 즉시 따른다.
  assert.equal(await linkOf(boss, root, "open"), second);
  await execute(db, boss.id, { type: "link.set", scheduleId: root, mode: "off" });
  await assert.rejects(redeemInvite(db, outsider, second), rejects(410));
});

test("주소만 아는 사람의 요청은 일정이 있는지 알려 주지 않는다", async () => {
  const real = await requestAccess(db, outsider, root);
  const fake = await requestAccess(db, outsider, uid());
  assert.equal(real.joined, fake.joined);
  assert.equal(real.managers.length, 1);
  assert.equal((await requestAccess(db, staff, root)).joined, true);
});

test("내보내거나 권한을 내린 관리자가 보낸 초대는 함께 사라진다", async () => {
  await execute(db, boss.id, { type: "member.role", scheduleId: root, userId: staff.id, role: "manager" });
  const sent = await invite(outsider.email, "manager", staff);
  await execute(db, boss.id, { type: "member.role", scheduleId: root, userId: staff.id, role: "member" });
  await assert.rejects(redeemInvite(db, outsider, sent.token!), rejects(410));
  await execute(db, boss.id, { type: "member.role", scheduleId: root, userId: staff.id, role: "manager" });
  const again = await invite(outsider.email, "manager", staff);
  await execute(db, boss.id, { type: "member.remove", scheduleId: root, userId: staff.id });
  await assert.rejects(redeemInvite(db, outsider, again.token!), rejects(410));
});

test("상위 일정에서 함께하면 하위 초대는 필요 없고, 하위만 초대하면 상위는 보이지 않는다", async () => {
  const child = uid();
  await execute(db, boss.id, { type: "schedule.create", id: child, parentId: root, name: "하위" });
  assert.equal((await invite(staff.email, "member", boss, child)).status, "already");
  const sent = await invite(outsider.email, "member", boss, child);
  await redeemInvite(db, outsider, sent.token!);
  assert.deepEqual((await bootstrap(db, outsider)).schedules.map((s) => [s.id, s.parentId]), [[child, null]]);
  assert.equal(await roleOf(db, outsider.id, root), null);
});

test("일정을 지우면 초대·요청·알림도 사라지고, 동시에 수락해도 한 번만 들어온다", async () => {
  const sent = await invite(outsider.email);
  const both = await Promise.allSettled([redeemInvite(db, outsider, sent.token!), redeemInvite(db, outsider, sent.token!)]);
  assert.ok(both.some((r) => r.status === "fulfilled"));
  assert.equal((await getBoard(db, boss.id, root)).members.filter((m) => m.id === outsider.id).length, 1);
  const late = await invite("late@example.com");
  await execute(db, boss.id, { type: "schedule.delete", id: root });
  await assert.rejects(redeemInvite(db, staff, late.token!), rejects(410));
  assert.equal((await getNotices(db, boss.id)).length, 0);
});

test("한도를 넘은 주소는 건너뛰고 나머지는 초대한다", async () => {
  const { results } = await inviteByEmail(db, boss, root, ["a@example.com", "b@example.com", "a@example.com"], "member", (e) => e !== "a@example.com");
  assert.deepEqual(results.map((r) => r.status), ["limited", "invited"]);
});

/* ── 공유 완료 ──────────────────────────────────────────────────────── */

const add = async (title: string, status: "todo" | "doing" | "done" = "done") => {
  const id = uid();
  await act(staff, { type: "card.create", id, scheduleId: root, title }, root);
  if (status !== "todo") await act(staff, { type: "card.move", id, status, beforeId: null }, root);
  return id;
};

test("끝난 카드만 한 번에 공유 완료로 넘기고, 되돌리면 원래 순서로 돌아온다", async () => {
  const [a, b, c] = [await add("a"), await add("b"), await add("c")];
  const doing = await add("d", "doing");
  await db.run("UPDATE cards SET completed_at = 1000 WHERE id = ?", a);
  await act(staff, { type: "card.share", scheduleId: root, ids: [a, b, c, doing, uid()] }, root);
  assert.deepEqual((await column("shared")).sort(), ["a", "b", "c"]);
  assert.deepEqual(await column("doing"), ["d"]);
  assert.equal((await card(a)).completedAt, 1000);
  const { sharedAt } = await card(a);
  assert.ok(sharedAt);
  // 다시 보낸 요청은 날짜도 기록도 바꾸지 않는다.
  const count = (await getTimeline(db, staff.id, a)).length;
  await act(staff, { type: "card.share", scheduleId: root, ids: [a] }, root);
  assert.equal((await card(a)).sharedAt, sharedAt);
  assert.equal((await getTimeline(db, staff.id, a)).length, count);

  await act(staff, { type: "card.unshare", scheduleId: root, ids: [a, b, c] }, root);
  assert.deepEqual(await column("done"), ["a", "b", "c"]);
  assert.deepEqual([(await card(a)).completedAt, (await card(a)).sharedAt], [1000, null]);
});

test("다른 일정의 카드나 외부인의 요청은 공유 완료로 넘길 수 없다", async () => {
  const a = await add("a");
  await assert.rejects(execute(db, outsider.id, { type: "card.share", scheduleId: root, ids: [a] }), rejects(404));
  const own = uid();
  await execute(db, outsider.id, { type: "schedule.create", id: own, parentId: null, name: "남의 일정" });
  await execute(db, outsider.id, { type: "card.share", scheduleId: own, ids: [a] });
  assert.equal((await card(a)).status, "done");
});

test("완료일과 공유일: 삭제 요청을 되돌려도 남고, 다시 작업하면 지워진다", async () => {
  const a = await add("a", "todo");
  assert.equal((await card(a)).completedAt, null);
  await act(staff, { type: "card.move", id: a, status: "shared", beforeId: null }, root);
  await db.run("UPDATE cards SET completed_at = 1000, shared_at = 2000 WHERE id = ?", a);
  await act(staff, { type: "card.requestDelete", id: a, reason: "" }, root);
  await act(boss, { type: "card.restore", id: a }, root);
  const back = await card(a);
  assert.deepEqual([back.status, back.completedAt, back.sharedAt], ["shared", 1000, 2000]);
  await act(staff, { type: "card.move", id: a, status: "doing", beforeId: null }, root);
  assert.deepEqual([(await card(a)).completedAt, (await card(a)).sharedAt], [null, null]);
});

test("공유 완료된 카드와 연결된 아이템도 완료 상태로 연동된다", async () => {
  const { i, item } = await cardWithItem();
  const linked = uid();
  await act(staff, { type: "item.promote", id: i, cardId: linked }, root);
  await act(staff, { type: "card.move", id: linked, status: "shared", beforeId: null }, root);
  assert.equal((await item()).done, true);
  await act(staff, { type: "item.toggle", id: i, done: true }, root);
  assert.equal((await card(linked)).status, "shared");
  await act(staff, { type: "item.toggle", id: i, done: false }, root);
  assert.equal((await card(linked)).status, "todo");
});

/* ── 카카오 ─────────────────────────────────────────────────────────── */

const kakaoUser = (id: string, email: string | null = `${id}@kakao.test`, name: string | null = "카톡") => ({ id, email, name });

test("카카오: 처음이면 비밀번호 없는 계정을 만들고, 다음부터는 회원번호로 들어온다", async () => {
  const first = await kakaoSignIn(db, kakaoUser("k1", "new@example.com", "새사람"));
  assert.equal(first.kind, "signed-in");
  const again = await kakaoSignIn(db, kakaoUser("k1", "changed@example.com"));
  assert.deepEqual(again, first);
  const user = (first as { user: User }).user;
  assert.deepEqual((await bootstrap(db, user)).account, { password: false, kakao: true, kakaoReady: false });
  // 비밀번호가 없으니 이메일 로그인은 안 되고, 본인 확인은 이메일로 한다.
  await assert.rejects(signIn(db, "new@example.com", ""), /맞지 않아요/);
  await assert.rejects(confirmPassword(db, user, "other@example.com"), /달라요/);
  await confirmPassword(db, user, " NEW@example.com ");
  await assert.rejects(unlinkKakao(db, user.id), /비밀번호를 먼저/);
  await changePassword(db, user, "gerbera flower", "keep");
  assert.equal((await signIn(db, "new@example.com", "gerbera flower")).id, user.id);
  await unlinkKakao(db, user.id);
  assert.deepEqual((await bootstrap(db, user)).account, { password: true, kakao: false, kakaoReady: false });
});

test("카카오: 이미 있는 이메일이면 계정을 만들지 않고, 그 계정으로 로그인해야 연결된다", async () => {
  const result = await kakaoSignIn(db, kakaoUser("k2", staff.email));
  assert.equal(result.kind, "existing");
  const { token } = result as { token: string };
  assert.equal((await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM users WHERE email = ?", staff.email))!.n, 1);
  // 다른 사람이 로그인하면 붙지 않고, 표는 한 번 쓰면 사라진다.
  assert.equal(await claimKakao(db, token, outsider), null);
  assert.equal(await claimKakao(db, token, staff), null);
  const retry = (await kakaoSignIn(db, kakaoUser("k2", staff.email))) as { token: string };
  assert.equal(await claimKakao(db, retry.token, staff), "linked");
  assert.deepEqual(await kakaoSignIn(db, kakaoUser("k2", "anything@example.com")), { kind: "signed-in", user: staff });
});

test("카카오: 확인된 이메일이 없으면 가입하지 않는다", async () => {
  assert.deepEqual(await kakaoSignIn(db, kakaoUser("k3", null)), { kind: "no-email" });
  assert.equal((await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM users WHERE kakao_id = 'k3'"))!.n, 0);
});

test("카카오: 한 카카오 계정은 한 계정에만, 한 계정에는 한 카카오 계정만", async () => {
  assert.equal(await linkKakao(db, boss.id, "k4"), "linked");
  assert.equal(await linkKakao(db, boss.id, "k4"), "linked");
  assert.equal(await linkKakao(db, staff.id, "k4"), "taken");
  assert.equal(await linkKakao(db, boss.id, "k5"), "other");
});
