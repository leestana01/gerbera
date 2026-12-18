import "server-only";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { isUnreachable } from "./db.ts";
import { AppError } from "./store.ts";

type Handler<C> = (request: Request, context: C) => Promise<Response>;

/** 오류를 JSON 응답으로 바꾸고, 쓰기 요청은 같은 출처에서 온 JSON 만 받는다. */
export function route<C>(handler: Handler<C>): Handler<C> {
  return async (request, context) => {
    try {
      if (request.method !== "GET") assertSameOrigin(request);
      return await handler(request, context);
    } catch (error) {
      unstable_rethrow(error);
      if (error instanceof AppError) return Response.json({ error: error.message }, { status: error.status });
      if (error instanceof z.ZodError) {
        return Response.json({ error: "입력값을 확인해 주세요." }, { status: 400 });
      }
      console.error(error);
      // 화면은 503 을 잠깐의 끊김으로 보고 다시 보낸다.
      if (isUnreachable(error)) return Response.json({ error: "연결이 잠시 불안정해요. 잠시 후 다시 해 주세요." }, { status: 503 });
      return Response.json({ error: "문제가 생겼어요. 잠시 후 다시 해 주세요." }, { status: 500 });
    }
  };
}

function assertSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const sameOrigin = origin && new URL(origin).host === request.headers.get("host");
  if (!sameOrigin || !request.headers.get("content-type")?.startsWith("application/json")) {
    throw new AppError(403, "허용되지 않은 요청이에요.");
  }
}

export async function readJson<T extends z.ZodType>(request: Request, schema: T): Promise<z.infer<T>> {
  return schema.parse(await request.json().catch(() => null));
}

/** ingress-nginx 가 실제 접속 주소로 덮어쓰는 헤더. */
export const clientIp = (request: Request) => request.headers.get("x-real-ip") ?? "local";
