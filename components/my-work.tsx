"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { mutate } from "swr";
import { MY, uid, useMyCards } from "@/lib/client/data";
import { dayLabel, today } from "@/lib/client/date";
import { toast } from "@/lib/client/toast";
import type { MyCard, Status } from "@/lib/types";
import { Header } from "./header";
import { StatusGlyph } from "./icons";
import { useAct, useSession } from "./session";
import { AddInput, cx, StatusMenu } from "./ui";

function group(cards: MyCard[]) {
  const now = today();
  const week = today(7);
  const buckets: [string, MyCard[]][] = [["지남", []], ["오늘", []], ["7일 안", []], ["나중에", []], ["기한 없음", []]];
  for (const c of cards) {
    const i = !c.dueDate ? 4 : c.dueDate < now ? 0 : c.dueDate === now ? 1 : c.dueDate <= week ? 2 : 3;
    buckets[i][1].push(c);
  }
  return buckets.filter(([, list]) => list.length > 0);
}

export function MyWork() {
  const { schedules } = useSession();
  const { data: cards, error, mutate: retry } = useMyCards();
  return (
    <>
      <Header><h1 className="font-semibold">내 작업</h1></Header>
      <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto px-6 pb-[calc(2rem+env(safe-area-inset-bottom))] max-md:px-4">
        <div className="max-w-2xl">
          {schedules.length === 0 ? (
            <FirstSchedule />
          ) : error && !cards ? (
            <p className="pt-10 text-soft">{error.message} <button className="text-ink underline underline-offset-4" onClick={() => retry()}>다시 시도</button></p>
          ) : cards?.length === 0 ? (
            <p className="pt-10 text-soft">지금 맡은 일이 없어요. 일정을 열어 카드를 만들면 여기에 모입니다.</p>
          ) : (
            cards && group(cards).map(([label, list]) => (
              <section key={label} className="pt-6">
                <h2 className={cx("pb-1 text-xs", label === "지남" ? "text-gerbera" : "text-faint")}>{label}</h2>
                <ul>{list.map((c) => <Row key={c.id} card={c} />)}</ul>
              </section>
            ))
          )}
        </div>
      </div>
    </>
  );
}

function Row({ card }: { card: MyCard }) {
  const act = useAct(card.scheduleId);
  const move = (status: Status) => {
    mutate<MyCard[]>(
      MY,
      (list) => list?.flatMap((c) => (c.id !== card.id ? [c] : status === "todo" || status === "doing" ? [{ ...c, status }] : [])),
      { revalidate: false },
    );
    act({ type: "card.move", id: card.id, status, beforeId: null }).then((result) => {
      // 끝낸 카드는 이 목록에서 바로 사라지므로, 잘못 눌렀을 때 돌아올 길을 둔다.
      if (result.ok && status === "done") {
        toast("작업 완료로 옮겼어요.", {
          label: "되돌리기",
          run: () => act({ type: "card.move", id: card.id, status: card.status, beforeId: null }),
        });
      }
    });
  };
  return (
    <li className="flex items-start border-b border-line">
      <StatusMenu status={card.status} onSelect={move}>
        <button className="icon-btn mt-1.5 -ml-1.5" aria-label={`${card.title} 상태 바꾸기`}><StatusGlyph status={card.status} /></button>
      </StatusMenu>
      <Link href={`/s/${card.scheduleId}?card=${card.id}`} className="flex min-w-0 flex-1 items-baseline gap-3 py-2.5 pl-1.5 max-md:flex-col max-md:gap-0.5">
        <span className="min-w-0 flex-1">{card.title}</span>
        <span className="flex flex-none gap-2.5 text-xs text-soft">
          {card.total > 0 && <span className="tabular-nums">{card.done}/{card.total}</span>}
          <span>{card.scheduleName}</span>
          {card.dueDate && <span className={cx(card.dueDate < today() && "text-gerbera")}>{dayLabel(card.dueDate)}</span>}
        </span>
      </Link>
    </li>
  );
}

function FirstSchedule() {
  const { user } = useSession();
  const act = useAct(null);
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <div className="pt-[14dvh]">
      <h2 className="text-2xl font-semibold tracking-tight">{user.name}님, 첫 일정을 만들어 볼까요?</h2>
      <p className="mt-2 text-soft">일정마다 칸반 보드가 하나씩 있고, 폴더처럼 일정 안에 일정을 넣을 수 있어요.</p>
      <AddInput
        autoFocus
        disabled={busy}
        aria-label="일정 이름"
        placeholder="일정 이름을 적고 Enter"
        maxLength={60}
        className="field mt-8 text-lg"
        onAdd={async (name) => {
          setBusy(true);
          const id = uid();
          const result = await act({ type: "schedule.create", id, parentId: null, name });
          if (result.ok) router.push(`/s/${id}`);
          else setBusy(false);
        }}
      />
    </div>
  );
}
