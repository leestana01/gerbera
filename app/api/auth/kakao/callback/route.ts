import { getDb } from "@/lib/server/db";
import { kakaoSignIn, linkKakao } from "@/lib/server/auth";
import { fetchProfile } from "@/lib/server/kakao";
import { arrive, go, withQuery, type Trip } from "@/lib/server/kakao-flow";
import { currentUser, holdKakao, startSession } from "@/lib/server/session";

/** 카카오에서 돌아오는 곳. 어떤 결과든 화면으로 돌려보내고, 무슨 일이 있었는지는 kakao= 로 알린다. */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const trip = await arrive(params.get("state"));
  try {
    return await land(trip, params);
  } catch (error) {
    console.error("카카오 로그인 처리 실패", error);
    return back(trip, "failed");
  }
}

function back(trip: Trip | null, kakao: string, extra: Record<string, string> = {}) {
  if (trip?.link) return go(withQuery(trip.next, { account: "1", kakao }));
  return go(withQuery("/login", { kakao, ...(trip && trip.next !== "/" && { next: trip.next }), ...extra }));
}

async function land(trip: Trip | null, params: URLSearchParams): Promise<Response> {
  if (!trip) return back(null, "expired");
  const code = params.get("code");
  if (!code) return back(trip, params.get("error") === "access_denied" ? "cancelled" : "failed");
  const profile = await fetchProfile(code);
  const db = await getDb();

  if (trip.link) {
    const user = await currentUser();
    if (!user) return go(withQuery("/login", { next: trip.next }));
    return back(trip, await linkKakao(db, user.id, profile.id));
  }

  const result = await kakaoSignIn(db, profile);
  if (result.kind === "no-email") return back(trip, "email");
  if (result.kind === "existing") {
    await holdKakao(result.token);
    return back(trip, "existing", { email: result.email });
  }
  await startSession(result.user.id);
  return go(trip.next);
}
