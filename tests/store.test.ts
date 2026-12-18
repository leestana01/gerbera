import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { beforeEach, test } from "node:test";
import type { DatabaseSync } from "node:sqlite";
import { applyOp } from "../lib/apply.ts";
import { opSchema, type Op } from "../lib/ops.ts";
import { createSession, destroySession, signIn, signUp, updateProfile, userFromToken } from "../lib/server/auth.ts";
import { openDb } from "../lib/server/db.ts";
import { acceptInvite, bootstrap, execute, getBoard, myCards, roleOf, search } from "../lib/server/store.ts";
import type { Board, User } from "../lib/types.ts";

const uid = () => randomBytes(10).toString("hex");
let db: DatabaseSync;
let boss: User, staff: User, outsider: User;
let root: string;

const make = (username: string) => {
  const user = { id: uid(), username, name: username };
  db.prepare("INSERT INTO users VALUES (?, ?, ?, 'x.x', 0)").run(user.id, username, username);
  return user;
};
/** 서버에 반영하고, 같은 op 를 낙관적으로 적용한 결과가 서버 상태와 일치하는지도 매번 확인한다. */
function act(user: User, op: Op, board?: string) {
  opSchema.parse(op);
  const before = board ? getBoard(db, user.id, board) : null;
  const result = execute(db, user.id, op);
  if (before) assert.deepEqual(normalize(applyOp(before, op, user.id)), normalize(getBoard(db, user.id, board!)));
  return result;
}
/** 열 사이의 상대 순서는 의미가 없으므로 열별로 묶어 비교한다. */
const normalize = (b: Board) => ({
  ...b,
  cards: Map.groupBy(b.cards.map((c) => ({ ...c, createdAt: 0, assignees: [...c.assignees].sort() })), (c) => c.status),
});
const card = (id: string) => getBoard(db, boss.id, root).cards.find((c) => c.id === id)!;
const column = (status: string) => getBoard(db, boss.id, root).cards.filter((c) => c.status === status).map((c) => c.title);

beforeEach(() => {
  db = openDb(":memory:");
  [boss, staff, outsider] = [make("boss"), make("staff"), make("outsider")];
  root = uid();
  execute(db, boss.id, { type: "schedule.create", id: root, parentId: null, name: "출시" });
  const { data } = execute(db, boss.id, { type: "invite.create", scheduleId: root });
  acceptInvite(db, staff.id, (data as { token: string }).token);
});

function cardWithItem() {
  const [c, l, i] = [uid(), uid(), uid()];
  act(staff, { type: "card.create", id: c, scheduleId: root, title: "부모" }, root);
  act(staff, { type: "checklist.create", id: l, cardId: c, title: "준비" }, root);
  act(staff, { type: "item.create", id: i, checklistId: l, title: "아이템" }, root);
  return { c, l, i, item: () => card(c).checklists[0].items[0] };
}

test("카드를 만들면 만든 사람이 담당자가 되고 맨 위에 놓인다", () => {
  const [a, b] = [uid(), uid()];
  act(staff, { type: "card.create", id: a, scheduleId: root, title: "A" }, root);
  act(staff, { type: "card.create", id: b, scheduleId: root, title: "B" }, root);
  assert.deepEqual(column("todo"), ["B", "A"]);
  assert.deepEqual(card(a).assignees, [staff.id]);
});

test("담당자는 여러 명 지정할 수 있고, 멤버가 아니면 거부된다", () => {
  const id = uid();
  act(staff, { type: "card.create", id, scheduleId: root, title: "A" }, root);
  act(staff, { type: "card.assign", id, userIds: [staff.id, boss.id] }, root);
  assert.equal(card(id).assignees.length, 2);
  assert.throws(() => act(staff, { type: "card.assign", id, userIds: [outsider.id] }), /멤버만/);
  assert.equal(card(id).assignees.length, 2);
});

test("카드 삭제는 관리자만 할 수 있고, 멤버는 요청만 할 수 있다", () => {
  const id = uid();
  act(staff, { type: "card.create", id, scheduleId: root, title: "A" }, root);
  act(staff, { type: "card.move", id, status: "doing", beforeId: null }, root);
  act(staff, { type: "card.move", id, status: "delete_requested", beforeId: null }, root);
  assert.throws(() => act(staff, { type: "card.delete", id }), { status: 403 });
  act(boss, { type: "card.restore", id }, root);
  assert.equal(card(id).status, "doing");
  act(boss, { type: "card.delete", id }, root);
  assert.equal(card(id), undefined);
});

