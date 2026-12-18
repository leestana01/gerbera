import { getDb } from "@/lib/server/db";
import { route } from "@/lib/server/http";
import { requireUser } from "@/lib/server/session";
import { myCards } from "@/lib/server/store";

export const GET = route(async () => {
  const user = await requireUser();
  return Response.json(await myCards(await getDb(), user.id));
});
