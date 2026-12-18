import { after } from "next/server";
import { z } from "zod";
import { findByEmail, rateLimit, withinLimit } from "@/lib/server/auth";
import { getDb } from "@/lib/server/db";
import { bus } from "@/lib/server/events";
import { email } from "@/lib/server/fields";
import { readJson, route } from "@/lib/server/http";
import { sendAdded, sendInvite } from "@/lib/server/mail";
import { requireUser } from "@/lib/server/session";
import { audienceOf, getShare, inviteByEmail, markInviteMail } from "@/lib/server/store";
import type { InviteOutcome } from "@/lib/types";

type Context = { params: Promise<{ id: string }> };
const HOUR = 60 * 60 * 1000;

export const GET = route(async (_request, { params }: Context) => {
  const user = await requireUser();
  return Response.json(await getShare(await getDb(), user.id, (await params).id));
});

const schema = z.object({ emails: z.array(email).min(1).max(20), role: z.enum(["manager", "member"]) });

export const POST = route(async (request, { params }: Context) => {
  const user = await requireUser();
  const { id } = await params;
  const { emails, role } = await readJson(request, schema);
  rateLimit(`invite:${user.id}`, 60, HOUR);
  const db = await getDb();
  const { scheduleName, results } = await inviteByEmail(
    db, user, id, emails, role,
    // 한 사람에게 초대 메일이 쏟아지지 않게 한다. 인증 메일의 한도와는 따로 센다.
    (to) => withinLimit(`invite:${id}:${to}`, 3, HOUR) && withinLimit(`invite-mail:${to}`, 10, 24 * HOUR),
  );
  const announce = async () => bus().emit("change", { audience: await audienceOf(db, id), origin: null });
  await announce();
  // 이미 가입한 사람이 앱을 열어 두었다면 초대가 바로 보인다.
  const invited = await Promise.all(results.filter((r) => r.status === "invited").map((r) => findByEmail(db, r.email)));
  bus().emit("change", { audience: invited.flatMap((u) => u?.id ?? []), origin: null });

  // 화면은 메일 서버를 기다리지 않는다. 실패하면 목록에 표시되고 다시 보낼 수 있다.
  after(async () => {
    await Promise.all(results.map(async (r) => {
      if (r.status === "added") await sendAdded(r.email, user, scheduleName, id).catch(() => {});
      if (r.status !== "invited") return;
      const sent = await sendInvite(r.email, user, scheduleName, role, r.token!).then(() => true, () => false);
      await markInviteMail(db, r.inviteId!, sent ? "sent" : "failed");
    }));
    await announce();
  });
  return Response.json(results.map(({ email, status }): InviteOutcome => ({ email, status })));
});
