import { after } from "next/server";
import { z } from "zod";
import { finishEmailChange } from "@/lib/server/auth";
import { getDb } from "@/lib/server/db";
import { code, ticket } from "@/lib/server/fields";
import { readJson, route } from "@/lib/server/http";
import { sendEmailChanged } from "@/lib/server/mail";
import { requireUser } from "@/lib/server/session";

export const POST = route(async (request) => {
  const user = await requireUser();
  const input = await readJson(request, z.object({ ticket, code }));
  const email = await finishEmailChange(await getDb(), user, input.ticket, input.code);
  after(() => sendEmailChanged(user.email, email).catch(() => {}));
  return Response.json({ ok: true });
});
