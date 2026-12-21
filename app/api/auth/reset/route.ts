import { after } from "next/server";
import { z } from "zod";
import { finishReset, rateLimit } from "@/lib/server/auth";
import { getDb } from "@/lib/server/db";
import { newPassword } from "@/lib/server/fields";
import { clientIp, readJson, route } from "@/lib/server/http";
import { sendPasswordChanged } from "@/lib/server/mail";
import { claimHeldKakao, startSession } from "@/lib/server/session";

export const POST = route(async (request) => {
  const input = await readJson(request, z.object({ token: z.string().max(100), password: newPassword }));
  rateLimit(`reset:${clientIp(request)}`, 20, 60 * 60 * 1000);
  const user = await finishReset(await getDb(), input.token, input.password);
  await startSession(user.id);
  after(() => sendPasswordChanged(user.email).catch(() => {}));
  // 이메일로 받은 링크로 들어왔으니 그 이메일의 주인이다.
  return Response.json({ ok: true, kakao: await claimHeldKakao(user) });
});
