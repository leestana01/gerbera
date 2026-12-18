import "server-only";
import { io } from "next/cache";
import { cookies } from "next/headers";
import type { User } from "../types.ts";
import { createSession, SESSION_COOKIE, SESSION_TTL, userFromToken } from "./auth.ts";
import { getDb } from "./db.ts";
import { AppError } from "./store.ts";

export async function sessionToken() {
  return (await cookies()).get(SESSION_COOKIE)?.value;
}

export async function currentUser(): Promise<User | null> {
  const token = await sessionToken();
  await io(); // 세션 조회와 현재 시각이 프리렌더에 섞이지 않게 한다.
  return token ? userFromToken(await getDb(), token) : null;
}

export async function requireUser(): Promise<User> {
  const user = await currentUser();
  if (!user) throw new AppError(401, "로그인이 필요해요.");
  return user;
}

/** persistent 가 아니면 브라우저를 닫을 때 사라지는 쿠키로 둔다. */
export async function setSessionCookie(token: string, persistent = true) {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    ...(persistent && { maxAge: SESSION_TTL / 1000 }),
  });
}

export async function startSession(userId: string, persistent = true) {
  await setSessionCookie(await createSession(await getDb(), userId, persistent), persistent);
}
