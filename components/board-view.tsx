"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { post, useBoard } from "@/lib/client/data";
import { toast } from "@/lib/client/toast";
import type { Board as BoardData } from "@/lib/types";
import { Board } from "./board";
import { CardPanel } from "./card-panel";
import { Header } from "./header";
import { Dots } from "./icons";
import { ScheduleDialog } from "./schedule-dialog";
import { pathOf, useSession } from "./session";
import { SharedCards } from "./shared-cards";
import { ShareDialog } from "./share-dialog";
import { Avatars, cx } from "./ui";

/** 카드는 주소(?card=)로 열린다. 뒤로 가기로 닫히고, 링크로 공유할 수 있다. */
let pushed = false;

function openCard(id: string | null) {
  const query = new URLSearchParams(window.location.search);
  const isOpen = query.has("card");
  query.delete("share");
  if (id) query.set("card", id);
  else query.delete("card");
  const url = `${window.location.pathname}${query.size ? `?${query}` : ""}`;
  if (id && !isOpen) {
    window.history.pushState(null, "", url);
    pushed = true;
  } else if (!id && isOpen && pushed) {
    pushed = false;
    window.history.back();
  } else window.history.replaceState(null, "", url);
}

/** 공유 완료 화면도 주소(?view=shared)로 열려, 뒤로 가기와 링크가 통한다. */
function showShared(on: boolean) {
  pushed = false;
  window.history.pushState(null, "", `${window.location.pathname}${on ? "?view=shared" : ""}`);
}

export function BoardView() {
  const { id } = useParams<{ id: string }>();
  const { data: board, error, mutate } = useBoard(id);

  if (error?.status === 404) return <NoAccess key={id} id={id} />;
  if (error && !board) {
    return (
      <>
        <Header><span /></Header>
        <div className="px-6 pt-10 max-md:px-4">
          <p className="text-soft">{error.message}</p>
          <button className="mt-3 underline underline-offset-4" onClick={() => mutate()}>다시 시도</button>
        </div>
      </>
    );
  }
  if (!board) return <Skeleton />;
  return <Loaded key={id} board={board} />;
}

/** 자리만 먼저 잡는다. 금방 끝나는 조회에는 보이지 않는다. */
function Skeleton() {
  return (
    <>
      <Header><span /></Header>
      <div aria-label="불러오는 중" role="status" className="flex min-h-0 flex-1 animate-late gap-3 overflow-hidden px-5 pt-1 pb-4 max-md:px-0 max-md:pb-0">
        {[3, 2, 1, 0].map((n) => (
          <div key={n} className="min-w-64 flex-1 rounded-xl bg-lane px-2 pt-10 max-md:min-w-full max-md:rounded-none max-md:px-3 max-md:pt-14">
            {Array.from({ length: n }, (_, i) => <div key={i} className="card mb-2 h-16 opacity-60" />)}
          </div>
        ))}
      </div>
    </>
  );
}

/** 링크는 받았지만 아직 멤버가 아닌 사람이 막다른 길에 서지 않게 한다. */
function NoAccess({ id }: { id: string }) {
  const { user } = useSession();
  const [state, setState] = useState<"idle" | "busy" | "sent">("idle");
  return (
    <>
      <Header><span /></Header>
      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center px-6 pb-[14dvh]">
        <h1 className="text-xl font-semibold tracking-tight">{state === "sent" ? "요청을 보냈어요" : "볼 수 있는 권한이 없어요"}</h1>
        <p className="mt-2 text-soft">
          {state === "sent"
            ? "관리자가 승인하면 알림과 메일로 알려 드려요."
            : <>일정이 삭제되었거나 아직 멤버가 아닐 수 있어요. 지금은 <span className="text-ink">{user.email}</span> 로 로그인했어요.</>}
        </p>
        <div className="mt-6 flex gap-2">
          {state !== "sent" && (
            <button
              disabled={state === "busy"}
              className="btn bg-ink text-paper hover:opacity-90"
              onClick={async () => {
                setState("busy");
                try {
                  await post(`/api/boards/${id}/request`);
                  setState("sent");
                } catch (e) {
                  toast((e as Error).message);
                  setState("idle");
                }
              }}
            >
              참여 요청하기
            </button>
          )}
          <Link href="/" className="btn border border-line hover:bg-hover">내 작업으로</Link>
        </div>
      </div>
    </>
  );
}

