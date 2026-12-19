"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { mutate } from "swr";
import { MY, useMyCards } from "@/lib/client/data";
import { dayLabel, today } from "@/lib/client/date";
import { toast } from "@/lib/client/toast";
import { isFinished } from "@/lib/apply";
import { STATUS_LABEL, type MyCard, type Status } from "@/lib/types";
import { Header } from "./header";
import { StatusGlyph } from "./icons";
import { Invitations } from "./invitations";
import { useAct, useCreateSchedule, useSession } from "./session";
import { cx, StatusMenu } from "./ui";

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
  if (schedules.length === 0) {
    return (
      <>
        <Header><span /></Header>
        <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto px-5 pb-[8dvh]"><FirstSchedule /></div>
      </>
    );
  }
  return (
    <>
      <Header><h1 className="font-semibold">내 작업</h1></Header>
      <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto px-6 pb-[calc(2rem+env(safe-area-inset-bottom))] max-md:px-4">
        <div className="max-w-2xl">
          <Invitations className="pt-4" />
          {error && !cards ? (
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
      if (result.ok && isFinished(status)) {
        toast(`${STATUS_LABEL[status]}로 옮겼어요.`, {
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

const IDEAS = ["팀 업무", "신제품 출시", "개인 할 일"];

function FirstSchedule() {
  const { user, invitations } = useSession();
  const create = useCreateSchedule();
  const router = useRouter();
  // 아직 보드를 연 적이 없는 사람이다. 이름을 적는 동안 보드 화면의 코드를 미리 받아 둔다.
  useEffect(() => router.prefetch("/s/new"), [router]);
  const [name, setName] = useState("");
  const submit = (value: string) => value.trim() && create(value.trim(), null);
  return (
    <div className="mx-auto flex min-h-full w-full max-w-md flex-col justify-center py-10">
      <h1 className="text-center text-2xl font-semibold tracking-tight text-balance">
        {invitations.length > 0 ? "초대가 도착했어요" : `${user.name}님, 반가워요`}
      </h1>
      <Invitations className="mt-6" />
      <p className={cx("text-center text-soft text-balance", invitations.length > 0 ? "mt-6" : "mt-2")}>
        {invitations.length > 0 ? "직접 새 일정을 만들 수도 있어요." : "첫 일정의 이름을 정하면 칸반 보드가 바로 열려요."}
      </p>
      <form
        className="mt-6 flex items-center gap-2 rounded-xl border border-line bg-raised p-1.5 pl-4 focus-within:border-ink"
        onSubmit={(e) => {
          e.preventDefault();
          submit(name);
        }}
      >
        <input
          autoFocus={invitations.length === 0}
          aria-label="일정 이름" placeholder="일정 이름" maxLength={60} autoComplete="off" enterKeyHint="go"
          value={name} onChange={(e) => setName(e.target.value)}
          className="h-10 min-w-0 flex-1 bg-transparent text-base"
        />
        <button disabled={!name.trim()} className="btn h-10 bg-ink text-paper hover:opacity-90">만들기</button>
      </form>
      <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5 text-xs text-soft">
        {IDEAS.map((idea) => (
          <button key={idea} className="h-8 rounded-full border border-line px-3 hover:border-ink hover:text-ink pointer-coarse:h-10" onClick={() => submit(idea)}>{idea}</button>
        ))}
      </div>
    </div>
  );
}
