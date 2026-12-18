"use client";

import { useState } from "react";
import { mutate } from "swr";
import { timelineKey, uid, useRemote } from "@/lib/client/data";
import { timeLabel } from "@/lib/client/date";
import { STATUS_LABEL, type Activity, type Board, type Card, type Status } from "@/lib/types";
import { useAct, useSession } from "./session";
import { Avatar, Confirm, cx, isSubmitKey } from "./ui";

/** 쓰다 만 댓글은 카드를 닫았다 열어도 남아 있다. */
const drafts = new Map<string, string>();

function sentence({ kind, text }: Activity): string {
  switch (kind) {
    case "created": return "카드를 만들었어요";
    case "status": return `‘${STATUS_LABEL[text as Status]}’(으)로 옮겼어요`;
    case "assigned": return text ? `담당자를 ${text}(으)로 정했어요` : "담당자를 비웠어요";
    case "delete_requested": return text ? `삭제를 요청했어요: ${text}` : "삭제를 요청했어요";
    case "restored": return `삭제 요청을 되돌려 ‘${STATUS_LABEL[text as Status]}’(으)로 옮겼어요`;
    case "comment": return text ?? "";
  }
}

export function Timeline({ board, card }: { board: Board; card: Card }) {
  const { user } = useSession();
  const act = useAct(board.id);
  const key = timelineKey(card.id);
  const { data, error } = useRemote<Activity[]>(key);
  const [draft, setDraft] = useState(() => drafts.get(card.id) ?? "");
  const [removing, setRemoving] = useState<string | null>(null);

  const write = (value: string) => {
    setDraft(value);
    if (value) drafts.set(card.id, value);
    else drafts.delete(card.id);
  };

  async function send() {
    const text = draft.trim();
    if (!text) return;
    const id = uid();
    write("");
    const mine: Activity = { id, kind: "comment", text, userId: user.id, userName: user.name, createdAt: Date.now() };
    mutate<Activity[]>(key, (list) => list && [...list, mine], { revalidate: false });
    const result = await act({ type: "comment.create", id, cardId: card.id, text });
    if (!result.ok) {
      mutate<Activity[]>(key, (list) => list?.filter((a) => a.id !== id), { revalidate: false });
      // 실패한 글을 돌려준다. 그새 새로 쓰기 시작했다면 건드리지 않는다.
      if (!drafts.has(card.id)) write(text);
    }
  }

  return (
    <section className="mt-9 border-t border-line pt-4" aria-label="댓글과 활동">
      <h3 className="mb-2 text-xs text-faint">댓글과 활동</h3>
      {error && !data && <p className="py-2 text-soft">{error.message}</p>}
      <ol className="flex flex-col gap-2.5">
        {data?.map((a) => {
          const who = a.userName ?? "탈퇴한 사용자";
          if (a.kind !== "comment") {
            return (
              <li key={a.id} className="pl-7.5 text-xs text-faint">
                <span className="text-soft">{who}</span> 님이 {sentence(a)} · {timeLabel(a.createdAt)}
              </li>
            );
          }
          return (
            <li key={a.id} className="group flex gap-2.5">
              <Avatar user={{ id: a.userId ?? "0", name: who }} />
              <div className="min-w-0 flex-1">
                <p className="flex items-baseline gap-2">
                  <span className="font-medium">{who}</span>
                  <span className="text-xs text-faint">{timeLabel(a.createdAt)}</span>
                  {(a.userId === user.id || board.role === "manager") && (
                    <button
                      onClick={() => setRemoving(a.id)}
                      className="ml-auto text-xs text-faint opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 hover:text-ink touch:min-h-8 touch:opacity-100"
                    >
                      삭제
                    </button>
                  )}
                </p>
                <p className="whitespace-pre-wrap">{linkify(a.text ?? "")}</p>
              </div>
            </li>
          );
        })}
      </ol>
      <form
        className="mt-4 flex items-end gap-2 border-b border-line focus-within:border-ink"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <textarea
          aria-label="댓글"
          placeholder="댓글 남기기"
          rows={1}
          maxLength={2000}
          value={draft}
          onChange={(e) => write(e.target.value)}
          onKeyDown={(e) => {
            // 화면 자판에서는 Enter 가 줄바꿈이고, 버튼으로 보낸다.
            if (isSubmitKey(e) && !e.shiftKey && window.matchMedia("(hover: hover)").matches) {
              e.preventDefault();
              send();
            } else if (e.key === "Escape" && !e.nativeEvent.isComposing) {
              e.stopPropagation();
              e.currentTarget.blur();
            }
          }}
          className="max-h-48 min-w-0 flex-1 resize-none bg-transparent py-2 field-sizing-content"
        />
        <button disabled={!draft.trim()} className={cx("btn h-9 px-2", draft.trim() ? "text-ink" : "text-soft")}>남기기</button>
      </form>
      <Confirm
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title="댓글을 삭제할까요?"
        body="모두에게서 사라지고, 되돌릴 수 없어요."
        action="삭제"
        onConfirm={() => {
          mutate<Activity[]>(key, (list) => list?.filter((a) => a.id !== removing), { revalidate: false });
          act({ type: "comment.delete", id: removing! });
        }}
      />
    </section>
  );
}

const URL_PATTERN = /(https?:\/\/[^\s<>"']+[^\s<>"'.,)\]!?])/g;

export const linkify = (text: string) =>
  text.split(URL_PATTERN).map((part, i) =>
    i % 2 === 0 ? part : (
      <a key={i} href={part} target="_blank" rel="noreferrer" className="break-all underline underline-offset-2">{part}</a>
    ),
  );
