import { rateLimit } from "@/lib/server/auth";
import { getDb } from "@/lib/server/db";
import { announceJoin } from "@/lib/server/join";
import { route } from "@/lib/server/http";
import { requireUser } from "@/lib/server/session";
import { requestAccess } from "@/lib/server/store";

/** 볼 수 없는 일정에 참여를 요청한다. */
export const POST = route(async (_request, { params }: { params: Promise<{ id: string }> }) => {
  const user = await requireUser();
  rateLimit(`request:${user.id}`, 20, 60 * 60 * 1000);
  const db = await getDb();
  const result = await requestAccess(db, user, (await params).id);
  await announceJoin(db, user, result);
  return Response.json({ joined: result.joined });
});
