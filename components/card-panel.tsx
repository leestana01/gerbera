"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { uid } from "@/lib/client/data";
import { dayLabel, toDay, today } from "@/lib/client/date";
import { finishedAt, isFinished } from "@/lib/apply";
import { STATUS_LABEL, type Board, type Card, type Checklist, type Item } from "@/lib/types";
import { toast } from "@/lib/client/toast";
import { Progress } from "./board";
import { RequestDelete, useDeleteCard, useShareCards } from "./card-actions";
import { Back, Calendar, Check, Close, Dots, Parent, People, Plus, StatusGlyph, ToCard } from "./icons";
import { useAct } from "./session";
import { Timeline } from "./timeline";
import { AddInput, Avatar, cx, Editable, MenuCheck, MenuItem, Popup, StatusMenu } from "./ui";

type Props = { board: Board; card: Card; onOpen: (id: string) => void; onClose: () => void };

export function CardPanel({ board, card, onOpen, onClose }: Props) {
  const act = useAct(board.id);
  const [requesting, setRequesting] = useState(false);
  const remove = useDeleteCard(board.id);
  const { share } = useShareCards(board.id);
  const [freshList, setFreshList] = useState<string | null>(null);
  const source = board.cards.find((c) => c.checklists.some((l) => l.items.some((i) => i.cardId === card.id)));
  const requester = board.members.find((m) => m.id === card.deleteBy);
  const assignees = card.assignees.flatMap((id) => board.members.find((m) => m.id === id) ?? []);
  const requested = card.status === "delete_requested";
  const overdue = card.dueDate !== null && !isFinished(card.status) && card.dueDate < today();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector("[role=dialog], [role=menu]")) return;
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <aside
      aria-label={`카드: ${card.title}`}
      className="flex w-105 flex-none animate-slide flex-col border-l border-line bg-paper max-lg:fixed max-lg:inset-y-0 max-lg:right-0 max-lg:z-30 max-lg:shadow-[0_0_40px_rgb(0_0_0/0.12)] max-md:w-full max-md:border-0 max-md:pt-[env(safe-area-inset-top)]"
    >
      <div className="flex h-13 flex-none items-center gap-1 px-4 max-md:px-2">
        <button className="icon-btn md:hidden" aria-label="보드로 돌아가기" onClick={onClose}><Back /></button>
        <StatusMenu status={card.status} onSelect={(status) =>
          status === "delete_requested"
            ? setRequesting(true)
            : status === "shared"
            ? share(card)
            : act({ type: "card.move", id: card.id, status, beforeId: firstOf(board, card, status) })}>
          <button className="-ml-2 flex h-8 items-center gap-2 rounded-md px-2 font-medium hover:bg-hover data-[state=open]:bg-hover max-md:ml-0 pointer-coarse:h-10">
            <StatusGlyph status={card.status} /> {STATUS_LABEL[card.status]}
          </button>
        </StatusMenu>
        <span className="flex-1" />
        <Popup align="end" trigger={<button className="icon-btn" aria-label="카드 메뉴"><Dots /></button>}>
          <MenuItem
            onSelect={() =>
              navigator.clipboard.writeText(window.location.href).then(
                () => toast("카드 링크를 복사했어요. 일정 멤버만 열 수 있어요."),
                () => toast("복사하지 못했어요. 주소창의 주소를 복사해 주세요."),
              )}
          >
            링크 복사
          </MenuItem>
          {requested ? (
            <MenuItem onSelect={() => act({ type: "card.restore", id: card.id })}>삭제 요청 되돌리기</MenuItem>
          ) : (
            <MenuItem onSelect={() => setRequesting(true)}>삭제 요청</MenuItem>
          )}
          {board.role === "manager" && (
            <MenuItem
              danger
              onSelect={() => {
                onClose();
                remove(card);
              }}
            >
              카드 삭제
            </MenuItem>
          )}
        </Popup>
        <button className="icon-btn max-md:hidden" aria-label="닫기" onClick={onClose}><Close /></button>
      </div>

      <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pb-[calc(2.5rem+env(safe-area-inset-bottom))] max-md:px-4">
        {requested && (
          <p className="mb-3 text-gerbera">
            {requester ? `${requester.name} 님이 삭제를 요청했어요` : "삭제가 요청된 카드예요"}{card.deleteReason && `: ${card.deleteReason}`}
          </p>
        )}
        {source && (
          <button onClick={() => onOpen(source.id)} className="mb-1 flex max-w-full items-center gap-1 text-xs text-soft hover:text-ink pointer-coarse:min-h-9">
            <Parent width={12} height={12} className="flex-none" />
            <span className="truncate">{source.title}</span>
          </button>
        )}
        <Editable
          aria-label="카드 제목"
          value={card.title}
          maxLength={200}
          onCommit={(title) => act({ type: "card.update", id: card.id, title })}
          className="text-xl/7 font-semibold tracking-tight"
        />

        <div className="mt-4 flex flex-col gap-0.5">
          <Property icon={<People />} label="담당자">
            <Popup
              trigger={
                <button className="-ml-2 flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1 rounded-md px-2 py-1 text-left hover:bg-hover data-[state=open]:bg-hover pointer-coarse:min-h-11">
                  {assignees.length === 0 && <span className="text-faint">지정 안 함</span>}
                  {assignees.map((m) => (
                    <span key={m.id} className="flex items-center gap-1.5"><Avatar user={m} /> {m.name}</span>
                  ))}
                </button>
              }
            >
              {board.members.map((m) => (
                <MenuCheck
                  key={m.id}
                  checked={card.assignees.includes(m.id)}
                  onCheckedChange={(on) =>
                    act({
                      type: "card.assign",
                      id: card.id,
                      userIds: on ? [...card.assignees, m.id] : card.assignees.filter((id) => id !== m.id),
                    })
                  }
                >
                  <Avatar user={m} /> {m.name}
                </MenuCheck>
              ))}
            </Popup>
          </Property>
          <Property icon={<Calendar />} label="기한">
            <DueDate value={card.dueDate} overdue={overdue} onChange={(dueDate) => act({ type: "card.update", id: card.id, dueDate })} />
          </Property>
          {isFinished(card.status) && (
            <Property icon={<Check />} label="완료">
              <span className="flex min-h-8 items-center gap-1.5 pointer-coarse:min-h-11">
                {dayLabel(toDay(new Date(finishedAt(card))))}
                {card.sharedAt !== null && <span className="text-soft">· {dayLabel(toDay(new Date(card.sharedAt)))} 공유</span>}
              </span>
            </Property>
          )}
        </div>

        <Editable
          multiline
          aria-label="메모"
          placeholder="메모 남기기"
          value={card.description}
          maxLength={10_000}
          onCommit={(description) => act({ type: "card.update", id: card.id, description })}
          className="mt-4 min-h-12 leading-relaxed whitespace-pre-wrap"
        />

        {card.checklists.map((list) => (
          <ChecklistSection key={list.id} board={board} list={list} focus={list.id === freshList} onOpen={onOpen} />
        ))}
        <label className="mt-6 flex h-9 items-center gap-2 text-soft pointer-coarse:h-11">
          <Plus className="flex-none text-faint" />
          <AddInput
            aria-label="새 체크리스트"
            placeholder="체크리스트 추가"
            onAdd={(title) => {
              const id = uid();
              setFreshList(id);
              act({ type: "checklist.create", id, cardId: card.id, title });
            }}
            className="text-ink"
          />
        </label>

        <Timeline board={board} card={card} />
      </div>
      <RequestDelete card={requesting ? card : null} scheduleId={board.id} onClose={() => setRequesting(false)} />
    </aside>
  );
}

