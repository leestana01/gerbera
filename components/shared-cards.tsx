"use client";

import { useMemo, useState } from "react";
import { dayLabel, toDay, today } from "@/lib/client/date";
import { toast } from "@/lib/client/toast";
import { finishedAt } from "@/lib/apply";
import { STATUS_LABEL, type Board, type Card, type Status } from "@/lib/types";
import { RequestDelete } from "./card-actions";
import { Back, StatusGlyph } from "./icons";
import { useAct } from "./session";
import { Avatars, cx, StatusMenu } from "./ui";

type GroupBy = "shared" | "finished" | "person";
const GROUPS: [GroupBy, string][] = [["shared", "공유한 날"], ["finished", "완료한 날"], ["person", "담당자"]];

const PERIODS = {
  all: "전체 기간", week: "이번 주", lastWeek: "지난주", month: "이번 달", lastMonth: "지난달", custom: "직접 지정",
};
type Period = keyof typeof PERIODS;

/** [첫날, 마지막 날]. 빈 문자열은 제한이 없다는 뜻이다. 한 주는 월요일에 시작한다. */
function rangeOf(period: Period, custom: [string, string]): [string, string] {
  const now = new Date();
  const sinceMonday = (now.getDay() + 6) % 7;
  const month = (offset: number): [string, string] => [
    toDay(new Date(now.getFullYear(), now.getMonth() + offset, 1)), toDay(new Date(now.getFullYear(), now.getMonth() + offset + 1, 0)),
  ];
  switch (period) {
    case "all": return ["", ""];
    case "week": return [today(-sinceMonday), today(6 - sinceMonday)];
    case "lastWeek": return [today(-sinceMonday - 7), today(-sinceMonday - 1)];
    case "month": return month(0);
    case "lastMonth": return month(-1);
    case "custom": return custom;
  }
}

const sharedAt = (card: Card) => card.sharedAt ?? finishedAt(card);
const PAGE = 100;

