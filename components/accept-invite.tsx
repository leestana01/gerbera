"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ComponentProps } from "react";
import { post } from "@/lib/client/data";
import type { User } from "@/lib/types";
import { ErrorText } from "./form";

const KEY = "gerbera.join";

/** 여기에서 '참여하기' 를 누르고 가입·로그인하러 갔다면, 돌아와서 한 번 더 누르지 않아도 된다. */
export const Join = ({ token, ...props }: ComponentProps<typeof Link> & { token: string }) => (
  <Link {...props} onClick={() => sessionStorage.setItem(KEY, token)} />
);

export function AcceptInvite({ token, user, direct, invited }: {
  token: string;
  user: User;
  /** 승인 없이 바로 들어갈 수 있는지 */
  direct: boolean;
  /** 초대가 다른 이메일로 온 것이면 그 주소 */
  invited: string | null;
}) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "busy" | "waiting">("idle");
  const [error, setError] = useState("");
  const started = useRef(false);

  const join = useCallback(async () => {
    setState("busy");
    setError("");
    try {
      const { scheduleId, joined } = await post<{ scheduleId: string; joined: boolean }>("/api/invites", { token });
      if (joined) router.replace(`/s/${scheduleId}`);
      else setState("waiting");
    } catch (e) {
      setError((e as Error).message);
      setState("idle");
    }
  }, [token, router]);

  useEffect(() => {
    if (started.current || sessionStorage.getItem(KEY) !== token) return;
    started.current = true;
    sessionStorage.removeItem(KEY);
    // 다른 계정으로 로그인했다면 무엇이 다른지 먼저 보여 준다.
    if (!invited) queueMicrotask(join);
  }, [token, invited, join]);

  if (state === "waiting") {
    return (
      <div className="mt-8" role="status">
        <p className="font-medium">참여를 요청했어요</p>
        <p className="mt-1 text-soft">관리자가 승인하면 알림과 메일({user.email})로 알려 드려요. 이 창은 닫아도 돼요.</p>
        <Link href="/" className="btn mt-6 h-11 w-full border border-line text-base hover:bg-hover">내 작업으로</Link>
      </div>
    );
  }
  return (
    <div className="mt-8 flex flex-col gap-3">
      {invited && <p className="text-soft">지금은 다른 계정(<span className="text-ink">{user.email}</span>)으로 로그인되어 있어요.</p>}
      {invited && (
        <button
          className="btn h-11 bg-ink text-base text-paper hover:opacity-90"
          onClick={async () => {
            try {
              await post("/api/auth/signout");
              window.location.reload();
            } catch (e) {
              setError((e as Error).message);
            }
          }}
        >
          초대받은 계정으로 바꾸기
        </button>
      )}
      <button
        disabled={state === "busy"}
        className={invited ? "btn h-11 text-base text-soft hover:bg-hover" : "btn h-11 bg-ink text-base text-paper hover:opacity-90"}
        onClick={join}
      >
        {state === "busy" ? "참여하는 중" : invited ? "이 계정으로 참여 요청하기" : direct ? "참여하기" : "참여 요청하기"}
      </button>
      {!invited && <p className="text-center text-xs text-soft">{user.name} · {user.email}</p>}
      <ErrorText>{error}</ErrorText>
    </div>
  );
}
