"use client";

import { toast } from "@/lib/client/toast";
import { SHARE_LIMIT, type Card } from "@/lib/types";
import { useAct } from "./session";
import { Dialog } from "./ui";

/** 지우고 나서 물러설 길을 준다. 묻는 창을 띄우는 것보다 빠르고, 실수에도 안전하다. */
export function useDeleteCard(scheduleId: string) {
  const act = useAct(scheduleId);
  return async (card: Pick<Card, "id">) => {
    const result = await act({ type: "card.delete", id: card.id });
    if (result.ok) {
      toast("카드를 삭제했어요.", { label: "되돌리기", run: () => act({ type: "card.undelete", id: card.id }) });
    }
  };
}

/** 공유 완료로 넘긴 카드는 보드에서 사라지므로, 잘못 눌렀을 때 돌아올 길을 함께 준다. */
export function useShareCards(scheduleId: string) {
  const act = useAct(scheduleId);
  const shareAll = async (ids: string[]) => {
    const batch = ids.slice(0, SHARE_LIMIT);
    const result = await act({ type: "card.share", scheduleId, ids: batch });
    if (result.ok) {
      toast(batch.length > 1 ? `카드 ${batch.length}개를 공유 완료로 옮겼어요.` : "공유 완료로 옮겼어요.", {
        label: "되돌리기",
        run: () => act({ type: "card.unshare", scheduleId, ids: batch }),
      });
    }
  };
  const share = async (card: Pick<Card, "id" | "status">) => {
    if (card.status === "done") return shareAll([card.id]);
    const result = await act({ type: "card.move", id: card.id, status: "shared", beforeId: null });
    if (!result.ok) return;
    const { status } = card;
    // 삭제 요청으로 되돌리면 관리자에게 알림이 다시 가므로 되돌리기를 두지 않는다.
    toast("공유 완료로 옮겼어요.", status === "delete_requested" ? undefined : {
      label: "되돌리기",
      run: () => act({ type: "card.move", id: card.id, status, beforeId: null }),
    });
  };
  return { share, shareAll };
}

export function RequestDelete({ card, scheduleId, onClose }: { card: Card | null; scheduleId: string; onClose: () => void }) {
  const act = useAct(scheduleId);
  return (
    <Dialog open={card !== null} onClose={onClose} title="삭제를 요청할까요?" className="max-w-sm">
      <form
        className="px-5 pb-4"
        onSubmit={(e) => {
          e.preventDefault();
          const reason = String(new FormData(e.currentTarget).get("reason")).trim();
          onClose();
          if (card) act({ type: "card.requestDelete", id: card.id, reason });
        }}
      >
        <p className="text-soft">일정 관리자에게 알리고, 관리자가 확인한 뒤 삭제하거나 되돌려요.</p>
        <input name="reason" autoFocus autoComplete="off" maxLength={200} aria-label="이유" placeholder="이유 (선택)" className="field mt-3" />
        <div className="mt-5 flex justify-end gap-1">
          <button type="button" className="btn text-soft hover:bg-hover" onClick={onClose}>취소</button>
          <button className="btn bg-ink text-paper hover:opacity-90">삭제 요청</button>
        </div>
      </form>
    </Dialog>
  );
}
