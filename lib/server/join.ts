import "server-only";
import { after } from "next/server";
import type { User } from "../types.ts";
import type { Database } from "./db.ts";
import { bus } from "./events.ts";
import { sendJoinRequest } from "./mail.ts";
import { audienceOf, type JoinResult } from "./store.ts";

/** 들어온 사람이나 새 요청을 보고 있는 사람들에게 알리고, 요청이면 관리자에게 메일을 보낸다. */
export async function announceJoin(db: Database, user: User, { scheduleId, scheduleName, managers }: JoinResult) {
  bus().emit("change", { audience: await audienceOf(db, scheduleId), origin: null });
  after(() => Promise.all(managers.map((m) => sendJoinRequest(m.email, user, scheduleName, scheduleId).catch(() => {}))));
}
