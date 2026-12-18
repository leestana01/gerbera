"use client";

import { useState } from "react";
import { mutate } from "swr";
import { post } from "@/lib/client/data";
import { toast } from "@/lib/client/toast";
import { useSession } from "./session";
import { Dialog } from "./ui";

export function AccountDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user } = useSession();
  const [changing, setChanging] = useState(false);
  const [error, setError] = useState("");

  async function save(form: FormData) {
    try {
      await post("/api/profile", Object.fromEntries(form));
      mutate((key) => typeof key === "string" && key.startsWith("/api/"));
      toast("저장했어요.");
      setChanging(false);
      setError("");
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="계정 설정">
      <form
        className="flex flex-col gap-4 px-5 pt-1 pb-5"
        onSubmit={(e) => {
          e.preventDefault();
          save(new FormData(e.currentTarget));
        }}
      >
        <p className="text-soft">아이디 <span className="text-ink">{user.username}</span></p>
        <label className="text-soft">
          이름
          <input name="name" required maxLength={30} defaultValue={user.name} autoComplete="name" className="field text-ink" />
        </label>
        {changing ? (
          <>
            <input type="hidden" name="username" autoComplete="username" value={user.username} />
            <label className="text-soft">
              현재 비밀번호
              <input name="currentPassword" type="password" required autoComplete="current-password" className="field text-ink" />
            </label>
            <label className="text-soft">
              새 비밀번호
              <input name="newPassword" type="password" required minLength={8} maxLength={200} autoComplete="new-password" placeholder="8자 이상" className="field text-ink" />
            </label>
          </>
        ) : (
          <button type="button" className="self-start text-soft underline-offset-4 hover:text-ink hover:underline" onClick={() => setChanging(true)}>
            비밀번호 바꾸기
          </button>
        )}
        {error && <p role="alert" className="text-gerbera">{error}</p>}
        <button className="btn self-end bg-ink text-paper hover:opacity-90">저장</button>
      </form>
    </Dialog>
  );
}
