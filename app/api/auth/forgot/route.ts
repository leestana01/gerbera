import { after } from "next/server";
import { z } from "zod";
import { rateLimit, startReset } from "@/lib/server/auth";
import { getDb } from "@/lib/server/db";
import { email } from "@/lib/server/fields";
import { clientIp, readJson, route } from "@/lib/server/http";
import { sendReset } from "@/lib/server/mail";

export const POST = route(async (request) => {
  const input = await readJson(request, z.object({ email }));
  rateLimit(`forgot:${clientIp(request)}`, 20, 60 * 60 * 1000);
  rateLimit(`mail:${input.email}`, 6, 60 * 60 * 1000);
  const db = await getDb();
  // 응답을 먼저 보내, 걸린 시간으로 가입 여부를 짐작할 수 없게 한다.
  after(async () => {
    const token = await startReset(db, input.email);
    if (token) await sendReset(input.email, token).catch(() => {});
  });
  return Response.json({ ok: true });
});
