import { z } from "zod";
import { rateLimit, updateProfile } from "@/lib/server/auth";
import { getDb } from "@/lib/server/db";
import { readJson, route } from "@/lib/server/http";
import { requireUser, sessionToken } from "@/lib/server/session";

const schema = z.object({
  name: z.string().trim().min(1).max(30),
  currentPassword: z.string().max(200).optional(),
  newPassword: z.string().min(8).max(200).optional(),
});

export const POST = route(async (request) => {
  const user = await requireUser();
  const input = await readJson(request, schema);
  if (input.newPassword) rateLimit(`password:${user.id}`, 8, 10 * 60 * 1000);
  await updateProfile(getDb(), user, input, (await sessionToken())!);
  return Response.json({ ok: true });
});
