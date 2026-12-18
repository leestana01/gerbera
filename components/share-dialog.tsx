"use client";

import { useMemo, useState, type FormEvent } from "react";
import { mutate } from "swr";
import { boardKey, post, shareKey, useRemote } from "@/lib/client/data";
import { toast } from "@/lib/client/toast";
import type { Board, InviteOutcome, LinkMode, Member, PendingInvite, Role, ShareInfo, User } from "@/lib/types";
import { Link as LinkIcon, Mail } from "./icons";
import { useAct, useSession } from "./session";
import { Avatar, Confirm, cx, Dialog, isSubmitKey, MenuCheck, MenuItem, MenuLine, Popup } from "./ui";

const ROLE: Record<Role, string> = { manager: "관리자", member: "멤버" };
const quiet = "h-8 flex-none rounded-md px-2 text-soft hover:bg-hover hover:text-ink pointer-coarse:h-10";

export function ShareDialog({ board, open, onClose }: { board: Board; open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title={`‘${board.name}’ 공유`} className="max-w-lg">
      <Content board={board} />
    </Dialog>
  );
}

function Content({ board }: { board: Board }) {
  const { user } = useSession();
  const manager = board.role === "manager";
  const { data: share, error } = useRemote<ShareInfo>(manager ? shareKey(board.id) : null);
  return (
    <>
      <div className="scroll-quiet min-h-0 overflow-y-auto px-5 pb-4">
        {manager ? <InviteForm board={board} people={share?.people ?? []} /> : (
          <p className="pb-2 text-soft">새 멤버 초대는 이 일정의 관리자만 할 수 있어요.</p>
        )}
        {error && !share && <p role="alert" className="mt-3 text-gerbera">{error.message}</p>}
        {share && share.requests.length > 0 && <Requests board={board} users={share.requests} />}
        <h3 className="mt-5 mb-1 text-xs text-soft">멤버 {board.members.length}</h3>
        <ul>
          {board.members.map((m) => (
            <Person key={m.id} user={m} note={m.id === user.id ? "나" : undefined}>
              <RoleControl member={m} editable={manager && !m.inherited && m.id !== user.id} board={board} />
            </Person>
          ))}
          {share?.invites.map((i) => <Pending key={i.id} invite={i} board={board} />)}
        </ul>
      </div>
      {share && <LinkAccess board={board} link={share.link} />}
    </>
  );
}

function Person({ user, note, children }: { user: User; note?: string; children: React.ReactNode }) {
  return (
    <li className="flex min-h-12 items-center gap-3">
      <Avatar user={user} size={28} />
      <span className="min-w-0 flex-1 leading-snug">
        <span className="block truncate">{user.name}{note && <span className="text-faint"> ({note})</span>}</span>
        <span className="block truncate text-xs text-soft">{user.email}</span>
      </span>
      {children}
    </li>
  );
}

/* ── 초대 ───────────────────────────────────────────────────────────── */

const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
/** 메일 앱에서 복사한 "이름 <주소>, …" 형식도 받아들인다. */
const split = (text: string) =>
  text.split(/[,;\n]+/).flatMap((part) => part.match(/<([^<>]+)>/)?.[1] ?? part.trim().split(/\s+/)).map((e) => e.trim().toLowerCase()).filter(Boolean);

