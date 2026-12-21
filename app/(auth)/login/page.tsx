import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { LoginForm } from "@/components/auth-forms";
import { safeNext } from "@/lib/next-path";
import { kakaoReady } from "@/lib/server/kakao";
import { currentUser } from "@/lib/server/session";

export const metadata: Metadata = { title: "로그인" };

async function Guest({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  if (await currentUser()) redirect(safeNext((await searchParams).next));
  return <LoginForm kakao={kakaoReady()} />;
}

export default function Page({ searchParams }: PageProps<"/login">) {
  return (
    <Suspense>
      <Guest searchParams={searchParams} />
    </Suspense>
  );
}
