import { cookies } from "next/headers";
import { destroySession, SESSION_COOKIE } from "@/lib/server/auth";
import { getDb } from "@/lib/server/db";
import { route } from "@/lib/server/http";
import { sessionToken } from "@/lib/server/session";

export const POST = route(async () => {
  const token = await sessionToken();
  if (token) await destroySession(await getDb(), token);
  (await cookies()).delete(SESSION_COOKIE);
  return Response.json({ ok: true });
});