const firstOf = (board: Board, card: Card, status: Card["status"]) =>
  board.cards.find((c) => c.status === status && c.id !== card.id)?.id ?? null;

function Property({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex items-start">
      <span className="flex h-8 w-24 flex-none items-center gap-2 text-soft pointer-coarse:h-11">{icon}{label}</span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/** 보이는 것은 '내일' 같은 말이지만, 누르면 기기의 날짜 선택기가 열린다. */
function DueDate({ value, overdue, onChange }: { value: string | null; overdue: boolean; onChange: (v: string | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="-ml-2 flex items-center">
      <div className="relative flex min-h-8 items-center rounded-md px-2 focus-within:bg-hover hover:bg-hover pointer-coarse:min-h-11">
        <span className={cx(!value && "text-faint", overdue && "text-gerbera")}>{value ? dayLabel(value) : "없음"}</span>
        <input
          ref={input}
          type="date"
          aria-label="기한"
          value={value ?? ""}
          max="2099-12-31"
          onClick={() => input.current?.showPicker?.()}
          onChange={(e) => {
            // 연도를 한 글자씩 입력하는 도중의 값은 저장하지 않는다.
            if (!e.target.value) onChange(null);
            else if (e.target.value >= "2000") onChange(e.target.value);
          }}
          className="absolute inset-0 w-full cursor-pointer opacity-0"
        />
      </div>
      {value && <button className="icon-btn text-faint" aria-label="기한 지우기" onClick={() => onChange(null)}><Close width={12} height={12} /></button>}
    </div>
  );
}

function ChecklistSection({ board, list, focus, onOpen }: { board: Board; list: Checklist; focus: boolean; onOpen: (id: string) => void }) {
  const act = useAct(board.id);
  const remove = async () => {
    const result = await act({ type: "checklist.delete", id: list.id });
    if (result.ok) toast("체크리스트를 지웠어요.", { label: "되돌리기", run: () => act({ type: "checklist.undelete", id: list.id }) });
  };
  return (
    <section className="mt-7" aria-label={list.title}>
      <div className="flex items-center gap-2 border-b border-line pb-1">
        <Editable
          aria-label="체크리스트 이름"
          value={list.title}
          maxLength={200}
          onCommit={(title) => act({ type: "checklist.rename", id: list.id, title })}
          className="flex-1 font-medium"
        />
        {list.items.length > 0 && (
          <span className="text-xs text-soft"><Progress done={list.items.filter((i) => i.done).length} total={list.items.length} /></span>
        )}
        <Popup align="end" trigger={<button className="icon-btn -mr-1.5" aria-label={`${list.title} 메뉴`}><Dots /></button>}>
          <MenuItem danger onSelect={remove}>체크리스트 삭제</MenuItem>
        </Popup>
      </div>
      <ul>
        {list.items.map((item) => <ItemRow key={item.id} board={board} item={item} onOpen={onOpen} />)}
      </ul>
      <label className="flex h-9 items-center gap-2 pointer-coarse:h-11">
        <Plus className="flex-none text-faint" />
        <AddInput
          autoFocus={focus}
          aria-label={`${list.title}에 아이템 추가`}
          placeholder="아이템 추가"
          onAdd={(title) => act({ type: "item.create", id: uid(), checklistId: list.id, title })}
        />
      </label>
    </section>
  );
}

function ItemRow({ board, item, onOpen }: { board: Board; item: Item; onOpen: (id: string) => void }) {
  const act = useAct(board.id);
  const remove = async () => {
    const result = await act({ type: "item.delete", id: item.id });
    if (result.ok) toast("아이템을 지웠어요.", { label: "되돌리기", run: () => act({ type: "item.undelete", id: item.id }) });
  };
  const linked = item.cardId ? board.cards.find((c) => c.id === item.cardId) : undefined;
  return (
    <li className="group -mx-2 flex items-start rounded-md px-2 focus-within:bg-hover hover:bg-hover">
      <label className="relative grid h-8 w-6 flex-none cursor-pointer place-items-center pointer-coarse:h-11 pointer-coarse:w-9 pointer-coarse:pr-2">
        <input
          type="checkbox"
          checked={item.done}
          aria-label={`${item.title} 완료`}
          onChange={(e) => act({ type: "item.toggle", id: item.id, done: e.target.checked })}
          className="peer sr-only"
        />
        <span className={cx("mr-2 grid size-4 place-items-center rounded-sm border peer-focus-visible:outline-2 peer-focus-visible:outline-offset-1 peer-focus-visible:outline-ink", item.done ? "border-ink bg-ink text-paper" : "border-faint")}>
          {item.done && <Check width={12} height={12} strokeWidth={2} />}
        </span>
      </label>
      <Editable
        aria-label="아이템"
        value={item.title}
        maxLength={200}
        onCommit={(title) => act({ type: "item.rename", id: item.id, title })}
        className={cx("min-w-0 flex-1 py-1.5 leading-5 pointer-coarse:py-3", item.done && "text-soft")}
      />
      {linked ? (
        <button
          onClick={() => onOpen(linked.id)}
          title="연결된 카드 열기"
          className="flex h-8 flex-none items-center gap-1.5 pl-2 text-xs text-soft hover:text-ink pointer-coarse:h-11"
        >
          <StatusGlyph status={linked.status} width={14} height={14} />{STATUS_LABEL[linked.status]}
        </button>
      ) : (
        <button
          onClick={() => act({ type: "item.promote", id: item.id, cardId: uid() })}
          title="백로그 카드로 추가"
          aria-label={`${item.title} 백로그 카드로 추가`}
          className="icon-btn mt-0.5 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:mt-1 touch:opacity-100"
        >
          <ToCard />
        </button>
      )}
      <button
        onClick={remove}
        aria-label={`${item.title} 지우기`}
        title={linked ? "아이템 지우기 (카드는 남아요)" : "아이템 지우기"}
        className="icon-btn mt-0.5 -mr-1.5 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:mt-1 touch:text-faint touch:opacity-100"
      >
        <Close width={14} height={14} />
      </button>
    </li>
  );
}
