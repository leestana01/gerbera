"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { post, uid } from "@/lib/client/data";
import { toast } from "@/lib/client/toast";
import type { ScheduleNode } from "@/lib/types";
import { Bell, Chevron, Folder, FolderOpen, Inbox, Logo, Plus, Search } from "./icons";
import { pathOf, useAct, useSession } from "./session";
import { AddInput, Avatar, cx, MenuItem, Popup } from "./ui";

const row = "flex h-8 items-center gap-2 rounded-md px-2 pointer-coarse:h-11";

const Count = ({ n }: { n: number }) =>
  n > 0 ? <span className="text-xs text-faint tabular-nums" aria-label={`내 할 일 ${n}개`}>{n}</span> : null;

export function Sidebar({ onFind, onNotices, onAccount }: { onFind: () => void; onNotices: () => void; onAccount: () => void }) {
  const { user, schedules, unread } = useSession();
  const pathname = usePathname();
  const router = useRouter();
  const act = useAct(null);
  const currentId = pathname.startsWith("/s/") ? pathname.slice(3) : null;
  // 사용자가 직접 접거나 편 것만 기억하고, 나머지는 현재 위치까지 펼쳐 둔다.
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const [addingIn, setAddingIn] = useState<string | null>(null); // "root" 또는 상위 일정 id
  const ancestors = new Set(currentId ? pathOf(schedules, currentId).slice(0, -1).map((s) => s.id) : []);

  async function create(name: string, parentId: string | null) {
    const id = uid();
    setAddingIn(null);
    const result = await act({ type: "schedule.create", id, parentId, name });
    if (result.ok) router.push(`/s/${id}`);
  }

  const addRow = (parentId: string | null, depth: number) =>
    addingIn === (parentId ?? "root") && (
      <div className={row} style={{ paddingLeft: 8 + depth * 14 + 18 }}>
        <Folder className="flex-none text-faint" />
        <AddInput
          autoFocus
          aria-label="새 일정 이름"
          placeholder="일정 이름"
          maxLength={60}
          onAdd={(name) => create(name, parentId)}
          onBlur={() => setAddingIn(null)}
        />
      </div>
    );

  function renderTree(parentId: string | null, depth: number): ReactNode {
    return schedules
      .filter((s) => s.parentId === parentId)
      .map((s: ScheduleNode) => {
        const hasChildren = schedules.some((c) => c.parentId === s.id);
        const open = toggled[s.id] ?? (ancestors.has(s.id) || depth === 0);
        const active = s.id === currentId;
        return (
          <li key={s.id}>
            <div className={cx("group relative flex items-center rounded-md", active ? "bg-hover" : "hover:bg-hover")}>
              <button
                aria-label={open ? `${s.name} 접기` : `${s.name} 펼치기`}
                aria-expanded={open}
                onClick={() => setToggled((t) => ({ ...t, [s.id]: !open }))}
                className={cx("absolute z-1 grid h-full w-5 place-items-center text-faint hover:text-ink pointer-coarse:w-7", !hasChildren && "invisible")}
                style={{ left: 4 + depth * 14 }}
              >
                <Chevron width={12} height={12} className={cx("transition-transform", open && "rotate-90")} />
              </button>
              <Link
                href={`/s/${s.id}`}
                aria-current={active ? "page" : undefined}
                className={cx(row, "min-w-0 flex-1 pr-1", active && "font-medium")}
                style={{ paddingLeft: 8 + depth * 14 + 18 }}
              >
                {open && hasChildren ? <FolderOpen className="flex-none text-soft" /> : <Folder className="flex-none text-soft" />}
                <span className="truncate">{s.name}</span>
              </Link>
              <span className="pr-2 group-focus-within:hidden group-hover:hidden touch:block!"><Count n={s.mine} /></span>
              <button
                aria-label={`${s.name} 안에 하위 일정 만들기`}
                title="하위 일정 만들기"
                className="icon-btn mr-0.5 hidden group-focus-within:inline-grid group-hover:inline-grid touch:inline-grid"
                onClick={() => {
                  setToggled((t) => ({ ...t, [s.id]: true }));
                  setAddingIn(s.id);
                }}
              >
                <Plus width={14} height={14} />
              </button>
            </div>
            {(open || addingIn === s.id) && (
              <ul>
                {hasChildren && renderTree(s.id, depth + 1)}
                {addRow(s.id, depth + 1) && <li>{addRow(s.id, depth + 1)}</li>}
              </ul>
            )}
          </li>
        );
      });
  }

  return (
    <nav aria-label="일정" className="flex h-full flex-col">
      <div className="flex h-13 flex-none items-center gap-2 px-4 font-semibold tracking-tight">
        <Logo /> Gerbera
      </div>
      <div className="flex-none px-2">
        <Link href="/" className={cx(row, pathname === "/" ? "bg-hover font-medium" : "hover:bg-hover")}>
          <Inbox className="flex-none text-soft" />
          <span className="flex-1">내 작업</span>
          <Count n={schedules.reduce((sum, s) => sum + s.mine, 0)} />
        </Link>
        <button onClick={onNotices} className={cx(row, "w-full text-left hover:bg-hover")}>
          <Bell className="flex-none text-soft" />
          <span className="flex-1">알림</span>
          {unread > 0 && <span className="text-xs font-semibold text-gerbera tabular-nums" aria-label={`새 알림 ${unread}개`}>{unread > 99 ? "99+" : unread}</span>}
        </button>
        <button onClick={onFind} className={cx(row, "w-full text-left hover:bg-hover")}>
          <Search className="flex-none text-soft" />
          <span className="flex-1">찾기</span>
          <kbd className="font-sans text-xs text-faint touch:hidden">⌘K</kbd>
        </button>
      </div>
      <div className="mt-5 flex flex-none items-center justify-between pr-2.5 pl-4">
        <h2 className="text-xs text-faint">일정</h2>
        <button aria-label="새 일정 만들기" title="새 일정 만들기" className="icon-btn" onClick={() => setAddingIn("root")}>
          <Plus width={14} height={14} />
        </button>
      </div>
      <ul className="scroll-quiet min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {renderTree(null, 0)}
        {addRow(null, 0) && <li>{addRow(null, 0)}</li>}
        {schedules.length === 0 && addingIn !== "root" && (
          <li>
            <button className={cx(row, "w-full text-faint hover:bg-hover")} onClick={() => setAddingIn("root")}>첫 일정 만들기</button>
          </li>
        )}
      </ul>
      <div className="flex-none border-t border-line p-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]">
        <Popup
          trigger={
            <button className={cx(row, "w-full text-left hover:bg-hover data-[state=open]:bg-hover")}>
              <Avatar user={user} />
              <span className="truncate">{user.name}</span>
            </button>
          }
        >
          <MenuItem onSelect={onAccount}>계정 설정</MenuItem>
          <MenuItem
            onSelect={async () => {
              try {
                await post("/api/auth/signout");
                window.location.replace("/login");
              } catch (e) {
                toast((e as Error).message);
              }
            }}
          >
            로그아웃
          </MenuItem>
        </Popup>
      </div>
    </nav>
  );
}
