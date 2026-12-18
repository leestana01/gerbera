"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import { post } from "@/lib/client/data";
import { setPendingSignup, usePendingSignup } from "@/lib/client/pending-signup";
import { CodeForm, EmailField, ErrorText, Field, NewPasswordFields, PasswordField, text, useSubmit } from "./form";
import { safeNext } from "@/lib/next-path";
import { cx } from "./ui";

const useNext = () => safeNext(useSearchParams().get("next"));
/** 초대 메일에서 왔다면 초대받은 이메일이 채워져 있다. */
const useEmailHint = () => useSearchParams().get("email") ?? "";
const withNext = (path: string, next: string, email = "") => {
  const query = new URLSearchParams({ ...(next !== "/" && { next }), ...(email && { email }) }).toString();
  return query ? `${path}?${query}` : path;
};
// 이전 사용자의 화면과 캐시가 남지 않도록 페이지를 새로 연다.
const enter = (path: string) => window.location.replace(path);

const Title = ({ children }: { children: ReactNode }) => <h1 className="text-2xl font-semibold tracking-tight">{children}</h1>;
const Submit = ({ busy, children }: { busy: boolean; children: ReactNode }) => (
  <button disabled={busy} className="btn mt-1 h-11 bg-ink text-base text-paper hover:opacity-90">{children}</button>
);
const TextLink = ({ href, children }: { href: string; children: ReactNode }) => (
  <Link href={href} className="font-medium text-ink underline-offset-4 hover:underline">{children}</Link>
);
const form = "flex flex-col gap-5";

export function LoginForm() {
  const next = useNext();
  const hint = useEmailHint();
  const { busy, error, onSubmit } = useSubmit(async (data) => {
    await post("/api/auth/signin", {
      email: text(data, "email"), password: text(data, "password"), remember: data.has("remember"),
    });
    enter(next);
    await new Promise(() => {}); // 화면이 넘어갈 때까지 버튼을 잠가 둔다.
  });
  return (
    <form onSubmit={onSubmit} className={form}>
      <Title>로그인</Title>
      <EmailField autoComplete="username" className="text-base" defaultValue={hint} />
      <PasswordField label="비밀번호" name="password" autoComplete="current-password" className="text-base" />
      <div className="flex items-center justify-between text-soft">
        <label className="flex items-center gap-2 pointer-coarse:min-h-9">
          <input type="checkbox" name="remember" defaultChecked className="size-4 accent-ink" /> 로그인 유지
        </label>
        <Link href="/forgot" className="underline-offset-4 hover:text-ink hover:underline">비밀번호를 잊었어요</Link>
      </div>
      <ErrorText>{error}</ErrorText>
      <Submit busy={busy}>{busy ? "로그인하는 중" : "로그인"}</Submit>
      <p className="text-center text-soft">처음이신가요? <TextLink href={withNext("/signup", next, hint)}>계정 만들기</TextLink></p>
    </form>
  );
}

export function SignupForm() {
  const next = useNext();
  const hint = useEmailHint();
  const pending = usePendingSignup();
  const { busy, error, onSubmit } = useSubmit(async (data) => {
    const email = text(data, "email").trim().toLowerCase();
    const { ticket } = await post<{ ticket: string }>("/api/auth/signup", {
      name: text(data, "name"), email, password: text(data, "password"),
    });
    setPendingSignup({ ticket, email });
  });
  return (
    <>
      {pending && (
        <div className={form}>
          <Title>이메일을 확인해 주세요</Title>
          <CodeForm
            key={pending.ticket}
            ticket={pending.ticket}
            email={pending.email}
            action="/api/auth/signup/verify"
            onBack={() => setPendingSignup(null)}
            onDone={() => {
              setPendingSignup(null);
              enter(next);
            }}
          />
        </div>
      )}
      {/* 이메일을 고치러 돌아왔을 때 적은 내용이 남아 있도록 숨기기만 한다. */}
      <form onSubmit={onSubmit} className={cx(form, pending && "hidden")}>
        <Title>계정 만들기</Title>
        <Field label="이름" name="name" required maxLength={30} autoComplete="name" pattern=".*\S.*" title="이름을 적어 주세요" placeholder="동료에게 보이는 이름" className="text-base" />
        <EmailField className="text-base" defaultValue={hint} hint={hint ? "초대받은 이메일이에요. 이 주소로 가입해야 바로 참여할 수 있어요" : "로그인과 비밀번호 찾기에 써요"} />
        <NewPasswordFields className="text-base" />
        <ErrorText>{error}</ErrorText>
        <Submit busy={busy}>{busy ? "메일 보내는 중" : "인증 메일 받기"}</Submit>
        <p className="text-center text-soft">이미 계정이 있나요? <TextLink href={withNext("/login", next, hint)}>로그인</TextLink></p>
      </form>
    </>
  );
}

export function ForgotForm() {
  const [sent, setSent] = useState("");
  const { busy, error, onSubmit } = useSubmit(async (data) => {
    const email = text(data, "email").trim().toLowerCase();
    await post("/api/auth/forgot", { email });
    setSent(email);
  });
  if (sent) {
    return (
      <div className={form}>
        <Title>메일을 확인해 주세요</Title>
        <p className="text-soft">
          <span className="font-medium text-ink">{sent}</span> 로 가입한 계정이 있다면 새 비밀번호를 정하는 링크를 보냈어요. 30분 동안 쓸 수 있어요.
        </p>
        <p className="text-soft">몇 분이 지나도 오지 않으면 스팸함을 살펴보거나, 다른 이메일로 가입하지 않았는지 확인해 주세요.</p>
        <button className="btn h-11 text-base text-soft hover:bg-hover" onClick={() => setSent("")}>다시 보내기</button>
        <p className="text-center text-soft"><TextLink href="/login">로그인으로</TextLink></p>
      </div>
    );
  }
  return (
    <form onSubmit={onSubmit} className={form}>
      <Title>비밀번호 다시 정하기</Title>
      <p className="text-soft">가입한 이메일로 링크를 보내 드릴게요.</p>
      <EmailField className="text-base" autoFocus />
      <ErrorText>{error}</ErrorText>
      <Submit busy={busy}>링크 받기</Submit>
      <p className="text-center text-soft"><TextLink href="/login">로그인으로</TextLink></p>
    </form>
  );
}

export function ResetForm({ token, email }: { token: string; email: string }) {
  const { busy, error, onSubmit } = useSubmit(async (data) => {
    await post("/api/auth/reset", { token, password: text(data, "password") });
    enter("/");
    await new Promise(() => {});
  });
  return (
    <form onSubmit={onSubmit} className={form}>
      <Title>새 비밀번호 정하기</Title>
      <p className="text-soft">{email} · 바꾸면 다른 기기에서는 로그아웃돼요.</p>
      {/* 비밀번호 관리자가 어느 계정인지 알 수 있게 한다. */}
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
      <NewPasswordFields label="새 비밀번호" className="text-base" />
      <ErrorText>{error}</ErrorText>
      <Submit busy={busy}>바꾸고 시작하기</Submit>
    </form>
  );
}
