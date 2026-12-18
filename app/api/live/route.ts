import { connection } from "next/server";

/** 프로세스가 살아 있는지만 본다. DB 장애 때 파드를 재시작해도 나아지지 않는다. */
export async function GET() {
  await connection();
  return Response.json({ ok: true });
}
