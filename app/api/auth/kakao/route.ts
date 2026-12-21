import { authorizeUrl, kakaoReady } from "@/lib/server/kakao";
import { away, go, leave, withQuery } from "@/lib/server/kakao-flow";
import { safeNext } from "@/lib/next-path";
import { currentUser } from "@/lib/server/session";

/** 카카오 로그인 시작. mode=link 면 로그인한 계정에 카카오를 연결한다. */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const next = safeNext(params.get("next"));
  const link = params.get("mode") === "link";
  if (!kakaoReady()) return go(link ? next : "/login");
  if (link && !(await currentUser())) return go(withQuery("/login", { next }));
  const { state } = await leave(link, next);
  return away(authorizeUrl(state, params.get("ask") === "email"));
}
