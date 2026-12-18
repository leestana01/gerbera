import { NextResponse, type NextRequest } from "next/server";

/** 세션 쿠키가 아예 없으면 화면을 그리기 전에 로그인으로 보낸다. 실제 인증은 서버 코드가 매번 확인한다. */
export function proxy(request: NextRequest) {
  if (request.cookies.has("gerbera_session")) return NextResponse.next();
  const { pathname, search } = request.nextUrl;
  const url = new URL("/login", request.url);
  if (pathname !== "/") url.searchParams.set("next", pathname + search);
  return NextResponse.redirect(url);
}

export const config = { matcher: ["/", "/s/:path*"] };
