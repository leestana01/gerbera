import { after } from "next/server";
import { opSchema } from "@/lib/ops";
import { getDb } from "@/lib/server/db";
import { bus } from "@/lib/server/events";
import { readJson, route } from "@/lib/server/http";
import { sendApproved } from "@/lib/server/mail";
import { requireUser } from "@/lib/server/session";
import { execute, getBoard } from "@/lib/server/store";

export const POST = route(async (request) => {
  const user = await requireUser();
  const db = await getDb();
  const { audience, scheduleId, welcomed } = await execute(db, user.id, await readJson(request, opSchema));
  bus().emit("change", { audience, origin: request.headers.get("x-client-id") });
  if (welcomed) {
    after(async () => {
      const { name } = await getBoard(db, welcomed.id, scheduleId);
      await sendApproved(welcomed.email, name, scheduleId);
    });
  }
  return Response.json({ ok: true });
});
