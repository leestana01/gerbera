"use client";

import { useState, type ReactNode } from "react";
import { mutate } from "swr";
import { BOOTSTRAP, post } from "@/lib/client/data";
import { toast } from "@/lib/client/toast";
import { CodeForm, EmailField, ErrorText, Field, NewPasswordFields, PasswordField, text, useSubmit } from "./form";
import { useSession } from "./session";
import { Dialog } from "./ui";

type View = "main" | "email" | "password" | "delete" | { ticket: string; email: string };

export function AccountDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="계정 설정">
      <div className="scroll-quiet min-h-0 overflow-y-auto px-5 pt-1 pb-5">
        <Body onClose={onClose} />
      </div>
    </Dialog>
  );
}

function Body({ onClose }: { onClose: () => void }) {
  const [view, setView] = useState<View>("main");
  const back = () => setView("main");
  const finish = (message: string) => {
    mutate((key) => typeof key === "string" && key.startsWith("/api/"));
    toast(message);
    back();
  };
  if (view === "email") return <EmailForm onBack={back} onSent={setView} />;
  if (view === "password") return <PasswordForm onBack={back} onDone={() => finish("비밀번호를 바꿨어요. 다른 기기에서는 로그아웃됐어요.")} />;
  if (view === "delete") return <DeleteForm onBack={back} />;
  if (typeof view === "object") {
    return (
      <CodeForm
        ticket={view.ticket} email={view.email} action="/api/profile/email/verify"
        onBack={() => setView("email")} onDone={() => finish("이메일을 바꿨어요. 다음부터 새 이메일로 로그인해 주세요.")}
      />
    );
  }
  return <Main onView={setView} onClose={onClose} />;
}

const link = "flex-none text-soft underline-offset-4 hover:text-ink hover:underline pointer-coarse:min-h-11";

function Main({ onView, onClose }: { onView: (view: View) => void; onClose: () => void }) {
  const { user } = useSession();
  const { busy, error, onSubmit } = useSubmit(async (form) => {
    await post("/api/profile", { name: text(form, "name") });
    mutate((key) => typeof key === "string" && key.startsWith("/api/"));
    await mutate(BOOTSTRAP);
    toast("저장했어요.");
    onClose();
  });
  return (
    <>
      <form onSubmit={onSubmit} className="flex flex-col gap-3">
        <div className="flex items-end gap-3">
          <div className="flex-1">
            <Field label="이름" name="name" required maxLength={30} pattern=".*\S.*" title="이름을 적어 주세요" defaultValue={user.name} autoComplete="name" />
          </div>
          <button disabled={busy} className="btn bg-ink text-paper hover:opacity-90">저장</button>
        </div>
        <ErrorText>{error}</ErrorText>
      </form>
      <div className="mt-5 flex min-h-10 items-center justify-between gap-3 border-b border-line">
        <span className="min-w-0 truncate"><span className="mr-3 text-soft">이메일</span>{user.email}</span>
        <button className={link} onClick={() => onView("email")}>바꾸기</button>
      </div>
      <div className="flex min-h-10 items-center justify-between gap-3 border-b border-line">
        <span className="text-soft">비밀번호</span>
        <button className={link} onClick={() => onView("password")}>바꾸기</button>
      </div>
      <button className="mt-5 text-soft hover:text-gerbera pointer-coarse:min-h-9" onClick={() => onView("delete")}>계정 삭제</button>
    </>
  );
}

function Actions({ onBack, busy, danger, children }: { onBack: () => void; busy: boolean; danger?: boolean; children: ReactNode }) {
  return (
    <div className="mt-1 flex justify-end gap-1">
      <button type="button" className="btn text-soft hover:bg-hover" onClick={onBack}>취소</button>
      <button disabled={busy} className={`btn text-paper hover:opacity-90 ${danger ? "bg-gerbera" : "bg-ink"}`}>{children}</button>
    </div>
  );
}

function EmailForm({ onBack, onSent }: { onBack: () => void; onSent: (next: { ticket: string; email: string }) => void }) {
  const { busy, error, onSubmit } = useSubmit(async (form) => {
    const email = text(form, "email").trim().toLowerCase();
    const { ticket } = await post<{ ticket: string }>("/api/profile/email", { email, current: text(form, "current") });
    onSent({ ticket, email });
  });
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <p className="text-soft">새 이메일로 인증 번호를 보내 드려요. 확인하기 전까지는 지금 이메일이 유지됩니다.</p>
      <EmailField label="새 이메일" autoFocus />
      <PasswordField label="현재 비밀번호" name="current" autoComplete="current-password" />
      <ErrorText>{error}</ErrorText>
      <Actions onBack={onBack} busy={busy}>인증 번호 받기</Actions>
    </form>
  );
}

function PasswordForm({ onBack, onDone }: { onBack: () => void; onDone: () => void }) {
  const { user } = useSession();
  const { busy, error, onSubmit } = useSubmit(async (form) => {
    await post("/api/profile/password", { current: text(form, "current"), password: text(form, "password") });
    onDone();
  });
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <input type="email" name="username" autoComplete="username" value={user.email} readOnly hidden />
      <PasswordField label="현재 비밀번호" name="current" autoComplete="current-password" autoFocus />
      <NewPasswordFields label="새 비밀번호" />
      <ErrorText>{error}</ErrorText>
      <Actions onBack={onBack} busy={busy}>비밀번호 바꾸기</Actions>
    </form>
  );
}

function DeleteForm({ onBack }: { onBack: () => void }) {
  const { busy, error, onSubmit } = useSubmit(async (form) => {
    await post("/api/profile/delete", { current: text(form, "current") });
    window.location.replace("/login");
    await new Promise(() => {});
  });
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <p className="text-soft">
        계정과 혼자 쓰던 일정이 바로 사라지고 되돌릴 수 없어요. 함께 쓰던 일정의 카드와 댓글은 동료들을 위해 이름 없이 남습니다.
      </p>
      <PasswordField label="현재 비밀번호" name="current" autoComplete="current-password" autoFocus />
      <ErrorText>{error}</ErrorText>
      <Actions onBack={onBack} busy={busy} danger>계정 삭제</Actions>
    </form>
  );
}
