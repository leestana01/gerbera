/** 로그인 뒤 돌아갈 곳. 우리 사이트 안의 경로만 허용한다. */
export const safeNext = (next: unknown) => (typeof next === "string" && /^\/(?![/\\])/.test(next) ? next : "/");
