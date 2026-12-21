import "server-only";
import { io } from "next/cache";
import { cookies } from "next/headers";
import type { User } from "../types.ts";
import { claimKakao, createSession, RESET_TTL, SESSION_COOKIE, SESSION_TTL, userFromToken, type KakaoLink } from "./auth.ts";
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

/* 카카오 로그인 중 이미 가입된 이메일을 만나면, 그 계정으로 로그인할 때까지 연결을 미뤄 둔다. */
export const KAKAO_PENDING_COOKIE = "gerbera_kakao_pending";

export async function holdKakao(token: string) {
  (await cookies()).set(KAKAO_PENDING_COOKIE, token, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/api/auth", maxAge: RESET_TTL / 1000,
  });
}

/** 로그인하거나 비밀번호를 다시 정한 뒤 부른다. 미뤄 둔 연결이 없으면 null */
export async function claimHeldKakao(user: User): Promise<KakaoLink | null> {
  const store = await cookies();
  const token = store.get(KAKAO_PENDING_COOKIE)?.value;
  if (!token) return null;
  store.delete({ name: KAKAO_PENDING_COOKIE, path: "/api/auth" });
  return claimKakao(await getDb(), token, user);
}
