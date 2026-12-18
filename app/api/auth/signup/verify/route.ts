import { z } from "zod";
import { finishSignup, rateLimit } from "@/lib/server/auth";
import { getDb } from "@/lib/server/db";
import { code, ticket } from "@/lib/server/fields";
import { clientIp, readJson, route } from "@/lib/server/http";
import { startSession } from "@/lib/server/session";

export const POST = route(async (request) => {
  const input = await readJson(request, z.object({ ticket, code }));
  rateLimit(`verify:${clientIp(request)}`, 40, 60 * 60 * 1000);
  const user = await finishSignup(await getDb(), input.ticket, input.code);
  await startSession(user.id);
  return Response.json({ ok: true });
});
