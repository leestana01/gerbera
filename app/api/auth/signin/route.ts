import { z } from "zod";
import { rateLimit, signIn } from "@/lib/server/auth";
import { getDb } from "@/lib/server/db";
import { email, password } from "@/lib/server/fields";
import { clientIp, readJson, route } from "@/lib/server/http";
import { claimHeldKakao, startSession } from "@/lib/server/session";

const schema = z.object({ email, password, remember: z.boolean() });

export const POST = route(async (request) => {
  const input = await readJson(request, schema);
  rateLimit(`signin:${clientIp(request)}`, 30, 10 * 60 * 1000);
  rateLimit(`signin:${clientIp(request)}:${input.email}`, 8, 10 * 60 * 1000);
  const user = await signIn(await getDb(), input.email, input.password);
  await startSession(user.id, input.remember);
  return Response.json({ ok: true, kakao: await claimHeldKakao(user) });
});
