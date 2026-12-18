import { z } from "zod";
import { getDb } from "@/lib/server/db";
import { bus } from "@/lib/server/events";
import { readJson, route } from "@/lib/server/http";
import { requireUser } from "@/lib/server/session";
import { acceptInvite, audienceOf } from "@/lib/server/store";

export const POST = route(async (request) => {
  const user = await requireUser();
  const { token } = await readJson(request, z.object({ token: z.string().max(100) }));
  const scheduleId = acceptInvite(getDb(), user.id, token);
  bus().emit("change", { scheduleId, audience: audienceOf(getDb(), scheduleId), origin: null });
  return Response.json({ scheduleId });
});
