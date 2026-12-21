"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import { post } from "@/lib/client/data";
import { setPendingSignup, usePendingSignup } from "@/lib/client/pending-signup";
import { CodeForm, EmailField, ErrorText, Field, NewPasswordFields, PasswordField, text, useSubmit } from "./form";
import { safeNext } from "@/lib/next-path";
import { KakaoSymbol } from "./icons";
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

/** 카카오 로그인 버튼 가이드: 노란 바탕, 검은 심볼, 85% 검은 글자 */
function KakaoButton({ next, children }: { next: string; children: ReactNode }) {
  return (
    <a
      href={withQuery("/api/auth/kakao", { ...(next !== "/" && { next }) })}
      className="btn h-11 gap-2 bg-[#FEE500] text-base text-black/85 hover:brightness-95"
    >
      <KakaoSymbol /> {children}
    </a>
  );
}

const withQuery = (path: string, query: Record<string, string>) => {
  const q = new URLSearchParams(query).toString();
  return q ? `${path}?${q}` : path;
};

const Or = () => (
  <div className="flex items-center gap-3 text-xs text-faint" aria-hidden>
    <span className="h-px flex-1 bg-line" />또는<span className="h-px flex-1 bg-line" />
  </div>
);

/** 카카오에서 돌아왔을 때 무슨 일이 있었는지 */
function KakaoNotice({ next }: { next: string }) {
  const params = useSearchParams();
  const kakao = params.get("kakao");
  const email = params.get("email");
  if (!kakao) return null;
  if (kakao === "email") {
    return (
      <div className="flex flex-col gap-2 rounded-lg bg-lane px-3.5 py-3 text-soft" role="status">
        <p>카카오에서 확인된 이메일을 받지 못했어요. 이메일 제공에 동의해야 가입할 수 있어요.</p>
        <a className="w-fit font-medium text-ink underline underline-offset-4" href={withQuery("/api/auth/kakao", { ask: "email", ...(next !== "/" && { next }) })}>
          이메일 제공에 동의하고 다시 하기
        </a>
      </div>
    );
  }
  const message: Record<string, ReactNode> = {
    existing: <>
      <span className="font-medium text-ink">{email}</span> 로 가입한 계정이 있어요. 그 계정으로 로그인하면 카카오 계정이 함께 연결돼요.
    </>,
    cancelled: "카카오 로그인을 취소했어요.",
    expired: "시간이 지났어요. 처음부터 다시 해 주세요.",
    failed: "카카오 로그인에 실패했어요. 잠시 후 다시 해 주세요.",
  };
  return message[kakao] ? <p className="rounded-lg bg-lane px-3.5 py-3 text-soft" role="status">{message[kakao]}</p> : null;
}

/** 로그인하면서 미뤄 둔 카카오 연결을 마쳤다면 들어간 화면에서 알린다. */
const after = (next: string, kakao: string | null | undefined) => (kakao ? withQuery(next, { kakao }) : next);

export function LoginForm({ kakao }: { kakao: boolean }) {
  const next = useNext();
  const hint = useEmailHint();
  const linking = useSearchParams().get("kakao") === "existing";
  const { busy, error, onSubmit } = useSubmit(async (data) => {
    const result = await post<{ kakao: string | null }>("/api/auth/signin", {
      email: text(data, "email"), password: text(data, "password"), remember: data.has("remember"),
    });
    enter(after(next, result.kakao));
    await new Promise(() => {}); // 화면이 넘어갈 때까지 버튼을 잠가 둔다.
  });
  return (
    <form onSubmit={onSubmit} className={form}>
      <Title>로그인</Title>
      <KakaoNotice next={next} />
      {/* 기존 계정에 연결하려고 돌아왔다면 비밀번호 로그인만 보인다. */}
      {kakao && !linking && <><KakaoButton next={next}>카카오 로그인</KakaoButton><Or /></>}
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

export function SignupForm({ kakao }: { kakao: boolean }) {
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
        {kakao && <><KakaoButton next={next}>카카오로 시작하기</KakaoButton><Or /></>}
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
    const result = await post<{ kakao: string | null }>("/api/auth/reset", { token, password: text(data, "password") });
    enter(after("/", result.kakao));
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
