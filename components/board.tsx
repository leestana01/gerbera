"use client";

import {
  closestCorners, DndContext, DragOverlay, KeyboardSensor, MouseSensor, pointerWithin, TouchSensor, useDroppable,
  useSensor, useSensors, type CollisionDetection, type DragEndEvent, type DragOverEvent,
} from "@dnd-kit/core";
import {
  arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { uid } from "@/lib/client/data";
import { finishedAt } from "@/lib/apply";
import { dayLabel, groupByDue, toDay, today, useToday } from "@/lib/client/date";
import { STATUS_LABEL, STATUSES, type Board as BoardData, type Card, type Status } from "@/lib/types";
import { RequestDelete, useDeleteCard, useShareCards } from "./card-actions";
import { Calendar, Comment, Parent, Plus, StatusGlyph } from "./icons";
import { useAct } from "./session";
import { AddInput, Avatars, cx, StatusMenu } from "./ui";

/** 공유 완료는 계속 쌓이므로 열로 펼치지 않고 따로 모아 보는 화면을 둔다. */
type Lane = Exclude<Status, "shared">;
const LANES = STATUSES.filter((s): s is Lane => s !== "shared");
type Columns = Record<Lane, string[]>;
type Source = { cardId: string; title: string };

const isStatus = (id: unknown): id is Status => STATUSES.includes(id as Status);
const columnOf = (columns: Columns, id: string) => LANES.find((s) => s === id) ?? LANES.find((s) => columns[s].includes(id));

/** 포인터가 있으면 포인터 아래를, 키보드라면 가장 가까운 곳을 고른다. 열보다 카드가 우선한다. */
const collision: CollisionDetection = (args) => {
  const within = pointerWithin(args);
  // 작업 완료 열 안에 겹쳐 있으므로 먼저 본다.
  const share = within.find((h) => h.id === "shared");
  if (share) return [share];
  const hits = within.length > 0 ? within : closestCorners(args);
  const cards = hits.filter((h) => !isStatus(h.id));
  return cards.length > 0 ? cards : hits;
};

export function Board({ board, only, selectedId, onOpen, onOpenShared }: {
  board: BoardData;
  only: string | null;
  selectedId: string | null;
  onOpen: (id: string) => void;
  onOpenShared: () => void;
}) {
  const act = useAct(board.id);
  const [drag, setDrag] = useState<{ id: string; columns: Columns } | null>(null);
  const [requesting, setRequesting] = useState<Card | null>(null);
  const remove = useDeleteCard(board.id);
  const { share, shareAll } = useShareCards(board.id);
  const [tab, setTab] = useState<Lane>("todo");
  const track = useRef<HTMLDivElement>(null);
  const now = useToday();

  const cards = useMemo(() => new Map(board.cards.map((c) => [c.id, c])), [board.cards]);
  const settled = useMemo(() => {
    const columns: Columns = { todo: [], doing: [], done: [], delete_requested: [] };
    for (const c of board.cards) if (c.status !== "shared" && (!only || c.assignees.includes(only))) columns[c.status].push(c.id);
    return columns;
  }, [board.cards, only]);
  const sharedCount = board.cards.filter((c) => c.status === "shared" && (!only || c.assignees.includes(only))).length;
  const sources = useMemo(() => {
    const map = new Map<string, Source>();
    for (const c of board.cards) {
      for (const l of c.checklists) for (const i of l.items) if (i.cardId) map.set(i.cardId, { cardId: c.id, title: c.title });
    }
    return map;
  }, [board.cards]);
  const columns = drag?.columns ?? settled;

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 6 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space", "Enter"] },
    }),
  );

  function onDragOver({ active, over }: DragOverEvent) {
    if (!over || !drag) return;
    const id = String(active.id);
    const from = columnOf(drag.columns, id);
    const to = columnOf(drag.columns, String(over.id));
    if (!from || !to || from === to) return;
    const target = drag.columns[to];
    let at = isStatus(over.id) ? target.length : target.indexOf(String(over.id));
    const rect = active.rect.current.translated;
    if (!isStatus(over.id) && rect && rect.top > over.rect.top + over.rect.height / 2) at += 1;
    setDrag({
      id,
      columns: {
        ...drag.columns,
        [from]: drag.columns[from].filter((c) => c !== id),
        [to]: [...target.slice(0, at), id, ...target.slice(at)],
      },
    });
  }

  function onDragEnd({ active, over }: DragEndEvent) {
    setDrag(null);
    if (!over || !drag) return;
    const id = String(active.id);
    if (over.id === "shared") {
      const card = cards.get(id);
      if (card) share(card);
      return;
    }
    const status = columnOf(drag.columns, id);
    if (!status) return;
    let order = drag.columns[status];
    const overAt = order.indexOf(String(over.id));
    if (overAt >= 0) order = arrayMove(order, order.indexOf(id), overAt);
    const unchanged = cards.get(id)?.status === status && order.join() === settled[status].join();
    if (unchanged) return;
    act({ type: "card.move", id, status, beforeId: order[order.indexOf(id) + 1] ?? null });
  }

  const showTab = (status: Lane, behavior: ScrollBehavior = "smooth") => {
    const el = track.current;
    el?.scrollTo({ left: el.clientWidth * LANES.indexOf(status), behavior });
  };
  const add = (title: string) => {
    act({ type: "card.create", id: uid(), scheduleId: board.id, title });
    showTab("todo");
  };
  const move = (id: string, status: Lane) =>
    act({ type: "card.move", id, status, beforeId: settled[status].find((c) => c !== id) ?? null });

  const rowProps = (card: Card) => ({
    card,
    board,
    source: sources.get(card.id),
    selected: card.id === selectedId,
    onOpen,
    onMove: (status: Status) =>
      status === "delete_requested" ? setRequesting(card) : status === "shared" ? share(card) : move(card.id, status),
    onRestore: () => act({ type: "card.restore", id: card.id }),
    onDelete: board.role === "manager" ? () => remove(card) : undefined,
  });

  return (
    <>
      <div role="tablist" aria-label="상태" className="flex flex-none border-b border-line px-2 md:hidden">
        {LANES.map((s) => (
          <button
            key={s}
            role="tab"
            aria-selected={tab === s}
            onClick={() => showTab(s)}
            className={cx("-mb-px flex h-11 flex-1 items-center justify-center gap-1 border-b-2 whitespace-nowrap", tab === s ? "border-ink font-medium" : "border-transparent text-soft")}
          >
            {STATUS_LABEL[s]}
            <span className="text-xs text-faint tabular-nums">{settled[s].length || ""}</span>
          </button>
        ))}
      </div>

      <DndContext
        sensors={sensors}
        collisionDetection={collision}
        onDragStart={({ active }) => setDrag({ id: String(active.id), columns: settled })}
        onDragOver={onDragOver}
        onDragEnd={onDragEnd}
        onDragCancel={() => setDrag(null)}
        accessibility={{ screenReaderInstructions: { draggable: "스페이스 키로 카드를 들고, 방향키로 옮긴 뒤 다시 스페이스 키로 놓습니다. Esc 는 취소입니다." } }}
      >
        <div
          ref={track}
          onScroll={(e) => {
            const el = e.currentTarget;
            const next = LANES[Math.round(el.scrollLeft / el.clientWidth)];
            if (next && next !== tab) setTab(next);
          }}
          className={cx(
            "scroll-quiet flex min-h-0 flex-1 overflow-x-auto max-md:[scrollbar-width:none] md:gap-3 md:px-5 md:pt-1 md:pb-4",
            !drag && "max-md:snap-x max-md:snap-mandatory",
          )}
        >
          {LANES.map((s) => (
            <Column key={s} status={s} ids={columns[s]} count={settled[s].length} filtered={only !== null} dragging={drag !== null}>
              {s === "todo" && <QuickAdd onAdd={add} className="mb-2 max-md:hidden" hotkey autoFocus={board.cards.length === 0} />}
              {s === "done" && (
                <>
                  {drag ? <ShareDrop /> : <ShareDone cards={settled.done.flatMap((id) => cards.get(id) ?? [])} onShare={shareAll} />}
                  {sharedCount > 0 && (
                    <button onClick={onOpenShared} className="mb-2 flex h-11 flex-none items-center gap-2 rounded-lg px-3 text-soft md:hidden">
                      <StatusGlyph status="shared" /> 공유 완료 {sharedCount}개 보기
                    </button>
                  )}
                </>
              )}
              <Cards
                ids={columns[s]}
                cards={cards}
                label={STATUS_LABEL[s]}
                byDue={s === "todo" || s === "doing"}
                now={now}
                row={(card, hideDue) => <SortableRow key={card.id} {...rowProps(card)} hideDue={hideDue} />}
              />
            </Column>
          ))}
        </div>
        <DragOverlay dropAnimation={{ duration: 160, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" }}>
          {drag && cards.get(drag.id) && (
            <div className="rotate-1 cursor-grabbing rounded-lg shadow-[0_12px_32px_rgb(0_0_0/0.18)]">
              <Row {...rowProps(cards.get(drag.id)!)} selected={false} />
            </div>
          )}
        </DragOverlay>
      </DndContext>

      <div className="flex-none border-t border-line bg-paper px-3 py-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] md:hidden">
        <QuickAdd onAdd={add} />
      </div>

      <RequestDelete card={requesting} scheduleId={board.id} onClose={() => setRequesting(null)} />
    </>
  );
}

/** 지난 날 끝낸 카드를 한 번에 넘긴다. 실제로 공유했는지는 사람만 알 수 있으므로 저절로 옮기지 않는다. */
function ShareDone({ cards, onShare }: { cards: Card[]; onShare: (ids: string[]) => void }) {
  const day = useToday();
  if (cards.length === 0) return null;
  const past = cards.filter((c) => toDay(new Date(finishedAt(c))) < day);
  const batch = past.length > 0 ? past : cards;
  return (
    <button
      onClick={(e) => {
        // 두 번 눌러 이어서 나타난 오늘 카드까지 넘기는 일을 막는다.
        if (e.detail <= 1) onShare(batch.map((c) => c.id));
      }}
      title={`${past.length > 0 ? "어제까지" : "오늘"} 끝낸 카드 ${batch.length}개를 공유 완료로 옮기기`}
      className="mb-2 flex min-h-10 flex-none items-center gap-2 rounded-lg border border-line px-3 py-1.5 text-left text-soft hover:border-ink hover:text-ink max-md:min-h-11"
    >
      <StatusGlyph status="shared" className="flex-none" />
      <span>{past.length > 0 ? "어제까지" : "오늘"} {batch.length}개 공유 완료로</span>
    </button>
  );
}

/** 카드를 끄는 동안 ShareDone 자리에 나타나는, 놓으면 공유 완료가 되는 곳 */
function ShareDrop() {
  const { setNodeRef, isOver } = useDroppable({ id: "shared" });
  return (
    <div
      ref={setNodeRef}
      className={cx(
        "sticky top-0 z-2 mb-2 flex h-10 flex-none items-center gap-2 rounded-lg border border-dashed bg-lane px-3 max-md:h-11",
        isOver ? "border-ink text-ink" : "border-faint text-soft",
      )}
    >
      <StatusGlyph status="shared" /> 공유 완료로 놓기
    </div>
  );
}

/**
 * 작업 전·중 열에서는 기한이 있는 카드를 위로 올려 가까운 날부터 묶어 보인다.
 * 기한이 없는 카드는 그 아래에 손으로 정한 순서대로 둔다. 기한이 하나도 없으면 묶지 않는다.
 */
function Cards({ ids, cards, label, byDue, now, row }: {
  ids: string[];
  cards: Map<string, Card>;
  label: string;
  byDue: boolean;
  now: string;
  row: (card: Card, hideDue: boolean) => ReactNode;
}) {
  const list = ids.flatMap((id) => cards.get(id) ?? []);
  const groups = byDue && list.some((c) => c.dueDate) ? groupByDue(list, now) : null;
  // 끌기 정렬은 화면에 보이는 순서를 알아야 한다.
  const order = groups ? groups.flatMap(([, g]) => g.map((c) => c.id)) : ids;
  return (
    <SortableContext items={order} strategy={verticalListSortingStrategy}>
      {groups ? (
        <div className="flex flex-col gap-3">
          {groups.map(([group, g]) => (
            <section key={group} aria-label={`${label}, ${group}`}>
              <h3 className={cx("flex h-6 items-center gap-1.5 px-1.5 text-xs", group === "지남" ? "font-medium text-gerbera" : "text-soft")}>
                {group}
                <span className={cx("tabular-nums", group !== "지남" && "text-faint")}>{g.length}</span>
              </h3>
              <ul className="flex flex-col gap-2">
                {g.map((c) => row(c, group === "오늘" || group === "내일"))}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <ul aria-label={label} className="flex flex-col gap-2">
          {list.map((c) => row(c, false))}
        </ul>
      )}
    </SortableContext>
  );
}

function QuickAdd({ onAdd, className, hotkey, autoFocus }: {
  onAdd: (title: string) => void;
  className?: string;
  hotkey?: boolean;
  autoFocus?: boolean;
}) {
  const ref = useRef<HTMLLabelElement>(null);
  // 빈 보드를 열었을 때만. 카드를 다 지운 순간에 초점을 빼앗지 않도록 처음 값만 본다.
  const [startHere] = useState(autoFocus);
  useEffect(() => {
    // 손가락으로 쓰는 기기에서는 자판이 화면을 가리므로 하지 않는다.
    if (startHere && window.matchMedia("(hover: hover) and (min-width: 768px)").matches) ref.current?.querySelector("input")?.focus();
  }, [startHere]);
  useEffect(() => {
    if (!hotkey) return;
    const onKey = (e: KeyboardEvent) => {
      // 한글 자판에서도 동작하도록 글자가 아니라 키 위치로 판단한다.
      if (e.code !== "KeyN" || e.metaKey || e.ctrlKey || e.altKey) return;
      if ((e.target as HTMLElement).closest("input, textarea, select, [role=dialog], [role=menu]")) return;
      e.preventDefault();
      ref.current?.querySelector("input")?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hotkey]);
  return (
    <label ref={ref} className={cx("group flex h-10 flex-none cursor-text items-center gap-1.5 rounded-lg border border-line bg-raised px-2 focus-within:border-ink max-md:h-11", className)}>
      <Plus className="flex-none text-faint group-focus-within:text-ink" />
      <AddInput aria-label="새 카드" placeholder="할 일을 적고 Enter" enterKeyHint="send" onAdd={onAdd} />
      {hotkey && <kbd className="pr-1 font-sans text-xs text-faint group-focus-within:hidden touch:hidden">N</kbd>}
    </label>
  );
}

function Column({ status, ids, count, filtered, dragging, children }: {
  status: Lane;
  ids: string[];
  count: number;
  filtered: boolean;
  dragging: boolean;
  children: ReactNode;
}) {
  const { setNodeRef } = useDroppable({ id: status });
  return (
    <section
      ref={setNodeRef}
      aria-label={STATUS_LABEL[status]}
      className="flex min-h-0 min-w-0 flex-col bg-lane max-md:w-full max-md:flex-none max-md:snap-start max-md:snap-always md:min-w-58 md:flex-1 md:rounded-xl"
    >
      <h2 className="flex h-10 flex-none items-center gap-2 px-3.5 max-md:hidden">
        <span className="font-semibold">{STATUS_LABEL[status]}</span>
        <span className="text-xs text-faint tabular-nums">{count || ""}</span>
      </h2>
      <div className="scroll-quiet flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pb-2 max-md:px-3 max-md:pt-3">
        {children}
        {ids.length === 0 && (
          <p className={cx("rounded-lg border border-dashed px-3 py-5 text-center text-xs text-soft", dragging ? "border-faint" : "border-line")}>
            {dragging ? "여기에 놓기" : filtered ? "내가 맡은 카드가 없어요" : EMPTY[status]}
          </p>
        )}
        <div className="min-h-10 flex-1" />
      </div>
    </section>
  );
}

const EMPTY: Record<Lane, string> = {
  todo: "할 일을 적으면 여기에 쌓여요",
  doing: "시작한 일을 여기로 옮겨 주세요",
  done: "끝낸 일이 모여요",
  delete_requested: "지우고 싶은 카드는 관리자가 확인해요",
};

type RowProps = {
  card: Card;
  board: BoardData;
  source?: Source;
  selected: boolean;
  onOpen: (id: string) => void;
  onMove: (status: Status) => void;
  onRestore: () => void;
  onDelete?: () => void;
  /** 묶음 제목이 이미 날짜를 말해 주면 카드에서는 뺀다. */
  hideDue?: boolean;
};

function SortableRow(props: RowProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: props.card.id });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cx("select-none [-webkit-touch-callout:none]", isDragging && "opacity-35")}
    >
      <Row {...props} handle={{ ...attributes, ...listeners }} />
    </li>
  );
}

function Row({ card, board, source, selected, onOpen, onMove, onRestore, onDelete, handle, hideDue }: RowProps & { handle?: object }) {
  const items = card.checklists.flatMap((l) => l.items);
  const done = items.filter((i) => i.done).length;
  const people = card.assignees.flatMap((id) => board.members.find((m) => m.id === id) ?? []);
  const finished = card.status === "done";
  const overdue = card.dueDate !== null && !finished && card.dueDate < today();
  const requester = board.members.find((m) => m.id === card.deleteBy);
  const due = hideDue ? null : card.dueDate;
  const hasMeta = due || items.length > 0 || card.comments > 0;

  return (
    <div className={cx("card relative flex items-start pl-1.5", selected && "card-on")}>
      <StatusMenu status={card.status} onSelect={onMove}>
        <button className="icon-btn z-1 mt-1.5 pointer-coarse:mt-1" aria-label={`상태: ${STATUS_LABEL[card.status]}. 바꾸기`}>
          <StatusGlyph status={card.status} />
        </button>
      </StatusMenu>
      <div className="min-w-0 flex-1 py-2.5 pr-3 pl-1">
        {/* 다른 정보가 없으면 담당자를 제목 옆에 두어 한 줄로 끝낸다. */}
        <div className="flex items-start gap-2">
          <button
            {...handle}
            onClick={() => onOpen(card.id)}
            className={cx(
              // 줄 전체를 누르거나 끌 수 있게 한다.
              "line-clamp-3 min-w-0 flex-1 text-left font-medium after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-ink",
              finished && "font-normal text-soft",
            )}
          >
            {card.title}
          </button>
          {!hasMeta && <Avatars users={people} />}
        </div>
        {source && (
          <p className="mt-0.5 flex min-w-0 items-center gap-1 text-xs text-soft" title={`‘${source.title}’의 체크리스트 아이템`}>
            <Parent width={12} height={12} className="flex-none text-faint" />
            <span className="truncate">{source.title}</span>
          </p>
        )}
        {card.status === "delete_requested" && (requester || card.deleteReason) && (
          <p className="mt-1 text-xs text-soft">{[requester && `${requester.name} 님이 요청`, card.deleteReason].filter(Boolean).join(" · ")}</p>
        )}
        {hasMeta && (
          <div className="mt-2 flex min-h-5 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-soft">
            {items.length > 0 && <Progress done={done} total={items.length} />}
            {due && (
              <span className={cx("flex flex-none items-center gap-1", overdue && "font-medium text-gerbera")}>
                <Calendar width={12} height={12} />{dayLabel(due)}
              </span>
            )}
            {card.comments > 0 && (
              <span className="flex items-center gap-1 tabular-nums" role="img" aria-label={`댓글 ${card.comments}개`}><Comment width={12} height={12} />{card.comments}</span>
            )}
            <span className="ml-auto"><Avatars users={people} /></span>
          </div>
        )}
        {card.status === "delete_requested" && (
          <div className="relative z-1 mt-1.5 -mb-1 -ml-1.5 flex w-fit gap-1 text-xs">
            {onDelete && <button onClick={onDelete} className="h-6 rounded px-1.5 font-medium text-gerbera hover:bg-hover pointer-coarse:h-9">삭제</button>}
            <button onClick={onRestore} className="h-6 rounded px-1.5 text-soft hover:bg-hover hover:text-ink pointer-coarse:h-9">되돌리기</button>
          </div>
        )}
      </div>
    </div>
  );
}

export function Progress({ done, total }: { done: number; total: number }) {
  const ratio = total ? done / total : 0;
  return (
    <span className={cx("flex flex-none items-center gap-1.5 tabular-nums", ratio === 1 && "text-faint")} role="img" aria-label={`아이템 ${total}개 중 ${done}개 완료`}>
      <span className="h-0.75 w-6 overflow-hidden rounded-full bg-line" aria-hidden>
        <span className="block h-full rounded-full bg-current transition-[width]" style={{ width: `${ratio * 100}%` }} />
      </span>
      {done}/{total}
    </span>
  );
}