test("외부인은 존재 여부조차 알 수 없다", () => {
  const { c, l, i } = cardWithItem();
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
    { type: "invite.create", scheduleId: root },
    { type: "member.remove", scheduleId: root, userId: staff.id },
  ];
  for (const op of ops) assert.throws(() => execute(db, outsider.id, op), { status: 404 }, op.type);
  assert.throws(() => getBoard(db, outsider.id, root), { status: 404 });
  assert.deepEqual(bootstrap(db, outsider).schedules, []);
});

test("멤버는 일정 설정을 바꿀 수 없다", () => {
  const ops: Op[] = [
    { type: "schedule.rename", id: root, name: "x" },
    { type: "schedule.delete", id: root },
    { type: "schedule.move", id: root, parentId: null },
    { type: "member.role", scheduleId: root, userId: staff.id, role: "manager" },
    { type: "member.remove", scheduleId: root, userId: boss.id },
    { type: "invite.create", scheduleId: root },
  ];
  for (const op of ops) assert.throws(() => execute(db, staff.id, op), { status: 403 }, op.type);
});

test("아이템을 카드로 추가하면 제목과 완료 여부가 양방향으로 연동된다", () => {
  const { i, item } = cardWithItem();
  const linked = uid();
  act(staff, { type: "item.promote", id: i, cardId: linked }, root);
  assert.equal(item().cardId, linked);
  assert.equal(card(linked).title, "아이템");
  assert.deepEqual(card(linked).assignees, [staff.id]);
  assert.throws(() => act(staff, { type: "item.promote", id: i, cardId: uid() }), { status: 409 });

  act(staff, { type: "card.move", id: linked, status: "doing", beforeId: null }, root);
  act(staff, { type: "item.toggle", id: i, done: true }, root);
  assert.equal(card(linked).status, "done");
  act(staff, { type: "item.toggle", id: i, done: false }, root);
  assert.equal(card(linked).status, "doing");
  act(staff, { type: "card.move", id: linked, status: "done", beforeId: null }, root);
  assert.equal(item().done, true);
  act(staff, { type: "card.move", id: linked, status: "todo", beforeId: null }, root);
  assert.equal(item().done, false);

  act(staff, { type: "card.update", id: linked, title: "새 이름" }, root);
  assert.equal(item().title, "새 이름");
  act(staff, { type: "item.rename", id: i, title: "또 새 이름" }, root);
  assert.equal(card(linked).title, "또 새 이름");
});

test("삭제 요청 중인 카드는 체크해도 열을 옮기지 않고, 복원할 때 반영된다", () => {
  const { i, item } = cardWithItem();
  const linked = uid();
  act(staff, { type: "item.promote", id: i, cardId: linked }, root);
  act(staff, { type: "card.move", id: linked, status: "delete_requested", beforeId: null }, root);
  act(staff, { type: "item.toggle", id: i, done: true }, root);
  assert.equal(card(linked).status, "delete_requested");
  act(staff, { type: "card.restore", id: linked }, root);
  assert.equal(card(linked).status, "done");
  assert.equal(item().done, true);
});

test("연결된 카드나 아이템을 지워도 나머지 한쪽은 남는다", () => {
  const { i, item, c } = cardWithItem();
  const [first, second] = [uid(), uid()];
  act(staff, { type: "item.promote", id: i, cardId: first }, root);
  act(boss, { type: "card.delete", id: first }, root);
  assert.equal(item().cardId, null);
  act(staff, { type: "item.toggle", id: i, done: true }, root);
  act(staff, { type: "item.promote", id: i, cardId: second }, root);
  assert.equal(card(second).status, "done");
  act(staff, { type: "item.delete", id: i }, root);
  assert.ok(card(second));
  assert.equal(card(c).checklists[0].items.length, 0);
});

test("카드 순서를 원하는 위치로 옮길 수 있다", () => {
  const ids = ["A", "B", "C"].map((title) => {
    const id = uid();
    act(staff, { type: "card.create", id, scheduleId: root, title }, root);
    return id;
  });
  act(staff, { type: "card.move", id: ids[0], status: "todo", beforeId: ids[2] }, root);
  assert.deepEqual(column("todo"), ["A", "C", "B"]);
  act(staff, { type: "card.move", id: ids[2], status: "todo", beforeId: null }, root);
  assert.deepEqual(column("todo"), ["A", "B", "C"]);
});

