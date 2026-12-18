import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AcceptInvite } from "@/components/accept-invite";
import { getDb } from "@/lib/server/db";
import { currentUser } from "@/lib/server/session";
import { peekInvite } from "@/lib/server/store";

export const metadata: Metadata = { title: "초대" };

async function Invite({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const user = await currentUser();
  const invite = await peekInvite(await getDb(), token);
  if (!invite) {
    return (
      <>
        <h1 className="text-2xl font-semibold tracking-tight">쓸 수 없는 초대 링크예요</h1>
        <p className="mt-3 text-soft">만료되었거나 새 링크로 바뀌었을 수 있어요. 일정 관리자에게 다시 요청해 주세요.</p>
        <Link href="/" className="btn mt-8 h-11 bg-ink text-base text-paper">처음으로</Link>
      </>
    );
  }
  const next = encodeURIComponent(`/invite/${token}`);
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">{invite.name}</h1>
      <p className="mt-2 text-soft">이 일정에 초대받았어요.</p>
      {user ? (
        <AcceptInvite token={token} name={user.name} />
      ) : (
        <div className="mt-8 flex flex-col gap-2">
          <Link href={`/signup?next=${next}`} className="btn h-11 bg-ink text-base text-paper">계정 만들고 참여하기</Link>
          <Link href={`/login?next=${next}`} className="btn h-11 text-base text-soft hover:bg-hover">이미 계정이 있어요</Link>
        </div>
      )}
    </>
  );
}

export default function Page({ params }: PageProps<"/invite/[token]">) {
  return (
    <Suspense>
      <Invite params={params} />
    </Suspense>
  );
}
