import { after } from "next/server";
import { z } from "zod";
import { changePassword, confirmPassword, hasPassword, rateLimit } from "@/lib/server/auth";
import { getDb } from "@/lib/server/db";
import { newPassword, password } from "@/lib/server/fields";
import { readJson, route } from "@/lib/server/http";
import { sendPasswordChanged } from "@/lib/server/mail";
import { requireUser, sessionToken } from "@/lib/server/session";

export const POST = route(async (request) => {
  const user = await requireUser();
  const input = await readJson(request, z.object({ current: password.optional(), password: newPassword }));
  rateLimit(`password:${user.id}`, 8, 10 * 60 * 1000);
  const db = await getDb();
  // 카카오로만 가입해 비밀번호가 없으면 처음 정하는 것이므로 확인할 것이 없다.
  if (await hasPassword(db, user.id)) await confirmPassword(db, user, input.current ?? "");
  await changePassword(db, user, input.password, (await sessionToken())!);
  after(() => sendPasswordChanged(user.email).catch(() => {}));
  return Response.json({ ok: true });
});
