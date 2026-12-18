"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useBoard } from "@/lib/client/data";
import type { Board as BoardData } from "@/lib/types";
import { Board } from "./board";
import { CardPanel } from "./card-panel";
import { Header } from "./header";
import { Dots } from "./icons";
import { ScheduleDialog } from "./schedule-dialog";
import { pathOf, useSession } from "./session";
import { Avatars, cx } from "./ui";

/** 카드는 주소(?card=)로 열린다. 뒤로 가기로 닫히고, 링크로 공유할 수 있다. */
let pushed = false;

function openCard(id: string | null) {
  const url = id ? `${window.location.pathname}?card=${id}` : window.location.pathname;
  const isOpen = new URLSearchParams(window.location.search).has("card");
  if (id && !isOpen) {
    window.history.pushState(null, "", url);
    pushed = true;
  } else if (!id && isOpen && pushed) {
    pushed = false;
    window.history.back();
  } else window.history.replaceState(null, "", url);
}

export function BoardView() {
  const { id } = useParams<{ id: string }>();
  const { data: board, error, mutate } = useBoard(id);

  if (error && (!board || error.status === 404)) {
    return (
      <>
        <Header><span /></Header>
        <div className="px-6 pt-10 max-md:px-4">
          <p className="text-soft">{error.status === 404 ? "이 일정은 없거나, 볼 수 있는 권한이 없어요." : error.message}</p>
          {error.status === 404 ? (
            <Link href="/" className="mt-3 inline-block underline underline-offset-4">내 작업으로</Link>
          ) : (
            <button className="mt-3 underline underline-offset-4" onClick={() => mutate()}>다시 시도</button>
          )}
        </div>
      </>
    );
  }
  if (!board) return <Header><span /></Header>;
  return <Loaded key={id} board={board} />;
}

function Loaded({ board }: { board: BoardData }) {
  const { schedules, user } = useSession();
  const [mineOnly, setMineOnly] = useState(false);
  const [settings, setSettings] = useState(false);
  const cardId = useSearchParams().get("card");
  const selected = board.cards.find((c) => c.id === cardId);
  const parents = pathOf(schedules, board.id).slice(0, -1);
  const close = useCallback(() => openCard(null), []);

  useEffect(() => {
    document.title = `${board.name} · Gerbera`;
  }, [board.name]);

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <Header>
          <div className="flex min-w-0 flex-1 items-baseline gap-1.5">
            {parents.map((p) => (
              <span key={p.id} className="flex min-w-0 flex-initial gap-1.5 text-soft max-md:hidden">
                <Link href={`/s/${p.id}`} className="truncate hover:text-ink">{p.name}</Link>
                <span className="text-faint">/</span>
              </span>
            ))}
            <h1 className="truncate font-semibold">{board.name}</h1>
          </div>
          <button
            aria-pressed={mineOnly}
            onClick={() => setMineOnly((v) => !v)}
            className={cx("h-7 flex-none rounded-md px-2 pointer-coarse:h-9", mineOnly ? "bg-ink text-paper" : "text-soft hover:bg-hover hover:text-ink")}
          >
            내 카드
          </button>
          <button
            onClick={() => setSettings(true)}
            aria-label={`멤버 ${board.members.length}명과 일정 설정`}
            title="멤버와 설정"
            className="flex h-7 flex-none items-center gap-2 rounded-md px-1.5 text-soft hover:bg-hover hover:text-ink pointer-coarse:h-9"
          >
            <span className="max-sm:hidden"><Avatars users={board.members} max={4} /></span>
            <Dots />
          </button>
        </Header>
        <Board board={board} only={mineOnly ? user.id : null} selectedId={selected?.id ?? null} onOpen={openCard} />
      </div>
      {selected && <CardPanel key={selected.id} board={board} card={selected} onOpen={openCard} onClose={close} />}
      <ScheduleDialog board={board} open={settings} onClose={() => setSettings(false)} />
    </div>
  );
}
