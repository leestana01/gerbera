import { z } from "zod";
import { rateLimit } from "@/lib/server/auth";
import { getDb } from "@/lib/server/db";
import { bus } from "@/lib/server/events";
import { readJson, route } from "@/lib/server/http";
import { announceJoin } from "@/lib/server/join";
import { requireUser } from "@/lib/server/session";
import { answerInvitation, audienceOf, redeemInvite } from "@/lib/server/store";

const schema = z.union([
  z.object({ token: z.string().max(100) }),
  z.object({ id: z.string().max(32), accept: z.boolean() }),
]);

/** 링크·메일의 token 으로 참여하거나, 앱 안에 도착한 초대(id)에 답한다. */
export const POST = route(async (request) => {
  const user = await requireUser();
  const input = await readJson(request, schema);
  rateLimit(`join:${user.id}`, 60, 60 * 60 * 1000);
  const db = await getDb();
  if ("token" in input) {
    const result = await redeemInvite(db, user, input.token);
    await announceJoin(db, user, result);
    return Response.json({ scheduleId: result.scheduleId, joined: result.joined });
  }
  const { scheduleId } = await answerInvitation(db, user, input.id, input.accept);
  bus().emit("change", { audience: await audienceOf(db, scheduleId), origin: null });
  return Response.json({ scheduleId, joined: input.accept });
});