function InviteForm({ board, people }: { board: Board; people: User[] }) {
  const [picked, setPicked] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [role, setRole] = useState<Role>("member");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [focused, setFocused] = useState(false);
  const [at, setAt] = useState(-1);

  const query = draft.trim().toLowerCase();
  const matches = useMemo(
    () => people.filter((p) => !picked.includes(p.email) && (!query || p.name.toLowerCase().includes(query) || p.email.includes(query))).slice(0, 5),
    [people, picked, query],
  );
  const suggesting = focused && matches.length > 0;

  /** 올바른 주소는 칩으로 옮기고, 아닌 것은 고칠 수 있게 입력창에 남긴다. 모두 올바르면 전체 목록을 돌려준다. */
  function take(text: string): string[] | null {
    const found = split(text);
    const bad = found.filter((e) => !EMAIL.test(e));
    const all = [...new Set([...picked, ...found.filter((e) => EMAIL.test(e))])];
    if (all.length > 20) {
      setError("한 번에 20명까지 초대할 수 있어요.");
      return null;
    }
    setPicked(all);
    setDraft(bad.join(", "));
    setAt(-1);
    setError(bad.length ? `이메일 주소를 확인해 주세요: ${bad.join(", ")}` : "");
    return bad.length ? null : all;
  }
  const pick = (email: string) => {
    setPicked((list) => [...list, email]);
    setDraft("");
    setAt(-1);
    setError("");
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const emails = take(draft);
    if (!emails) return;
    if (emails.length === 0) return setError("초대할 사람의 이메일을 적어 주세요.");
    setBusy(true);
    try {
      const outcome = await post<InviteOutcome[]>(`/api/boards/${board.id}/share`, { emails, role });
      setPicked([]);
      toast(summary(outcome));
      const limited = outcome.filter((o) => o.status === "limited").map((o) => o.email);
      if (limited.length) setError(`방금 여러 번 보낸 주소예요. 한 시간 뒤에 다시 보내 주세요: ${limited.join(", ")}`);
      mutate(shareKey(board.id));
      mutate(boardKey(board.id));
    } catch (failure) {
      setError((failure as Error).message);
    }
    setBusy(false);
  }

  return (
    <form onSubmit={submit} className="pt-1">
      <div className="flex items-start gap-2">
        <div className="relative min-w-0 flex-1">
          <label className="flex min-h-10 cursor-text flex-wrap items-center gap-1 rounded-lg border border-line px-2 py-1 focus-within:border-ink">
            {picked.map((email) => (
              <span key={email} className="flex max-w-full items-center rounded-md bg-hover pl-2 text-xs">
                <span className="truncate">{people.find((p) => p.email === email)?.name ?? email}</span>
                <button type="button" aria-label={`${email} 빼기`} className="px-1.5 py-1 text-soft hover:text-ink pointer-coarse:py-2" onClick={() => setPicked((l) => l.filter((x) => x !== email))}>×</button>
              </span>
            ))}
            <input
              autoFocus
              aria-label="초대할 사람"
              role="combobox"
              aria-expanded={suggesting}
              aria-controls="invite-people"
              aria-activedescendant={at >= 0 ? `invite-${at}` : undefined}
              aria-invalid={error !== ""}
              type="text" inputMode="email" autoComplete="off" autoCapitalize="none" spellCheck={false} enterKeyHint="send"
              placeholder={picked.length ? "" : people.length ? "이름 또는 이메일" : "이메일 주소"}
              value={draft}
              onFocus={() => setFocused(true)}
              onBlur={() => {
                setFocused(false);
                if (query.includes("@")) take(draft);
              }}
              onChange={(e) => {
                const { value } = e.target;
                setError("");
                setAt(-1);
                // 쉼표를 찍거나 여러 개를 붙여 넣으면 바로 나눈다.
                if (/[,;\n]/.test(value) && value.includes("@")) take(value);
                else setDraft(value);
              }}
              onKeyDown={(e) => {
                if (isSubmitKey(e)) {
                  const choice = at >= 0 ? matches[at] : query && !query.includes("@") ? matches[0] : undefined;
                  if (!choice) return; // 폼 제출
                  e.preventDefault();
                  pick(choice.email);
                } else if (e.key === "Backspace" && draft === "") setPicked((l) => l.slice(0, -1));
                else if (suggesting && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
                  e.preventDefault();
                  setAt((i) => (i + (e.key === "ArrowDown" ? 1 : i < 0 ? 0 : -1) + matches.length) % matches.length);
                }
              }}
              className="min-w-32 flex-1 bg-transparent py-1 focus:outline-none"
            />
          </label>
          {suggesting && (
            <ul id="invite-people" role="listbox" aria-label="함께 일하는 사람" className="absolute inset-x-0 top-full z-10 mt-1 rounded-lg border border-line bg-raised p-1 shadow-[0_8px_30px_rgb(0_0_0/0.12)]">
              {matches.map((p, i) => (
                <li
                  key={p.id} id={`invite-${i}`} role="option" aria-selected={i === at}
                  // 입력창의 초점이 먼저 사라지지 않게 한다.
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => pick(p.email)}
                  className={cx("flex min-h-9 cursor-pointer items-center gap-2 rounded-md px-2 hover:bg-hover pointer-coarse:min-h-11", i === at && "bg-hover")}
                >
                  <Avatar user={p} />
                  <span className="truncate">{p.name} <span className="text-xs text-soft">{p.email}</span></span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <Popup align="end" trigger={<button type="button" aria-label={`초대할 권한: ${ROLE[role]}`} className={cx(quiet, "my-1 text-ink")}>{ROLE[role]} ▾</button>}>
          <MenuCheck checked={role === "member"} onCheckedChange={() => setRole("member")}>멤버<span className="text-xs text-soft">카드를 만들고 고쳐요</span></MenuCheck>
          <MenuCheck checked={role === "manager"} onCheckedChange={() => setRole("manager")}>관리자<span className="text-xs text-soft">초대와 삭제도 해요</span></MenuCheck>
        </Popup>
        <button disabled={busy} className="btn h-10 bg-ink text-paper hover:opacity-90 pointer-coarse:h-10">{busy ? "초대하는 중" : "초대"}</button>
      </div>
      {error ? <p role="alert" className="mt-2 text-gerbera">{error}</p> : (
        <p className="mt-2 text-xs text-soft">초대 메일을 보내 드려요. 아직 가입하지 않은 사람도 초대할 수 있어요.</p>
      )}
    </form>
  );
}

function summary(outcome: InviteOutcome[]): string {
  const count = (status: InviteOutcome["status"]) => outcome.filter((o) => o.status === status).length;
  const parts = [
    count("invited") && `${count("invited")}명에게 초대 메일을 보내요`,
    count("added") && `${count("added")}명을 바로 추가했어요`,
    count("already") && `${count("already")}명은 이미 멤버예요`,
    count("limited") && `${count("limited")}명은 잠시 후에 보낼 수 있어요`,
  ];
  return parts.filter(Boolean).join(" · ");
}

function Pending({ invite, board }: { invite: PendingInvite; board: Board }) {
  const act = useAct(board.id);
  const [busy, setBusy] = useState(false);
  const state = invite.expired ? "초대가 만료됐어요" : invite.mail === "failed" ? "메일을 보내지 못했어요" : invite.mail === "sending" ? "메일 보내는 중" : "수락을 기다리는 중";
  async function resend() {
    setBusy(true);
    try {
      const [result] = await post<InviteOutcome[]>(`/api/boards/${board.id}/share`, { emails: [invite.email], role: invite.role });
      toast(result.status === "limited" ? "방금 여러 번 보냈어요. 한 시간 뒤에 다시 보내 주세요." : "초대 메일을 다시 보내요.");
      mutate(shareKey(board.id));
    } catch (e) {
      toast((e as Error).message);
    }
    setBusy(false);
  }
  return (
    <li className="flex min-h-12 items-center gap-3">
      <span className="grid size-7 flex-none place-items-center rounded-full border border-dashed border-faint text-soft"><Mail width={14} height={14} /></span>
      <span className="min-w-0 flex-1 leading-snug">
        <span className="block truncate">{invite.email}</span>
        <span className={cx("block text-xs", invite.expired || invite.mail === "failed" ? "text-gerbera" : "text-soft")}>{state}</span>
      </span>
      <Popup align="end" trigger={<button className={cx(quiet, "-mr-2")} aria-label={`${invite.email} 초대, ${ROLE[invite.role]}`}>{ROLE[invite.role]}</button>}>
        <MenuItem disabled={busy} onSelect={resend}>초대 메일 다시 보내기</MenuItem>
        <MenuLine />
        <MenuItem danger onSelect={() => act({ type: "invite.cancel", scheduleId: board.id, id: invite.id })}>초대 취소</MenuItem>
      </Popup>
    </li>
  );
}

/* ── 참여 요청 ──────────────────────────────────────────────────────── */

function Requests({ board, users }: { board: Board; users: User[] }) {
  const act = useAct(board.id);
  return (
    <section className="mt-5 rounded-lg bg-lane px-3 pt-3 pb-1">
      <h3 className="text-xs font-semibold text-gerbera">참여 요청 {users.length}</h3>
      <ul>
        {users.map((u) => (
          <Person key={u.id} user={u}>
            <button className={quiet} aria-label={`${u.name} 거절`} onClick={() => act({ type: "request.deny", scheduleId: board.id, userId: u.id })}>거절</button>
            <button className="h-8 flex-none rounded-md bg-ink px-3 font-medium text-paper hover:opacity-90 pointer-coarse:h-10" aria-label={`${u.name} 승인`} onClick={() => act({ type: "request.approve", scheduleId: board.id, userId: u.id })}>승인</button>
          </Person>
        ))}
      </ul>
    </section>
  );
}

/* ── 멤버 권한 ──────────────────────────────────────────────────────── */

function RoleControl({ member, editable, board }: { member: Member; editable: boolean; board: Board }) {
  const act = useAct(board.id);
  const [removing, setRemoving] = useState(false);
  if (!editable) {
    return <span className="text-soft" title={member.inherited ? "상위 일정에서 물려받은 권한" : undefined}>{ROLE[member.role]}{member.inherited && " · 상위"}</span>;
  }
  const setRole = (role: Role) => member.role !== role && act({ type: "member.role", scheduleId: board.id, userId: member.id, role });
  return (
    <>
    <Popup align="end" trigger={<button className="-mr-2 h-8 rounded-md px-2 text-soft hover:bg-hover hover:text-ink pointer-coarse:h-10">{ROLE[member.role]}</button>}>
      <MenuCheck checked={member.role === "manager"} onCheckedChange={() => setRole("manager")}>관리자</MenuCheck>
      <MenuCheck checked={member.role === "member"} onCheckedChange={() => setRole("member")}>멤버</MenuCheck>
      <MenuLine />
      <MenuItem danger onSelect={() => setRemoving(true)}>내보내기</MenuItem>
    </Popup>
    <Confirm
      open={removing}
      onClose={() => setRemoving(false)}
      title={`${member.name} 님을 내보낼까요?`}
      body="하위 일정에서도 함께 나가고, 맡고 있던 카드의 담당자에서 빠져요. 만든 카드와 댓글은 남습니다."
      action="내보내기"
      onConfirm={() => act({ type: "member.remove", scheduleId: board.id, userId: member.id })}
    />
    </>
  );
}

/* ── 링크 ───────────────────────────────────────────────────────────── */

const MODES: Record<LinkMode | "off", { label: string; hint: string }> = {
  off: { label: "초대한 사람만", hint: "링크가 있어도 들어올 수 없어요." },
  approve: { label: "링크로 요청, 관리자 승인", hint: "링크를 받은 사람이 요청하면 관리자가 승인해요." },
  open: { label: "링크가 있으면 누구나", hint: "링크가 전달되면 모르는 사람도 바로 멤버가 돼요." },
};

function LinkAccess({ board, link }: { board: Board; link: ShareInfo["link"] }) {
  const act = useAct(board.id);
  const [resetting, setResetting] = useState(false);
  const mode = link?.mode ?? "off";
  const url = link ? `${window.location.origin}/invite/${link.token}` : `${window.location.origin}/s/${board.id}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      toast(link ? "공유 링크를 복사했어요." : "링크를 복사했어요. 멤버만 열 수 있어요.");
    } catch {
      window.prompt("아래 링크를 복사해 주세요.", url);
    }
  }

  return (
    <div className="flex-none border-t border-line px-5 py-4">
      <div className="flex items-center gap-2">
        <label className="min-w-0 flex-1">
          <span className="block text-xs text-soft">링크로 들어오기</span>
          <select
            value={mode}
            onChange={(e) => act({ type: "link.set", scheduleId: board.id, mode: e.target.value as LinkMode | "off" })}
            className="-ml-1 h-8 max-w-full bg-raised font-medium pointer-coarse:h-10"
          >
            {(["off", "approve", "open"] as const).map((m) => <option key={m} value={m}>{MODES[m].label}</option>)}
          </select>
        </label>
        <button onClick={copy} className="btn flex-none border border-line hover:bg-hover"><LinkIcon /> 링크 복사</button>
      </div>
      <p className={cx("mt-1 text-xs", mode === "open" ? "text-gerbera" : "text-soft")}>
        {MODES[mode].hint}
        {link && <button className="ml-2 underline underline-offset-4 hover:text-ink pointer-coarse:py-2" onClick={() => setResetting(true)}>새 링크로 바꾸기</button>}
      </p>
      <Confirm
        open={resetting}
        onClose={() => setResetting(false)}
        title="새 링크로 바꿀까요?"
        body="지금까지 보낸 링크는 더 이상 쓸 수 없어요. 이미 들어온 멤버는 그대로예요."
        action="새 링크로 바꾸기"
        onConfirm={() => act({ type: "link.reset", scheduleId: board.id })}
      />
    </div>
  );
}
