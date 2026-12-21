import "server-only";
import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { safeNext } from "../next-path.ts";

/** 카카오로 떠났다 돌아올 때까지 기억할 것. 돌아온 요청이 우리가 보낸 것인지 state 로 확인한다. */
export type Trip = { state: string; link: boolean; next: string };

const COOKIE = "gerbera_kakao_trip";
const PATH = "/api/auth/kakao";

export async function leave(link: boolean, next: string): Promise<Trip> {
  const trip = { state: randomBytes(24).toString("base64url"), link, next: safeNext(next) };
  (await cookies()).set(COOKIE, JSON.stringify(trip), {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: PATH, maxAge: 10 * 60,
  });
  return trip;
}

export async function arrive(state: string | null): Promise<Trip | null> {
  const store = await cookies();
  const raw = store.get(COOKIE)?.value;
  store.delete({ name: COOKIE, path: PATH });
  try {
    const trip = JSON.parse(raw ?? "") as Trip;
    return state && trip.state === state ? { ...trip, next: safeNext(trip.next) } : null;
  } catch {
    return null;
  }
}

/** 브라우저를 우리 사이트의 path 로 보낸다. */
export const go = (path: string) =>
  new Response(null, { status: 303, headers: { location: new URL(path, process.env.APP_URL ?? "http://localhost:3000").href, "cache-control": "no-store" } });

export const away = (url: string) => new Response(null, { status: 303, headers: { location: url, "cache-control": "no-store" } });

export function withQuery(path: string, query: Record<string, string>) {
  const url = new URL(path, "http://x");
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  return url.pathname + url.search;
}
