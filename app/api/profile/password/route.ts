import { after } from "next/server";
import { z } from "zod";
import { changePassword, confirmPassword, rateLimit } from "@/lib/server/auth";
import { getDb } from "@/lib/server/db";
import { newPassword, password } from "@/lib/server/fields";
import { readJson, route } from "@/lib/server/http";
import { sendPasswordChanged } from "@/lib/server/mail";
import { requireUser, sessionToken } from "@/lib/server/session";

export const POST = route(async (request) => {
  const user = await requireUser();
  const input = await readJson(request, z.object({ current: password, password: newPassword }));
  rateLimit(`password:${user.id}`, 8, 10 * 60 * 1000);
  const db = await getDb();
  await confirmPassword(db, user, input.current);
  await changePassword(db, user, input.password, (await sessionToken())!);
  after(() => sendPasswordChanged(user.email).catch(() => {}));
  return Response.json({ ok: true });
});
