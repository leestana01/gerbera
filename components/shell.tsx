"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { Dialog as RDialog } from "radix-ui";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { guardUnload, subscribe, useBootstrap } from "@/lib/client/data";
import { toast } from "@/lib/client/toast";
import type { Bootstrap } from "@/lib/types";
import { AccountDialog } from "./account-dialog";
import { Finder } from "./finder";
import { Notices } from "./notices";
import { SessionContext } from "./session";
import { Sidebar } from "./sidebar";
import { cx, Toaster } from "./ui";

const KAKAO_RESULT: Record<string, string> = {
  linked: "카카오 계정을 연결했어요. 다음부터 카카오로 로그인할 수 있어요.",
  taken: "이 카카오 계정은 다른 Gerbera 계정에 연결되어 있어요.",
  other: "이미 다른 카카오 계정이 연결되어 있어요. 연결을 끊고 다시 해 주세요.",
  cancelled: "카카오 연결을 취소했어요.",
  failed: "카카오 연결에 실패했어요. 잠시 후 다시 해 주세요.",
  expired: "시간이 지났어요. 다시 해 주세요.",
};

export function Shell({ initial, children }: { initial: Bootstrap; children: ReactNode }) {
  const { data = initial, error } = useBootstrap(initial);
  const pathname = usePathname();
  const params = useSearchParams();
  const [navOpen, setNavOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [finding, setFinding] = useState(false);
  // 카카오 연결에서 돌아왔다면 계정 설정을 열어 둔다.
  const [account, setAccount] = useState(() => params.has("account"));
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

  // 카카오에서 돌아오면 결과를 알리고 주소를 깨끗이 한다.
  useEffect(() => {
    const url = new URL(window.location.href);
    const kakao = url.searchParams.get("kakao");
    if (!kakao && !url.searchParams.has("account")) return;
    if (kakao && KAKAO_RESULT[kakao]) toast(KAKAO_RESULT[kakao]);
    url.searchParams.delete("kakao");
    url.searchParams.delete("account");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }, []);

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
