"use client";

import Link from "next/link";
import { useEffect } from "react";
import { mutate } from "swr";
import { BOOTSTRAP, NOTICES, post, useRemote } from "@/lib/client/data";
import { timeLabel } from "@/lib/client/date";
import type { Notice } from "@/lib/types";
import { Invitations } from "./invitations";
import { useSession } from "./session";
import { cx, Dialog } from "./ui";

const SAYS: Record<Notice["kind"], string> = {
  assigned: "담당자로 지정했어요",
  comment: "댓글을 남겼어요",
  delete_requested: "삭제를 요청했어요",
  restored: "삭제 요청을 되돌렸어요",
  deleted: "카드를 삭제했어요",
  added: "일정에 추가했어요",
  joined: "초대를 수락했어요",
  declined: "초대를 거절했어요",
  join_requested: "참여를 요청했어요",
  join_approved: "참여 요청을 승인했어요",
};

export function Notices({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="알림">
      <Invitations onJoin={onClose} className="flex-none px-5 pt-1 pb-2" />
      <List onClose={onClose} />
    </Dialog>
  );
}

function List({ onClose }: { onClose: () => void }) {
  const { data, error } = useRemote<Notice[]>(NOTICES);
  const { invitations } = useSession();
  const newest = data?.find((n) => n.unread)?.id;
  useEffect(() => {
    // 배지만 지우고, 이번에 새로 온 것이 무엇인지는 닫을 때까지 표시해 둔다.
    if (newest) post(NOTICES, { upTo: newest }).then(() => mutate(BOOTSTRAP), () => {});
  }, [newest]);

  if (!data) return <p className="px-5 pb-6 text-soft">{error ? error.message : "불러오는 중"}</p>;
  if (data.length === 0) {
    if (invitations.length > 0) return <div className="pb-3" />;
    return <p className="px-5 pb-6 text-soft">초대를 받거나, 담당자로 지정되거나, 맡은 카드에 댓글이 달리면 여기에 알려 드려요.</p>;
  }
  return (
    <ul className="scroll-quiet min-h-0 overflow-y-auto px-3 pb-4">
      {data.map((n) => {
        const body = (
          <>
            <span className={cx("mt-2 size-1.5 flex-none rounded-full", n.unread && "bg-gerbera")} role={n.unread ? "img" : undefined} aria-label={n.unread ? "새 알림" : undefined} />
            <span className="min-w-0 flex-1">
              <span className="text-soft"><span className="text-ink">{n.actorName ?? "탈퇴한 사용자"}</span> 님이 {SAYS[n.kind]}</span>
              <span className="block truncate font-medium">{n.cardTitle ?? n.scheduleName}</span>
              {n.text && <span className="line-clamp-2 text-soft">{n.text}</span>}
              <span className="text-xs text-faint">{n.cardId && `${n.scheduleName} · `}{timeLabel(n.createdAt)}</span>
            </span>
          </>
        );
        const row = "flex gap-2 rounded-md px-2 py-2.5";
        return (
          <li key={n.id}>
            {n.gone ? <div className={row}>{body}</div> : (
              <Link href={`/s/${n.scheduleId}${n.cardId ? `?card=${n.cardId}` : n.kind === "join_requested" ? "?share" : ""}`} onClick={onClose} className={cx(row, "hover:bg-hover")}>{body}</Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}
