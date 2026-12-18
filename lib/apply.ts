import type { Op } from "./ops.ts";
import type { Board, Card, Item, Status } from "./types.ts";

/**
 * 상태 전이 규칙. 서버(store.ts)와 클라이언트의 낙관적 갱신이 같은 규칙을 쓴다.
 *
 * - 체크리스트 아이템의 완료 여부 ⇄ 연결된 카드의 "작업 완료" 상태는 항상 함께 움직인다.
 * - 삭제 요청 중인 카드는 체크해도 열을 옮기지 않고, 복원될 때 돌아갈 상태만 바꾼다.
 */
export function statusAfterToggle(
  card: { status: Status; prevStatus: Status | null },
  done: boolean,
): { status: Status; prevStatus: Status | null } {
  if (card.status === "delete_requested") {
    if ((card.prevStatus === "done") === done) return card;
    return { status: card.status, prevStatus: done ? "done" : "todo" };
  }
  if ((card.status === "done") === done) return card;
  if (done) return { status: "done", prevStatus: card.status };
  return { status: card.prevStatus === "doing" ? "doing" : "todo", prevStatus: "done" };
}

/** 카드가 이 상태로 옮겨졌을 때 연결된 아이템의 완료 여부. undefined 면 그대로 둔다. */
export function itemDoneAfterMove(status: Status): boolean | undefined {
  return status === "delete_requested" ? undefined : status === "done";
}

export function restoreStatus(prev: Status | null): Status {
  return prev && prev !== "delete_requested" ? prev : "todo";
}

function mapItems(board: Board, fn: (item: Item) => Item | null): Board {
  return {
    ...board,
    cards: board.cards.map((card) => {
      let changed = false;
      const checklists = card.checklists.map((list) => {
        const items = list.items.flatMap((item) => {
          const next = fn(item);
          if (next !== item) changed = true;
          return next ? [next] : [];
        });
        return { ...list, items };
      });
      return changed ? { ...card, checklists } : card;
    }),
  };
}

const mapCard = (board: Board, id: string, fn: (card: Card) => Card): Board => ({
  ...board,
  cards: board.cards.map((c) => (c.id === id ? fn(c) : c)),
});

function place(
  board: Board, id: string, status: Status, where: { beforeId: string | null } | "top", me: string, reason: string | null = null,
): Board {
  const card = board.cards.find((c) => c.id === id);
  if (!card) return board;
  const rest = board.cards.filter((c) => c.id !== id);
  const moved: Card = {
    ...card,
    status,
    prevStatus: card.status === status ? card.prevStatus : card.status,
    ...(status !== "delete_requested"
      ? { deleteBy: null, deleteReason: null }
      : card.status !== status && { deleteBy: me, deleteReason: reason }),
  };
  let at = rest.length;
  if (where === "top") at = 0;
  else if (where.beforeId) {
    const i = rest.findIndex((c) => c.id === where.beforeId);
    if (i >= 0) at = i;
  }
  const next = { ...board, cards: [...rest.slice(0, at), moved, ...rest.slice(at)] };
  const done = itemDoneAfterMove(status);
  return done === undefined
    ? next
    : mapItems(next, (it) => (it.cardId === id && it.done !== done ? { ...it, done } : it));
}

const blankCard = (id: string, title: string, me: string): Card => ({
  id,
  title,
  description: "",
  status: "todo",
  prevStatus: null,
  dueDate: null,
  deleteBy: null,
  deleteReason: null,
  comments: 0,
  assignees: [me],
  createdBy: me,
  createdAt: Date.now(),
  checklists: [],
});

