import type { Metadata } from "next";
import { io } from "next/cache";
import Link from "next/link";
import { Suspense } from "react";
import { ResetForm } from "@/components/auth-forms";
import { peekReset } from "@/lib/server/auth";
import { getDb } from "@/lib/server/db";

export const metadata: Metadata = { title: "새 비밀번호 정하기" };

async function Reset({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  await io();
  const user = await peekReset(await getDb(), token);
  if (user) return <ResetForm token={token} email={user.email} />;
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">쓸 수 없는 링크예요</h1>
      <p className="mt-3 text-soft">30분이 지났거나 이미 사용한 링크예요. 메일을 다시 받아 주세요.</p>
      <Link href="/forgot" className="btn mt-8 h-11 w-full bg-ink text-base text-paper">링크 다시 받기</Link>
    </>
  );
}

export default function Page({ params }: PageProps<"/reset/[token]">) {
  return (
    <Suspense>
      <Reset params={params} />
    </Suspense>
  );
}
