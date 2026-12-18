"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { post } from "@/lib/client/data";

export function AcceptInvite({ token, name }: { token: string; name: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <div className="mt-8 flex flex-col gap-3">
      <button
        disabled={busy}
        className="btn h-11 bg-ink text-base text-paper hover:opacity-90"
        onClick={async () => {
          setBusy(true);
          try {
            const { scheduleId } = await post<{ scheduleId: string }>("/api/invites", { token });
            router.replace(`/s/${scheduleId}`);
          } catch (e) {
            setError((e as Error).message);
            setBusy(false);
          }
        }}
      >
        {name}(으)로 참여하기
      </button>
      {error && <p role="alert" className="text-gerbera">{error}</p>}
    </div>
  );
}
