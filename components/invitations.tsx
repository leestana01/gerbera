"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { mutate } from "swr";
import { BOOTSTRAP, post } from "@/lib/client/data";
import { toast } from "@/lib/client/toast";
import type { Invitation } from "@/lib/types";
import { useSession } from "./session";

/** 나에게 온 초대. 메일을 놓쳤거나 링크 없이 가입했어도 여기에서 답할 수 있다. */
export function Invitations({ onJoin, className }: { onJoin?: () => void; className?: string }) {
  const { invitations } = useSession();
  if (invitations.length === 0) return null;
  return (
    <ul aria-label="받은 초대" className={className}>
      {invitations.map((i) => <Row key={i.id} invitation={i} onJoin={onJoin} />)}
    </ul>
  );
}

function Row({ invitation: { id, scheduleName, inviterName, role }, onJoin }: { invitation: Invitation; onJoin?: () => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function answer(accept: boolean) {
    setBusy(true);
    try {
      const { scheduleId } = await post<{ scheduleId: string }>("/api/invites", { id, accept });
      await mutate(BOOTSTRAP);
      if (accept) {
        onJoin?.();
        router.push(`/s/${scheduleId}`);
      }
    } catch (e) {
      toast((e as Error).message);
      mutate(BOOTSTRAP); // 그사이 취소된 초대라면 목록에서 사라진다.
      setBusy(false);
    }
  }
  return (
    <li className="mb-2 flex items-center gap-2 rounded-lg border border-line px-4 py-3">
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{scheduleName}</span>
        <span className="block text-xs text-soft">{inviterName ? `${inviterName} 님이 ` : ""}{role === "manager" ? "관리자" : "멤버"}로 초대했어요</span>
      </span>
      <button disabled={busy} className="btn px-2.5 text-soft hover:bg-hover" onClick={() => answer(false)}>거절</button>
      <button disabled={busy} className="btn bg-ink text-paper hover:opacity-90" onClick={() => answer(true)}>참여</button>
    </li>
  );
}
