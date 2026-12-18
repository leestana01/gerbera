"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { post } from "@/lib/client/data";

const COPY = {
  login: { title: "로그인", action: "로그인", other: "/signup", ask: "처음이신가요?", otherLabel: "계정 만들기" },
  signup: { title: "계정 만들기", action: "시작하기", other: "/login", ask: "이미 계정이 있나요?", otherLabel: "로그인" },
};

/** 우리 사이트 안의 경로만 허용한다. */
const safeNext = (next: string | null) => (next && /^\/(?![/\\])/.test(next) ? next : "/");

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const copy = COPY[mode];
  const next = safeNext(useSearchParams().get("next"));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(form: FormData) {
    setBusy(true);
    setError("");
    try {
      await post(mode === "login" ? "/api/auth/signin" : "/api/auth/signup", Object.fromEntries(form));
      // 이전 사용자의 화면과 캐시가 남지 않도록 페이지를 새로 연다.
      window.location.replace(next);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit(new FormData(e.currentTarget));
      }}
      className="flex flex-col gap-5"
    >
      <h1 className="text-2xl font-semibold tracking-tight">{copy.title}</h1>
      {mode === "signup" && (
        <label className="text-soft">
          이름
          <input name="name" required maxLength={30} autoComplete="name" placeholder="동료에게 보이는 이름" className="field text-base text-ink" />
        </label>
      )}
      <label className="text-soft">
        아이디
        <input
          name="username" required minLength={mode === "signup" ? 3 : undefined} maxLength={30}
          pattern={mode === "signup" ? "[a-zA-Z0-9._\\-]+" : undefined}
          title="영문, 숫자, . _ - 로 3자 이상"
          autoComplete="username" autoCapitalize="none" spellCheck={false}
          placeholder={mode === "signup" ? "영문·숫자 3자 이상" : undefined}
          className="field text-base text-ink"
        />
      </label>
      <label className="text-soft">
        비밀번호
        <input
          name="password" type="password" required minLength={mode === "signup" ? 8 : undefined} maxLength={200}
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          placeholder={mode === "signup" ? "8자 이상" : undefined}
          className="field text-base text-ink"
        />
      </label>
      {error && <p role="alert" className="text-gerbera">{error}</p>}
      <button disabled={busy} className="btn mt-1 h-11 bg-ink text-base text-paper hover:opacity-90">{copy.action}</button>
      <p className="text-center text-soft">
        {copy.ask}{" "}
        <Link href={`${copy.other}${next === "/" ? "" : `?next=${encodeURIComponent(next)}`}`} className="font-medium text-ink underline-offset-4 hover:underline">
          {copy.otherLabel}
        </Link>
      </p>
    </form>
  );
}