/** 공유까지 끝난 카드를 모아 날짜나 사람별로 돌아보는 곳 */
export function SharedCards({ board, only, selectedId, onOpen, onBack }: {
  board: Board;
  only: string | null;
  selectedId: string | null;
  onOpen: (id: string) => void;
  onBack: () => void;
}) {
  const act = useAct(board.id);
  const [by, setBy] = useState<GroupBy>("shared");
  const [period, setPeriod] = useState<Period>("all");
  const [custom, setCustom] = useState<[string, string]>(["", ""]);
  const [limit, setLimit] = useState(PAGE);
  const [requesting, setRequesting] = useState<Card | null>(null);

  const all = useMemo(
    () => board.cards.filter((c) => c.status === "shared" && (!only || c.assignees.includes(only))),
    [board.cards, only],
  );
  const when = by === "finished" ? finishedAt : sharedAt;
  const [from, to] = rangeOf(period, custom);
  const found = all
    .filter((c) => {
      const day = toDay(new Date(when(c)));
      return (!from || day >= from) && (!to || day <= to);
    })
    .sort((a, b) => when(b) - when(a) || finishedAt(b) - finishedAt(a));

  const groups = new Map<string, { label: string; cards: Card[] }>();
  const put = (key: string, label: string, card: Card) => {
    const group = groups.get(key);
    if (group) group.cards.push(card);
    else groups.set(key, { label, cards: [card] });
  };
  if (by === "person") {
    for (const m of board.members) for (const c of found) if (c.assignees.includes(m.id)) put(m.id, m.name, c);
    for (const c of found) if (c.assignees.length === 0) put("", "담당자 없음", c);
  } else {
    for (const c of found) {
      const day = toDay(new Date(when(c)));
      put(day, dayLabel(day), c);
    }
  }
  // 오래 쓴 일정에서도 가볍게 열리도록 나눠 보여 준다.
  let room = limit;
  const shown = [...groups].flatMap(([key, group]) => {
    const cards = group.cards.slice(0, room);
    room -= cards.length;
    return cards.length > 0 ? [{ key, label: group.label, total: group.cards.length, cards }] : [];
  });
  const hidden = [...groups.values()].reduce((n, g) => n + g.cards.length, 0) - (limit - room);

  const move = async (card: Card, status: Status) => {
    if (status === "delete_requested") return setRequesting(card);
    const beforeId = board.cards.find((c) => c.status === status)?.id ?? null;
    const result = await act({ type: "card.move", id: card.id, status, beforeId });
    if (result.ok) toast(`보드의 ‘${STATUS_LABEL[status]}’(으)로 옮겼어요.`);
  };

  return (
    <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto px-6 pb-[calc(2rem+env(safe-area-inset-bottom))] max-md:px-4">
      <div className="max-w-3xl">
        <button onClick={onBack} className="-ml-1.5 flex h-8 items-center gap-1 rounded-md pr-2 text-soft hover:text-ink pointer-coarse:h-11">
          <Back /> 보드로
        </button>
        <h2 className="mt-1 text-xl font-semibold tracking-tight">
          공유 완료 <span className="ml-0.5 text-base font-normal text-faint tabular-nums">{found.length}</span>
        </h2>

        {all.length === 0 ? (
          <p className="pt-6 text-soft">
            {only ? "공유 완료된 내 카드가 없어요." : "작업 완료 열의 카드를 공유 완료로 옮기면 여기에 날짜별로 모여요."}
          </p>
        ) : (
          <>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <div role="group" aria-label="묶어 보기" className="flex rounded-lg bg-lane p-0.5">
                {GROUPS.map(([value, label]) => (
                  <button
                    key={value}
                    aria-pressed={by === value}
                    onClick={() => setBy(value)}
                    className={cx("h-7 rounded-md px-2.5 pointer-coarse:h-10", by === value ? "bg-raised font-medium shadow-[0_1px_2px_rgb(30_10_15/0.1)]" : "text-soft hover:text-ink")}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <select
                aria-label="기간"
                value={period}
                onChange={(e) => setPeriod(e.target.value as Period)}
                className="h-8 rounded-lg border border-line bg-raised px-2 pointer-coarse:h-11"
              >
                {Object.entries(PERIODS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
              {period === "custom" && (
                <span className="flex items-center gap-1.5 text-soft">
                  {(["시작일", "종료일"] as const).map((label, i) => (
                    <span key={label} className="flex items-center gap-1.5">
                      {i === 1 && "–"}
                      <input
                        type="date"
                        aria-label={label}
                        value={custom[i]}
                        min={i === 1 ? custom[0] : undefined}
                        max={i === 0 ? custom[1] : undefined}
                        onChange={(e) => setCustom(i === 0 ? [e.target.value, custom[1]] : [custom[0], e.target.value])}
                        className="h-8 rounded-lg border border-line bg-raised px-2 text-ink max-md:w-36 pointer-coarse:h-11"
                      />
                    </span>
                  ))}
                </span>
              )}
            </div>

            {found.length === 0 && <p className="pt-8 text-soft">이 기간에는 카드가 없어요.</p>}
            {shown.map((group) => (
              <section key={group.key} aria-label={group.label} className="pt-6">
                <h3 className="flex items-baseline gap-2 pb-1 font-medium">
                  {group.label} <span className="text-xs font-normal text-faint tabular-nums">{group.total}</span>
                </h3>
                <ul>
                  {group.cards.map((card) => (
                    <li key={card.id} className={cx("flex items-start border-b border-line", card.id === selectedId && "bg-hover")}>
                      <StatusMenu status={card.status} onSelect={(status) => move(card, status)}>
                        <button className="icon-btn mt-1.5 -ml-1.5 pointer-coarse:mt-1" aria-label={`${card.title} 상태 바꾸기`}><StatusGlyph status={card.status} /></button>
                      </StatusMenu>
                      <button onClick={() => onOpen(card.id)} className="flex min-w-0 flex-1 items-center gap-3 py-2.5 pl-1.5 text-left">
                        <span className="min-w-0 flex-1">{card.title}</span>
                        <span className="flex-none text-xs text-soft">
                          {by === "shared" ? `${dayLabel(toDay(new Date(finishedAt(card))))} 완료` : `${dayLabel(toDay(new Date(sharedAt(card))))} 공유`}
                        </span>
                        {by !== "person" && <Avatars users={card.assignees.flatMap((id) => board.members.find((m) => m.id === id) ?? [])} />}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            {hidden > 0 && (
              <button onClick={() => setLimit(limit + PAGE)} className="btn mt-4 border border-line hover:bg-hover">{hidden}개 더 보기</button>
            )}
          </>
        )}
      </div>
      <RequestDelete card={requesting} scheduleId={board.id} onClose={() => setRequesting(null)} />
    </div>
  );
}
