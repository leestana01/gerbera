import { z } from "zod";
import { rateLimit, startSignup } from "@/lib/server/auth";
import { getDb } from "@/lib/server/db";
import { email, name, newPassword } from "@/lib/server/fields";
import { clientIp, readJson, route } from "@/lib/server/http";
import { sendAlreadyJoined, sendCode } from "@/lib/server/mail";

const schema = z.object({ email, name, password: newPassword });

export const POST = route(async (request) => {
  const input = await readJson(request, schema);
  rateLimit(`signup:${clientIp(request)}`, 20, 60 * 60 * 1000);
  rateLimit(`mail:${input.email}`, 6, 60 * 60 * 1000);
  const { ticket, code, taken } = await startSignup(await getDb(), input);
  await (taken ? sendAlreadyJoined(input.email) : sendCode(input.email, code));
  return Response.json({ ticket });
});
