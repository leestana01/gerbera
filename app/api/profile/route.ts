import { z } from "zod";
import { rename } from "@/lib/server/auth";
import { getDb } from "@/lib/server/db";
import { name } from "@/lib/server/fields";
import { readJson, route } from "@/lib/server/http";
import { requireUser } from "@/lib/server/session";

export const POST = route(async (request) => {
  const user = await requireUser();
  await rename(await getDb(), user.id, (await readJson(request, z.object({ name }))).name);
  return Response.json({ ok: true });
});
