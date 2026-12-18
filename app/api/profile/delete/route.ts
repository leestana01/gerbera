import { cookies } from "next/headers";
import { z } from "zod";
import { confirmPassword, rateLimit, SESSION_COOKIE } from "@/lib/server/auth";
import { getDb } from "@/lib/server/db";
import { bus } from "@/lib/server/events";
import { password } from "@/lib/server/fields";
import { readJson, route } from "@/lib/server/http";
import { requireUser } from "@/lib/server/session";
import { deleteAccount } from "@/lib/server/store";

export const POST = route(async (request) => {
  const user = await requireUser();
  const input = await readJson(request, z.object({ current: password }));
  rateLimit(`password:${user.id}`, 8, 10 * 60 * 1000);
  const db = await getDb();
  await confirmPassword(db, user, input.current);
  const audience = await deleteAccount(db, user.id);
  bus().emit("change", { audience, origin: null });
  (await cookies()).delete(SESSION_COOKIE);
  return Response.json({ ok: true });
});
