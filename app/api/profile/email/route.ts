import { z } from "zod";
import { confirmPassword, rateLimit, startEmailChange } from "@/lib/server/auth";
import { getDb } from "@/lib/server/db";
import { email, password } from "@/lib/server/fields";
import { readJson, route } from "@/lib/server/http";
import { sendCode } from "@/lib/server/mail";
import { requireUser } from "@/lib/server/session";

export const POST = route(async (request) => {
  const user = await requireUser();
  const input = await readJson(request, z.object({ email, current: password }));
  rateLimit(`password:${user.id}`, 8, 10 * 60 * 1000);
  rateLimit(`mail:${input.email}`, 6, 60 * 60 * 1000);
  const db = await getDb();
  await confirmPassword(db, user, input.current);
  const { ticket, code } = await startEmailChange(db, user, input.email);
  await sendCode(input.email, code);
  return Response.json({ ticket });
});
