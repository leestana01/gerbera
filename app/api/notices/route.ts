import { z } from "zod";
import { getDb } from "@/lib/server/db";
import { readJson, route } from "@/lib/server/http";
import { requireUser } from "@/lib/server/session";
import { getNotices, readNotices } from "@/lib/server/store";

export const GET = route(async () => {
  const user = await requireUser();
  return Response.json(await getNotices(await getDb(), user.id));
});

export const POST = route(async (request) => {
  const user = await requireUser();
  const { upTo } = await readJson(request, z.object({ upTo: z.int().positive() }));
  await readNotices(await getDb(), user.id, upTo);
  return Response.json({ ok: true });
});
