import { getDb } from "@/lib/server/db";
import { route } from "@/lib/server/http";
import { requireUser } from "@/lib/server/session";
import { getTimeline } from "@/lib/server/store";

export const GET = route(async (_request, { params }: { params: Promise<{ id: string }> }) => {
  const user = await requireUser();
  return Response.json(await getTimeline(await getDb(), user.id, (await params).id));
});
