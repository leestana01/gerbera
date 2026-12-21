import "server-only";
import { AppError } from "./store.ts";

/**
 * 카카오 로그인(REST API). 키가 없으면 버튼을 숨긴다.
 * 시험에서는 KAKAO_AUTH_ORIGIN, KAKAO_API_ORIGIN 으로 가짜 서버를 가리킨다.
 */
const env = () => ({
  key: process.env.KAKAO_REST_API_KEY,
  secret: process.env.KAKAO_CLIENT_SECRET,
  auth: process.env.KAKAO_AUTH_ORIGIN ?? "https://kauth.kakao.com",
  api: process.env.KAKAO_API_ORIGIN ?? "https://kapi.kakao.com",
});

export const kakaoReady = () => Boolean(env().key);

export const callbackUrl = () => new URL("/api/auth/kakao/callback", process.env.APP_URL ?? "http://localhost:3000").href;

/** askEmail: 처음에 이메일 제공을 거절했던 사람에게 다시 동의를 구한다. */
export function authorizeUrl(state: string, askEmail: boolean): string {
  const { key, auth } = env();
  const url = new URL("/oauth/authorize", auth);
  url.search = new URLSearchParams({
    client_id: key!, redirect_uri: callbackUrl(), response_type: "code", state, ...(askEmail && { scope: "account_email" }),
  }).toString();
  return url.href;
}

export type KakaoProfile = { id: string; email: string | null; name: string | null };

const TIMEOUT = 8000;

export async function fetchProfile(code: string): Promise<KakaoProfile> {
  const { key, secret, auth, api } = env();
  const token = await fetch(new URL("/oauth/token", auth), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded;charset=utf-8" },
    body: new URLSearchParams({
      grant_type: "authorization_code", client_id: key!, redirect_uri: callbackUrl(), code, ...(secret && { client_secret: secret }),
    }),
    signal: AbortSignal.timeout(TIMEOUT),
  });
  const tokenBody = await token.json().catch(() => null);
  if (!token.ok || !tokenBody?.access_token) {
    console.error("카카오 토큰 요청 실패", token.status, tokenBody?.error_code, tokenBody?.error);
    throw new AppError(502, "카카오 로그인에 실패했어요.");
  }
  const me = await fetch(new URL("/v2/user/me", api), {
    headers: { authorization: `Bearer ${tokenBody.access_token}` },
    signal: AbortSignal.timeout(TIMEOUT),
  });
  const body = await me.json().catch(() => null);
  if (!me.ok || body?.id === undefined) {
    console.error("카카오 사용자 정보 요청 실패", me.status, body?.code);
    throw new AppError(502, "카카오 로그인에 실패했어요.");
  }
  const account = body.kakao_account ?? {};
  // 카카오가 확인한 이메일만 믿는다. 아니면 남의 이메일로 가입한 계정에 들어갈 수 있다.
  const trusted = account.email && account.is_email_valid && account.is_email_verified;
  const name = account.profile?.nickname ?? body.properties?.nickname ?? null;
  return {
    id: String(body.id),
    email: trusted ? String(account.email).trim().toLowerCase() : null,
    name: typeof name === "string" && name.trim() ? name.trim().slice(0, 30) : null,
  };
}
