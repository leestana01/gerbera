"use client";

import { usePathname } from "next/navigation";
import { Dialog as RDialog } from "radix-ui";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { guardUnload, subscribe, useBootstrap } from "@/lib/client/data";
import type { Bootstrap } from "@/lib/types";
import { AccountDialog } from "./account-dialog";
import { Finder } from "./finder";
import { Notices } from "./notices";
import { SessionContext } from "./session";
import { Sidebar } from "./sidebar";
import { cx, Toaster } from "./ui";

export function Shell({ initial, children }: { initial: Bootstrap; children: ReactNode }) {
  const { data = initial, error } = useBootstrap(initial);
  const pathname = usePathname();
  const [navOpen, setNavOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [finding, setFinding] = useState(false);
  const [account, setAccount] = useState(false);
  const [notices, setNotices] = useState(false);
  const session = useMemo(() => ({ ...data, openNav: () => setNavOpen(true) }), [data]);

  // 링크, 새 일정 만들기, 뒤로 가기 — 어떤 방식이든 화면이 바뀌면 메뉴를 닫는다.
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setNavOpen(false);
  }

  const signedOut = error?.status === 401;
  useEffect(() => {
    if (signedOut) {
      const here = window.location.pathname + window.location.search;
      window.location.replace(here === "/" ? "/login" : `/login?next=${encodeURIComponent(here)}`);
    }
  }, [signedOut]);

  useEffect(() => subscribe(), []);
  useEffect(() => guardUnload(), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      if (e.code === "KeyK") {
        e.preventDefault();
        setFinding((v) => !v);
      } else if (e.code === "Backslash") {
        e.preventDefault();
        setCollapsed((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const sidebar = (
    <Sidebar
      onFind={() => {
        setNavOpen(false);
        setFinding(true);
      }}
      onNotices={() => {
        setNavOpen(false);
        setNotices(true);
      }}
      onAccount={() => {
        setNavOpen(false);
        setAccount(true);
      }}
    />
  );

  return (
    <SessionContext value={session}>
      <div className="flex h-dvh">
        <div className={cx("w-56 flex-none border-r border-line bg-side max-md:hidden", collapsed && "md:hidden")}>{sidebar}</div>
        <RDialog.Root open={navOpen} onOpenChange={setNavOpen}>
          <RDialog.Portal>
            <RDialog.Overlay className="fixed inset-0 z-40 animate-fade bg-black/25 md:hidden dark:bg-black/50" />
            <RDialog.Content
              aria-describedby={undefined}
              className="fixed inset-y-0 left-0 z-40 w-72 max-w-[82vw] animate-fade bg-side pt-[env(safe-area-inset-top)] md:hidden"
            >
              <RDialog.Title className="sr-only">메뉴</RDialog.Title>
              <div className="h-full" onClick={(e) => (e.target as HTMLElement).closest("a") && setNavOpen(false)}>{sidebar}</div>
            </RDialog.Content>
          </RDialog.Portal>
        </RDialog.Root>
        <main className="flex min-w-0 flex-1 flex-col pt-[env(safe-area-inset-top)]">{children}</main>
      </div>
      <Finder open={finding} onClose={() => setFinding(false)} />
      <Notices open={notices} onClose={() => setNotices(false)} />
      <AccountDialog open={account} onClose={() => setAccount(false)} />
      <Toaster />
    </SessionContext>
  );
}
