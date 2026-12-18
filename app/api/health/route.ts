import { connection } from "next/server";
import { getDb } from "@/lib/server/db";

export async function GET() {
  await connection();
  try {
    await (await getDb()).get("SELECT 1 AS ok");
    return Response.json({ ok: true });
  } catch (error) {
    console.error("DB 연결 실패", error);
    return Response.json({ ok: false }, { status: 503 });
  }
}