test("권한은 하위 일정으로 상속되고 상위로는 새지 않는다", () => {
  const child = uid();
  execute(db, staff.id, { type: "schedule.create", id: child, parentId: root, name: "하위" });
  assert.equal(roleOf(db, staff.id, child), "manager");
  assert.equal(roleOf(db, staff.id, root), "member");
  assert.equal(roleOf(db, boss.id, child), "manager");
  const { data } = execute(db, staff.id, { type: "invite.create", scheduleId: child });
  acceptInvite(db, outsider.id, (data as { token: string }).token);
  assert.equal(roleOf(db, outsider.id, root), null);
  assert.deepEqual(bootstrap(db, outsider).schedules.map((s) => [s.id, s.parentId]), [[child, null]]);
});

test("일정에는 항상 관리자가 남는다", () => {
  assert.throws(() => act(boss, { type: "member.role", scheduleId: root, userId: boss.id, role: "member" }), { status: 409 });
  assert.throws(() => act(boss, { type: "member.remove", scheduleId: root, userId: boss.id }), { status: 409 });
  assert.equal(roleOf(db, boss.id, root), "manager");
  act(boss, { type: "member.role", scheduleId: root, userId: staff.id, role: "manager" });
  act(boss, { type: "member.remove", scheduleId: root, userId: boss.id });
  assert.equal(roleOf(db, boss.id, root), null);
});

test("내보낸 멤버는 하위 일정과 담당자에서도 빠진다", () => {
  const [child, id] = [uid(), uid()];
  execute(db, staff.id, { type: "schedule.create", id: child, parentId: root, name: "하위" });
  execute(db, staff.id, { type: "card.create", id, scheduleId: child, title: "A" });
  assert.equal(myCards(db, staff.id).length, 1);
  const { audience } = execute(db, boss.id, { type: "member.remove", scheduleId: root, userId: staff.id });
  assert.ok(audience.includes(staff.id));
  assert.equal(roleOf(db, staff.id, child), null);
  assert.equal(myCards(db, staff.id).length, 0);
  assert.deepEqual(getBoard(db, boss.id, child).cards[0].assignees, []);
});

test("일정은 자기 하위로 옮길 수 없고, 밖으로 옮기면 상속이 끊긴다", () => {
  const child = uid();
  execute(db, boss.id, { type: "schedule.create", id: child, parentId: root, name: "하위" });
  assert.throws(() => act(boss, { type: "schedule.move", id: root, parentId: child }), { status: 400 });
  act(boss, { type: "member.role", scheduleId: root, userId: staff.id, role: "member" });
  const own = uid();
  execute(db, staff.id, { type: "schedule.create", id: own, parentId: root, name: "staff 것" });
  assert.throws(() => act(staff, { type: "schedule.move", id: own, parentId: null }), { status: 403 });
  act(boss, { type: "schedule.move", id: child, parentId: null });
  assert.equal(roleOf(db, boss.id, child), "manager");
  assert.equal(roleOf(db, staff.id, child), null);
});

test("가입·로그인·비밀번호 변경·로그아웃", async () => {
  const user = await signUp(db, { username: "new", name: "새사람", password: "correct horse" });
  await assert.rejects(signUp(db, { username: "NEW", name: "x", password: "correct horse" }), { status: 409 });
  await assert.rejects(signIn(db, "new", "wrong"), { status: 401 });
  await assert.rejects(signIn(db, "ghost", "wrong"), { status: 401 });
  assert.equal((await signIn(db, "new", "correct horse")).id, user.id);
  const [here, there] = [createSession(db, user.id), createSession(db, user.id)];
  await assert.rejects(updateProfile(db, user, { name: "n", currentPassword: "no", newPassword: "another one" }, here), { status: 400 });
  await updateProfile(db, user, { name: "이름", currentPassword: "correct horse", newPassword: "another one" }, here);
  assert.equal(userFromToken(db, here)?.name, "이름");
  assert.equal(userFromToken(db, there), null);
  destroySession(db, here);
  assert.equal(userFromToken(db, here), null);
});

test("검색은 접근할 수 있는 일정 안에서만, 와일드카드는 글자 그대로 찾는다", () => {
  execute(db, staff.id, { type: "card.create", id: uid(), scheduleId: root, title: "100% 완료" });
  execute(db, staff.id, { type: "card.create", id: uid(), scheduleId: root, title: "다른 카드" });
  assert.deepEqual(search(db, boss.id, "%").map((h) => h.title), ["100% 완료"]);
  assert.deepEqual(search(db, outsider.id, "카드"), []);
});
