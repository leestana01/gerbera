import { z } from "zod";
import { createSession, rateLimit, signUp } from "@/lib/server/auth";
import { getDb } from "@/lib/server/db";
import { clientIp, readJson, route } from "@/lib/server/http";
import { setSessionCookie } from "@/lib/server/session";

const schema = z.object({
  username: z.string().trim().regex(/^[a-zA-Z0-9._-]{3,30}$/),
  name: z.string().trim().min(1).max(30),
  password: z.string().min(8).max(200),
});

export const POST = route(async (request) => {
  rateLimit(`signup:${clientIp(request)}`, 10, 60 * 60 * 1000);
  const user = await signUp(getDb(), await readJson(request, schema));
  await setSessionCookie(createSession(getDb(), user.id));
  return Response.json({ ok: true });
});
