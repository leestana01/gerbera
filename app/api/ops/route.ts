import { opSchema } from "@/lib/ops";
import { getDb } from "@/lib/server/db";
import { bus } from "@/lib/server/events";
import { readJson, route } from "@/lib/server/http";
import { requireUser } from "@/lib/server/session";
import { execute } from "@/lib/server/store";

export const POST = route(async (request) => {
  const user = await requireUser();
  const { audience, data } = await execute(await getDb(), user.id, await readJson(request, opSchema));
  bus().emit("change", { audience, origin: request.headers.get("x-client-id") });
  return Response.json({ data: data ?? null });
});
