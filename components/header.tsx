"use client";

import type { ReactNode } from "react";
import { Menu } from "./icons";
import { useSession } from "./session";

export function Header({ children }: { children: ReactNode }) {
  const { openNav, unread: cards, invitations } = useSession();
  const unread = cards + invitations.length;
  return (
    <header className="flex h-13 flex-none items-center gap-2 px-6 max-md:px-3">
      <button className="icon-btn md:hidden" aria-label={unread ? `메뉴 열기, 새 알림 ${unread}개` : "메뉴 열기"} onClick={openNav}>
        <Menu />
        {unread > 0 && <span className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-gerbera" />}
      </button>
      {children}
    </header>
  );
}