/** 서버 응답을 기다리지 않고 화면에 먼저 반영하기 위한 순수 함수. */
export function applyOp(board: Board, op: Op, me: string): Board {
  switch (op.type) {
    case "schedule.rename":
      return op.id === board.id ? { ...board, name: op.name } : board;
    case "member.role":
      return {
        ...board,
        members: board.members.map((m) => (m.id === op.userId ? { ...m, role: op.role } : m)),
      };
    case "member.remove":
      return { ...board, members: board.members.filter((m) => m.id !== op.userId) };

    case "card.create":
      return { ...board, cards: [blankCard(op.id, op.title, me), ...board.cards] };
    case "card.update": {
      const next = mapCard(board, op.id, (c) => ({
        ...c,
        title: op.title ?? c.title,
        description: op.description ?? c.description,
        dueDate: op.dueDate === undefined ? c.dueDate : op.dueDate,
      }));
      const { title } = op;
      return title === undefined
        ? next
        : mapItems(next, (it) => (it.cardId === op.id ? { ...it, title } : it));
    }
    case "card.assign":
      return mapCard(board, op.id, (c) => ({ ...c, assignees: op.userIds }));
    case "card.move":
      return place(board, op.id, op.status, { beforeId: op.beforeId }, me);
    case "card.requestDelete":
      return place(board, op.id, "delete_requested", "top", me, op.reason || null);
    case "card.restore": {
      const card = board.cards.find((c) => c.id === op.id);
      return card ? place(board, op.id, restoreStatus(card.prevStatus), "top", me) : board;
    }
    case "card.delete":
      return mapItems(
        { ...board, cards: board.cards.filter((c) => c.id !== op.id) },
        (it) => (it.cardId === op.id ? { ...it, cardId: null } : it),
      );

    case "comment.create":
      return mapCard(board, op.cardId, (c) => ({ ...c, comments: c.comments + 1 }));

    case "checklist.create":
      return mapCard(board, op.cardId, (c) => ({
        ...c,
        checklists: [...c.checklists, { id: op.id, title: op.title, items: [] }],
      }));
    case "checklist.rename":
      return {
        ...board,
        cards: board.cards.map((c) => ({
          ...c,
          checklists: c.checklists.map((l) => (l.id === op.id ? { ...l, title: op.title } : l)),
        })),
      };
    case "checklist.delete":
      return {
        ...board,
        cards: board.cards.map((c) => ({ ...c, checklists: c.checklists.filter((l) => l.id !== op.id) })),
      };

    case "item.create":
      return {
        ...board,
        cards: board.cards.map((c) => ({
          ...c,
          checklists: c.checklists.map((l) =>
            l.id === op.checklistId
              ? { ...l, items: [...l.items, { id: op.id, title: op.title, done: false, cardId: null }] }
              : l,
          ),
        })),
      };
    case "item.rename": {
      let linked = null as string | null;
      const next = mapItems(board, (it) => {
        if (it.id !== op.id) return it;
        linked = it.cardId;
        return { ...it, title: op.title };
      });
      return linked ? mapCard(next, linked, (c) => ({ ...c, title: op.title })) : next;
    }
    case "item.toggle": {
      let linked = null as string | null;
      const next = mapItems(board, (it) => {
        if (it.id !== op.id) return it;
        linked = it.cardId;
        return { ...it, done: op.done };
      });
      const card = linked && next.cards.find((c) => c.id === linked);
      if (!card) return next;
      const after = statusAfterToggle(card, op.done);
      if (after.status === card.status) {
        return mapCard(next, card.id, (c) => ({ ...c, prevStatus: after.prevStatus }));
      }
      return place(next, card.id, after.status, "top", me);
    }
    case "item.delete":
      return mapItems(board, (it) => (it.id === op.id ? null : it));
    case "item.promote": {
      let source: Item | undefined;
      const next = mapItems(board, (it) => {
        if (it.id !== op.id) return it;
        source = it;
        return { ...it, cardId: op.cardId };
      });
      if (!source) return board;
      const card = blankCard(op.cardId, source.title, me);
      if (source.done) card.status = "done";
      return { ...next, cards: [card, ...next.cards] };
    }
    default:
      return board;
  }
}
