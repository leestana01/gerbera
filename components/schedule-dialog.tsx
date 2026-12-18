"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useRemote } from "@/lib/client/data";
import { toast } from "@/lib/client/toast";
import { timeLabel } from "@/lib/client/date";
import type { Board, InviteInfo, Member, Role, TrashedCard } from "@/lib/types";
import { Link as LinkIcon } from "./icons";
import { flatten, useAct, useSession } from "./session";
import { Avatar, Confirm, Dialog, Editable, MenuCheck, MenuItem, MenuLine, Popup } from "./ui";

const ROLE: Record<Role, string> = { manager: "관리자", member: "멤버" };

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

          <h3 className="mt-6 mb-1 text-xs text-faint">멤버 {board.members.length}</h3>
          <ul>
            {board.members.map((m) => (
              <li key={m.id} className="flex min-h-10 items-center gap-2.5">
                <Avatar user={m} size={24} />
                <span className="min-w-0 flex-1 truncate">{m.name} <span className="text-xs text-faint">{m.email}</span></span>
                <RoleControl member={m} editable={manager && !m.inherited && m.id !== user.id} board={board} />
              </li>
            ))}
          </ul>
          {manager && open && <Invite board={board} />}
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

function RoleControl({ member, editable, board }: { member: Member; editable: boolean; board: Board }) {
  const act = useAct(board.id);
  const [removing, setRemoving] = useState(false);
  if (!editable) {
    return <span className="text-soft" title={member.inherited ? "상위 일정에서 물려받은 권한" : undefined}>{ROLE[member.role]}{member.inherited && " · 상위"}</span>;
  }
  const setRole = (role: Role) => member.role !== role && act({ type: "member.role", scheduleId: board.id, userId: member.id, role });
  return (
    <>
    <Popup align="end" trigger={<button className="-mr-2 h-8 rounded-md px-2 text-soft hover:bg-hover hover:text-ink pointer-coarse:h-10">{ROLE[member.role]}</button>}>
      <MenuCheck checked={member.role === "manager"} onCheckedChange={() => setRole("manager")}>관리자</MenuCheck>
      <MenuCheck checked={member.role === "member"} onCheckedChange={() => setRole("member")}>멤버</MenuCheck>
      <MenuLine />
      <MenuItem danger onSelect={() => setRemoving(true)}>내보내기</MenuItem>
    </Popup>
    <Confirm
      open={removing}
      onClose={() => setRemoving(false)}
      title={`${member.name} 님을 내보낼까요?`}
      body="하위 일정에서도 함께 나가고, 맡고 있던 카드의 담당자에서 빠져요. 만든 카드와 댓글은 남습니다."
      action="내보내기"
      onConfirm={() => act({ type: "member.remove", scheduleId: board.id, userId: member.id })}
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

function Invite({ board }: { board: Board }) {
  const act = useAct(board.id);
  const { data: invite, mutate } = useRemote<InviteInfo>(`/api/boards/${board.id}/invite`);

  async function copy() {
    let current = invite;
    if (!current) {
      const result = await act<NonNullable<InviteInfo>>({ type: "invite.create", scheduleId: board.id });
      if (!result.ok) return;
      current = result.data;
      mutate(current, { revalidate: false });
    }
    const url = `${window.location.origin}/invite/${current.token}`;
    try {
      await navigator.clipboard.writeText(url);
      toast("초대 링크를 복사했어요. 7일 동안 쓸 수 있어요.");
    } catch {
      // Safari 는 비동기 작업 뒤의 복사를 막을 수 있다. 링크가 화면에 보이므로 직접 복사할 수 있다.
      toast("아래 링크를 길게 눌러 복사해 주세요.");
    }
  }

  return (
    <div className="mt-2">
      <div className="flex items-center gap-4">
        <button onClick={copy} className="flex min-h-9 items-center gap-2 font-medium pointer-coarse:min-h-11"><LinkIcon /> 초대 링크 복사</button>
        {invite && (
          <button
            className="text-soft hover:text-ink pointer-coarse:min-h-11"
            onClick={async () => {
              const result = await act({ type: "invite.revoke", scheduleId: board.id });
              if (result.ok) mutate(null, { revalidate: false });
            }}
          >
            링크 끄기
          </button>
        )}
      </div>
      {invite && (
        <input
          readOnly
          aria-label="초대 링크"
          value={`${window.location.origin}/invite/${invite.token}`}
          onFocus={(e) => e.currentTarget.select()}
          className="w-full bg-transparent text-xs text-soft"
        />
      )}
    </div>
  );
}
