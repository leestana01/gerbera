import { unlinkKakao } from "@/lib/server/auth";
import { getDb } from "@/lib/server/db";
import { route } from "@/lib/server/http";
import { requireUser } from "@/lib/server/session";

export const POST = route(async () => {
  const user = await requireUser();
  await unlinkKakao(await getDb(), user.id);
  return Response.json({ ok: true });
});
