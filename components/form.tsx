"use client";

import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { post } from "@/lib/client/data";
import { Eye, EyeOff } from "./icons";
import { cx } from "./ui";

/** 제출 중에는 다시 누를 수 없고, 실패하면 이유를 버튼 바로 위에 보여 준다. */
export function useSubmit(run: (form: FormData) => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(form: FormData) {
    setBusy(true);
    setError("");
    try {
      await run(form);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }
  return {
    busy, error, setError,
    onSubmit: (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (!busy) submit(new FormData(e.currentTarget));
    },
  };
}

export const text = (form: FormData, key: string) => String(form.get(key) ?? "");

export const ErrorText = ({ children }: { children: ReactNode }) =>
  children ? <p role="alert" className="text-gerbera">{children}</p> : null;

export function Field({ label, hint, className, ...props }: ComponentProps<"input"> & { label: string; hint?: ReactNode }) {
  return (
    <label className="block text-soft">
      {label}
      <input {...props} className={cx("field text-ink", className)} />
      {hint && <span className="mt-1 block text-xs">{hint}</span>}
    </label>
  );
}

export const EmailField = (props: Partial<ComponentProps<typeof Field>>) => (
  <Field
    label="이메일" name="email" type="email" required maxLength={254} autoComplete="email" inputMode="email"
    autoCapitalize="none" spellCheck={false} {...props}
  />
);

export function PasswordField({ label, hint, className, shown, onShow, ...props }: ComponentProps<"input"> & {
  label: string;
  hint?: ReactNode;
  shown?: boolean;
  onShow?: (shown: boolean) => void;
}) {
  const [own, setOwn] = useState(false);
  const visible = shown ?? own;
  return (
    <div className="text-soft">
      <label className="block">
        {label}
        <span className="relative block">
          <input
            maxLength={200} required autoCapitalize="none" spellCheck={false}
            {...props}
            type={visible ? "text" : "password"}
            className={cx("field pr-10 text-ink", className)}
          />
        </span>
      </label>
      {/* 라벨 밖에 두어야 눈 모양을 눌러도 입력창 이름에 섞이지 않는다. */}
      <div className="relative">
        <button
          type="button"
          aria-label={visible ? "비밀번호 숨기기" : "비밀번호 보기"}
          aria-pressed={visible}
          onClick={() => (onShow ?? setOwn)(!visible)}
          className="icon-btn absolute! right-0 bottom-1.5 text-faint"
        >
          {visible ? <EyeOff /> : <Eye />}
        </button>
      </div>
      {hint && <p className="mt-1 text-xs" aria-live="polite">{hint}</p>}
    </div>
  );
}

/** 새 비밀번호와 확인. 두 칸이 다르면 제출되지 않고, 다 적은 뒤에만 알려 준다. */
export function NewPasswordFields({ label = "비밀번호", className }: { label?: string; className?: string }) {
  const [value, setValue] = useState("");
  const [again, setAgain] = useState("");
  const [shown, setShown] = useState(false);
  const confirm = useRef<HTMLDivElement>(null);
  const differs = again !== "" && again !== value;
  useEffect(() => {
    confirm.current?.querySelector("input")?.setCustomValidity(differs ? "비밀번호가 서로 달라요." : "");
  }, [differs]);
  const missing = 8 - value.length;
  const shared = { shown, onShow: setShown, autoComplete: "new-password", minLength: 8, className };
  return (
    <>
      <PasswordField
        {...shared} label={label} name="password" value={value} onChange={(e) => setValue(e.target.value)}
        hint={value === "" ? "8자 이상" : missing > 0 ? `${missing}자 더 필요해요` : "충분한 길이예요"}
      />
      <div ref={confirm}>
        <PasswordField
          {...shared} label={`${label} 확인`} name="confirm" value={again} onChange={(e) => setAgain(e.target.value)}
          aria-invalid={differs}
          hint={
            again === "" ? "한 번 더 적어 주세요"
              : !differs ? "일치해요"
                : value.startsWith(again) ? "한 번 더 적어 주세요"
                  : <span className="text-gerbera">비밀번호가 서로 달라요</span>
          }
        />
      </div>
    </>
  );
}

const RESEND_AFTER = 30;

/** 메일로 받은 여섯 자리. 다 적거나 붙여넣으면 바로 확인한다. */
export function CodeForm({ ticket, email, action, onDone, onBack, className }: {
  ticket: string;
  email: string;
  action: string;
  onDone: () => void;
  onBack: () => void;
  className?: string;
}) {
  const [code, setCode] = useState("");
  const [left, setLeft] = useState(RESEND_AFTER);
  const [note, setNote] = useState("");
  const { busy, error, setError, onSubmit } = useSubmit(async () => {
    try {
      await post(action, { ticket, code });
    } catch (e) {
      setCode("");
      throw e;
    }
    onDone();
  });
  useEffect(() => {
    if (left === 0) return;
    const timer = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(timer);
  }, [left]);

  async function resend() {
    setError("");
    setNote("");
    setLeft(RESEND_AFTER);
    try {
      await post("/api/auth/resend", { ticket });
      setNote("새 번호를 보냈어요. 이전 번호는 쓸 수 없어요.");
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <form onSubmit={onSubmit} className={cx("flex flex-col gap-5", className)}>
      <p className="text-soft"><span className="font-medium text-ink">{email}</span> 로 보낸 여섯 자리 번호를 적어 주세요.</p>
      <label className="block text-soft">
        인증 번호
        <input
          autoFocus required name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" title="숫자 여섯 자리"
          value={code} readOnly={busy}
          onChange={(e) => {
            const next = e.target.value.replace(/\D/g, "").slice(0, 6);
            setCode(next);
            const { form } = e.target;
            if (next.length === 6 && next !== code) setTimeout(() => form?.requestSubmit());
          }}
          className="field text-2xl font-semibold tracking-[0.3em] text-ink tabular-nums"
        />
      </label>
      <ErrorText>{error}</ErrorText>
      {note && !error && <p role="status" className="text-soft">{note}</p>}
      <button disabled={busy} className="btn h-11 bg-ink text-base text-paper hover:opacity-90">{busy ? "확인하는 중" : "확인"}</button>
      <p className="text-xs text-soft">메일이 보이지 않으면 스팸함도 확인해 주세요.</p>
      <div className="flex justify-between text-soft">
        <button type="button" className="hover:text-ink pointer-coarse:min-h-9" onClick={onBack}>이메일 고치기</button>
        <button type="button" disabled={left > 0} className="tabular-nums hover:text-ink pointer-coarse:min-h-9" onClick={resend}>
          {left > 0 ? `다시 받기 ${left}초` : "다시 받기"}
        </button>
      </div>
    </form>
  );
}
