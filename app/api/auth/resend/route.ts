import { z } from "zod";
import { rateLimit, renewCode } from "@/lib/server/auth";
import { getDb } from "@/lib/server/db";
import { ticket } from "@/lib/server/fields";
import { clientIp, readJson, route } from "@/lib/server/http";
import { sendAlreadyJoined, sendCode } from "@/lib/server/mail";

export const POST = route(async (request) => {
  const input = await readJson(request, z.object({ ticket }));
  rateLimit(`resend:${clientIp(request)}`, 20, 60 * 60 * 1000);
  rateLimit(`resend:${input.ticket}`, 5, 60 * 60 * 1000);
  const { code, email, taken } = await renewCode(await getDb(), input.ticket);
  rateLimit(`mail:${email}`, 6, 60 * 60 * 1000);
  await (taken ? sendAlreadyJoined(email) : sendCode(email, code));
  return Response.json({ ok: true });
});
