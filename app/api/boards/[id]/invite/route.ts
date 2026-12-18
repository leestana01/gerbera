import { getDb } from "@/lib/server/db";
import { route } from "@/lib/server/http";
import { requireUser } from "@/lib/server/session";
import { getInvite } from "@/lib/server/store";

export const GET = route(async (_request, { params }: { params: Promise<{ id: string }> }) => {
  const user = await requireUser();
  return Response.json(await getInvite(await getDb(), user.id, (await params).id));
});
