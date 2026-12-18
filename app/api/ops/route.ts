import { opSchema } from "@/lib/ops";
import { getDb } from "@/lib/server/db";
import { bus } from "@/lib/server/events";
import { readJson, route } from "@/lib/server/http";
import { requireUser } from "@/lib/server/session";
import { execute } from "@/lib/server/store";

export const POST = route(async (request) => {
  const user = await requireUser();
  const { scheduleId, audience, data } = execute(getDb(), user.id, await readJson(request, opSchema));
  bus().emit("change", { scheduleId, audience, origin: request.headers.get("x-client-id") });
  return Response.json({ data: data ?? null });
});
