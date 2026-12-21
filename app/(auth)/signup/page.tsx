import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SignupForm } from "@/components/auth-forms";
import { safeNext } from "@/lib/next-path";
import { kakaoReady } from "@/lib/server/kakao";
import { currentUser } from "@/lib/server/session";

export const metadata: Metadata = { title: "계정 만들기" };

async function Guest({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  if (await currentUser()) redirect(safeNext((await searchParams).next));
  return <SignupForm kakao={kakaoReady()} />;
}

export default function Page({ searchParams }: PageProps<"/signup">) {
  return (
    <Suspense>
      <Guest searchParams={searchParams} />
    </Suspense>
  );
}
