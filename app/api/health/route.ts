import { connection } from "next/server";
import { getDb } from "@/lib/server/db";

export async function GET() {
  await connection();
  getDb().prepare("SELECT 1").get();
  return Response.json({ ok: true });
}