function Loaded({ board }: { board: BoardData }) {
  const { schedules, user } = useSession();
  const [mineOnly, setMineOnly] = useState(false);
  const [settings, setSettings] = useState(false);
  const params = useSearchParams();
  const cardId = params.get("card");
  const sharedView = params.get("view") === "shared";
  const sharedCount = board.cards.filter((c) => c.status === "shared" && (!mineOnly || c.assignees.includes(user.id))).length;
  // 참여 요청 메일·알림의 링크(?share)로 들어오면 공유 창이 열려 있다.
  const asked = params.has("share");
  const [shareOpen, setShareOpen] = useState(false);
  const sharing = shareOpen || asked;
  const selected = board.cards.find((c) => c.id === cardId);
  const parents = pathOf(schedules, board.id).slice(0, -1);
  const shown = { board, only: mineOnly ? user.id : null, selectedId: selected?.id ?? null, onOpen: openCard };
  const close = useCallback(() => openCard(null), []);

  useEffect(() => {
    document.title = `${board.name} · Gerbera`;
  }, [board.name]);

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <Header>
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            {parents.map((p) => (
              <span key={p.id} className="flex min-w-0 flex-initial gap-1.5 text-soft max-md:hidden">
                <Link href={`/s/${p.id}`} className="truncate hover:text-ink">{p.name}</Link>
                <span className="text-faint">/</span>
              </span>
            ))}
            <h1 className="truncate font-semibold">{board.name}</h1>
            <div role="group" aria-label="보기" className="ml-3 flex flex-none rounded-lg bg-lane p-0.5 max-md:hidden">
              {[false, true].map((on) => (
                <button
                  key={String(on)}
                  aria-pressed={sharedView === on}
                  onClick={() => sharedView !== on && showShared(on)}
                  className={cx("h-7 rounded-md px-2.5 pointer-coarse:h-9", sharedView === on ? "bg-raised font-medium shadow-[0_1px_2px_rgb(30_10_15/0.1)]" : "text-soft hover:text-ink")}
                >
                  {on ? "공유 완료" : "보드"}
                  {on && sharedCount > 0 && <span className="ml-1.5 text-xs font-normal text-faint tabular-nums">{sharedCount}</span>}
                </button>
              ))}
            </div>
          </div>
          <button
            aria-pressed={mineOnly}
            onClick={() => setMineOnly((v) => !v)}
            className={cx("h-7 flex-none rounded-md px-2 pointer-coarse:h-9", mineOnly ? "bg-ink text-paper" : "text-soft hover:bg-hover hover:text-ink")}
          >
            내 카드
          </button>
          <button
            onClick={() => setShareOpen(true)}
            aria-label={`공유, 멤버 ${board.members.length}명${board.requests ? `, 참여 요청 ${board.requests}개` : ""}`}
            className="relative flex h-8 flex-none items-center gap-2 rounded-md border border-line px-2.5 font-medium hover:bg-hover pointer-coarse:h-9"
          >
            <span className="max-sm:hidden"><Avatars users={board.members} max={4} /></span>
            공유
            {board.requests > 0 && <span className="grid h-4 min-w-4 place-items-center rounded-full bg-gerbera px-1 text-[10px] font-semibold text-paper tabular-nums">{board.requests}</span>}
          </button>
          <button onClick={() => setSettings(true)} aria-label="일정 설정" title="일정 설정" className="icon-btn"><Dots /></button>
        </Header>
        {sharedView ? (
          <SharedCards {...shown} onBack={() => showShared(false)} />
        ) : (
          <Board {...shown} onOpenShared={() => showShared(true)} />
        )}
      </div>
      {selected && <CardPanel key={selected.id} board={board} card={selected} onOpen={openCard} onClose={close} />}
      <ShareDialog
        board={board}
        open={sharing}
        onClose={() => {
          setShareOpen(false);
          if (asked) window.history.replaceState(null, "", window.location.pathname);
        }}
      />
      <ScheduleDialog board={board} open={settings} onClose={() => setSettings(false)} />
    </div>
  );
}
