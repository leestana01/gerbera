import { z } from "zod";
import { createSession, rateLimit, signIn } from "@/lib/server/auth";
import { getDb } from "@/lib/server/db";
import { clientIp, readJson, route } from "@/lib/server/http";
import { setSessionCookie } from "@/lib/server/session";

const schema = z.object({ username: z.string().trim().min(1).max(30), password: z.string().min(1).max(200) });

export const POST = route(async (request) => {
  const { username, password } = await readJson(request, schema);
  rateLimit(`signin:${clientIp(request)}`, 30, 10 * 60 * 1000);
  rateLimit(`signin:${clientIp(request)}:${username.toLowerCase()}`, 8, 10 * 60 * 1000);
  const user = await signIn(getDb(), username, password);
  await setSessionCookie(createSession(getDb(), user.id));
  return Response.json({ ok: true });
});
