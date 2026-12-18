import { getDb } from "@/lib/server/db";
import { route } from "@/lib/server/http";
import { requireUser } from "@/lib/server/session";
import { search } from "@/lib/server/store";

export const GET = route(async (request) => {
  const user = await requireUser();
  const query = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 100);
  return Response.json(query ? await search(await getDb(), user.id, query) : []);
});
