import useSWR, { mutate, type SWRConfiguration } from "swr";
import { applyOp } from "../apply";
import type { Op } from "../ops";
import type { Board, Bootstrap, MyCard } from "../types";
import { toast } from "./toast";

/** 서버가 요구하는 형식의 id. http 로 접속한 환경에서도 동작하도록 getRandomValues 를 쓴다. */
export const uid = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => b.toString(16).padStart(2, "0")).join("");

export class RequestError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init).catch(() => {
    throw new RequestError(0, "서버에 연결할 수 없어요. 네트워크를 확인해 주세요.");
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new RequestError(response.status, body?.error ?? "문제가 생겼어요. 잠시 후 다시 해 주세요.");
  return body as T;
}

const CLIENT_ID = typeof window === "undefined" ? "" : uid();

export const post = <T = unknown>(url: string, body: unknown = {}) =>
  request<T>(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Client-Id": CLIENT_ID },
    body: JSON.stringify(body),
  });

const fetcher = <T>(url: string) => request<T>(url);

export const BOOTSTRAP = "/api/bootstrap";
export const MY = "/api/my";
export const boardKey = (id: string) => `/api/boards/${id}`;

/* ── 쓰기 ─────────────────────────────────────────────────────────────
 * 화면에 먼저 반영하고(applyOp) 요청은 순서대로 보낸다. 보낸 것이 모두 끝나면
 * 서버 상태를 다시 읽어 맞춘다. 그 사이의 재조회는 막아 화면이 되돌아가지 않게 한다. */

let queue: Promise<unknown> = Promise.resolve();
let pending = 0;
const touched = new Set<string>();

const options: SWRConfiguration = {
  isPaused: () => pending > 0,
  shouldRetryOnError: (error) => !(error instanceof RequestError && [401, 403, 404].includes(error.status)),
};

export type Result<T> = { ok: true; data: T } | { ok: false };

export function dispatch<T = unknown>(op: Op, scheduleId: string | null, me: string): Promise<Result<T>> {
  if (scheduleId) {
    const key = boardKey(scheduleId);
    touched.add(key);
    mutate<Board>(key, (board) => board && applyOp(board, op, me), { revalidate: false });
  }
  pending++;
  const request = queue.then(() => post<{ data: T }>("/api/ops", op));
  queue = request.catch(() => {});
  return request
    .then(({ data }): Result<T> => ({ ok: true, data }))
    .catch((error: Error): Result<T> => {
      toast(error.message);
      return { ok: false };
    })
    .finally(() => {
      if (--pending > 0) return;
      for (const key of [...touched, BOOTSTRAP, MY]) mutate(key);
      touched.clear();
    });
}

export function subscribe(): () => void {
  const refreshAll = () => {
    if (pending === 0) mutate((key) => typeof key === "string" && key.startsWith("/api/"));
  };
  let source: EventSource;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let opened = false;

  function connect() {
    source = new EventSource("/api/events");
    source.onopen = () => {
      // 끊겼다 다시 붙은 동안의 변경을 따라잡는다.
      if (opened) refreshAll();
      opened = true;
    };
    source.onmessage = (event) => {
      const { origin } = JSON.parse(event.data) as { origin: string | null };
      if (origin !== CLIENT_ID) refreshAll();
    };
    source.onerror = () => {
      if (source.readyState !== EventSource.CLOSED) return; // 브라우저가 알아서 다시 연결한다.
      // 배포 중이거나 로그아웃된 상태. 후자라면 이 조회가 401 을 받아 로그인으로 보낸다.
      mutate(BOOTSTRAP);
      retry = setTimeout(connect, 5000);
    };
  }

  connect();
  return () => {
    clearTimeout(retry);
    source.close();
  };
}

/* ── 읽기 ───────────────────────────────────────────────────────────── */

export const useBootstrap = (fallbackData?: Bootstrap) =>
  useSWR<Bootstrap, RequestError>(BOOTSTRAP, fetcher, { ...options, fallbackData });
export const useBoard = (id: string) => useSWR<Board, RequestError>(boardKey(id), fetcher, options);
export const useMyCards = () => useSWR<MyCard[], RequestError>(MY, fetcher, options);
export const useRemote = <T>(key: string | null) => useSWR<T, RequestError>(key, fetcher, { keepPreviousData: true });
