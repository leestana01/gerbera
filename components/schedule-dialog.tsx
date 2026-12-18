"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useRemote } from "@/lib/client/data";
import { timeLabel } from "@/lib/client/date";
import type { Board, TrashedCard } from "@/lib/types";
import { flatten, useAct, useSession } from "./session";
import { Confirm, Dialog, Editable } from "./ui";

export function ScheduleDialog({ board, open, onClose }: { board: Board; open: boolean; onClose: () => void }) {
  const { schedules, user } = useSession();
  const act = useAct(board.id);
  const router = useRouter();
  const [confirm, setConfirm] = useState<"delete" | "leave" | null>(null);
  const manager = board.role === "manager";
  const tree = flatten(schedules);
  const below = new Set([board.id]);
  for (const s of tree) if (s.parentId && below.has(s.parentId)) below.add(s.id);
  const parent = schedules.find((s) => s.id === board.id)?.parentId ?? null;
  const canMove = manager && (!parent || schedules.find((s) => s.id === parent)?.role === "manager");
  const me = board.members.find((m) => m.id === user.id);

  async function leaveWith(op: Parameters<typeof act>[0]) {
    const result = await act(op);
    if (result.ok) router.replace("/");
  }

  return (
    <>
      <Dialog open={open} onClose={onClose} title="일정 설정">
        <div className="scroll-quiet min-h-0 overflow-y-auto px-5 pb-5">
          <div className="flex items-baseline border-b border-line py-2">
            <span className="w-16 flex-none text-soft">이름</span>
            {manager ? (
              <Editable aria-label="일정 이름" value={board.name} maxLength={60} onCommit={(name) => act({ type: "schedule.rename", id: board.id, name })} />
            ) : board.name}
          </div>
          {canMove && (
            <label className="flex items-baseline border-b border-line py-2">
              <span className="w-16 flex-none text-soft">위치</span>
              <select
                value={parent ?? ""}
                onChange={(e) => act({ type: "schedule.move", id: board.id, parentId: e.target.value || null })}
                className="-ml-1 min-w-0 flex-1 bg-raised"
              >
                <option value="">맨 위</option>
                {tree.filter((s) => !below.has(s.id)).map((s) => (
                  <option key={s.id} value={s.id}>{"\u00a0\u00a0".repeat(s.depth)}{s.name}</option>
                ))}
              </select>
            </label>
          )}

          {manager && open && <Trash board={board} />}

          <div className="mt-6 flex gap-4 border-t border-line pt-4 text-soft">
            {me && !me.inherited && (
              <button className="hover:text-ink pointer-coarse:min-h-9" onClick={() => setConfirm("leave")}>일정에서 나가기</button>
            )}
            {manager && <button className="text-gerbera pointer-coarse:min-h-9" onClick={() => setConfirm("delete")}>일정 삭제</button>}
          </div>
        </div>
      </Dialog>
      <Confirm
        open={confirm === "delete"}
        onClose={() => setConfirm(null)}
        title={`‘${board.name}’ 일정을 삭제할까요?`}
        body={<>카드 {board.cards.length}개{below.size > 1 && <>와 하위 일정 {below.size - 1}개(안의 카드 포함)</>}가 모두 사라지고, 되돌릴 수 없어요.</>}
        action="일정 삭제"
        typeToConfirm={board.cards.length > 0 || below.size > 1 ? board.name : undefined}
        onConfirm={() => leaveWith({ type: "schedule.delete", id: board.id })}
      />
      <Confirm
        open={confirm === "leave"}
        onClose={() => setConfirm(null)}
        title="이 일정에서 나갈까요?"
        body="하위 일정에서도 함께 나가고, 맡고 있던 카드의 담당자에서 빠져요."
        action="나가기"
        onConfirm={() => leaveWith({ type: "member.remove", scheduleId: board.id, userId: user.id })}
      />
    </>
  );
}

/** 지운 지 30일이 안 된 카드. 없으면 자리를 차지하지 않는다. */
function Trash({ board }: { board: Board }) {
  const act = useAct(board.id);
  const { data } = useRemote<TrashedCard[]>(`/api/boards/${board.id}/trash`);
  if (!data?.length) return null;
  return (
    <details className="mt-5">
      <summary className="cursor-pointer text-soft hover:text-ink pointer-coarse:min-h-9">삭제된 카드 {data.length}</summary>
      <p className="mt-1 text-xs text-faint">30일이 지나면 완전히 사라져요.</p>
      <ul className="mt-1">
        {data.map((c) => (
          <li key={c.id} className="flex min-h-9 items-center gap-3">
            <span className="min-w-0 flex-1 truncate">{c.title}</span>
            <span className="flex-none text-xs text-faint">{timeLabel(c.deletedAt)}</span>
            <button className="flex-none text-soft hover:text-ink pointer-coarse:min-h-11" onClick={() => act({ type: "card.undelete", id: c.id })}>되돌리기</button>
          </li>
        ))}
      </ul>
    </details>
  );
}
