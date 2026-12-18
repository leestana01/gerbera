"use client";

import type { ReactNode } from "react";
import { Menu } from "./icons";
import { useSession } from "./session";

export function Header({ children }: { children: ReactNode }) {
  const { openNav } = useSession();
  return (
    <header className="flex h-13 flex-none items-center gap-2 px-6 max-md:px-3">
      <button className="icon-btn md:hidden" aria-label="메뉴 열기" onClick={openNav}><Menu /></button>
      {children}
    </header>
  );
}
