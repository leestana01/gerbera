import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AcceptInvite, Join } from "@/components/accept-invite";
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
        <p className="mt-3 text-soft">만료되었거나 취소됐을 수 있어요. 초대 메일을 여러 번 받았다면 가장 최근 메일의 버튼을 눌러 주세요. 이미 참여했다면 일정 목록에 있어요.</p>
        <Link href="/" className="btn mt-8 h-11 bg-ink text-base text-paper">처음으로</Link>
      </>
    );
  }
  const query = `?next=${encodeURIComponent(`/invite/${token}`)}${invite.kind === "email" ? `&email=${encodeURIComponent(invite.email)}` : ""}`;
  const mine = invite.kind === "link" || invite.email.toLowerCase() === user?.email.toLowerCase();
  const direct = invite.kind === "email" ? mine : invite.mode === "open";
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">{invite.name}</h1>
      <p className="mt-2 text-soft">
        {invite.kind === "link"
          ? direct ? "이 일정에 초대받았어요." : "관리자가 승인하면 이 일정에 참여할 수 있어요."
          : <>{invite.inviterName ? `${invite.inviterName} 님이 ` : ""}<span className="text-ink">{invite.email}</span> 님을 {invite.role === "manager" ? "관리자" : "멤버"}로 초대했어요.</>}
      </p>
      {user ? (
        <AcceptInvite token={token} user={user} direct={direct} invited={mine ? null : invite.email} />
      ) : (
        <div className="mt-8 flex flex-col gap-2">
          {/* 초대 메일을 받은 사람에게는 이미 계정이 있는지 알려 주고 필요한 길만 보여 준다. */}
          {!(invite.kind === "email" && invite.hasAccount) && (
            <Join token={token} href={`/signup${query}`} className="btn h-11 bg-ink text-base text-paper">계정 만들고 참여하기</Join>
          )}
          <Join
            token={token} href={`/login${query}`}
            className={invite.kind === "email" && invite.hasAccount ? "btn h-11 bg-ink text-base text-paper" : "btn h-11 text-base text-soft hover:bg-hover"}
          >
            {invite.kind === "email" && invite.hasAccount ? "로그인하고 참여하기" : "이미 계정이 있어요"}
          </Join>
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
