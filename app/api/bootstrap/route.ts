import { extendSession } from "@/lib/server/auth";
import { getDb } from "@/lib/server/db";
import { route } from "@/lib/server/http";
import { requireUser, sessionToken, setSessionCookie } from "@/lib/server/session";
import { bootstrap } from "@/lib/server/store";

export const GET = route(async () => {
  const user = await requireUser();
  const token = (await sessionToken())!;
  const db = await getDb();
  if (await extendSession(db, token)) await setSessionCookie(token);
  return Response.json(await bootstrap(db, user));
});
