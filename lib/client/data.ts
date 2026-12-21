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

const isOutage = (error: unknown) => error instanceof RequestError && [0, 502, 503, 504].includes(error.status);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * 지하철에서 잠깐 끊기거나 서버가 교체되는 동안 쓴 내용을 잃지 않도록 다시 보낸다.
 * 모든 op 는 화면에서 만든 id 를 쓰므로 두 번 도착해도 결과가 같다.
 */
async function persist<T>(send: () => Promise<T>): Promise<T> {
  for (const delay of [1000, 2000, 4000, 8000]) {
    try {
      return await send();
    } catch (error) {
      if (!isOutage(error)) throw error;
      if (delay === 2000) toast("연결이 불안정해요. 저장을 다시 시도하고 있어요.");
      await wait(delay);
    }
  }
  return send();
}

const CLIENT_ID = typeof window === "undefined" ? "" : uid();

export const post = <T = unknown>(url: string, body: unknown = {}) =>
  request<T>(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Client-Id": CLIENT_ID },
    body: JSON.stringify(body),
  });

/** 서버가 잠깐 닿지 않은 것이라면 오류를 보이기 전에 조용히 다시 읽는다. */
async function fetcher<T>(url: string): Promise<T> {
  for (const delay of [400, 1200]) {
    try {
      return await request<T>(url);
    } catch (error) {
      if (!isOutage(error)) throw error;
      await wait(delay);
    }
  }
  return request<T>(url);
}

export const BOOTSTRAP = "/api/bootstrap";
export const MY = "/api/my";
export const NOTICES = "/api/notices";
export const timelineKey = (cardId: string) => `/api/cards/${cardId}/timeline`;
export const boardKey = (id: string) => `/api/boards/${id}`;
export const shareKey = (id: string) => `/api/boards/${id}/share`;

/* ── 쓰기 ─────────────────────────────────────────────────────────────
 * 화면에 먼저 반영하고(applyOp) 요청은 순서대로 보낸다. 보낸 것이 모두 끝나면
 * 서버 상태를 다시 읽어 맞춘다. 그 사이의 재조회는 막아 화면이 되돌아가지 않게 한다. */

let queue: Promise<unknown> = Promise.resolve();
let pending = 0;
/** 저장 중에 다른 사람의 변경 알림이 와서 다시 읽기를 미뤄 둔 상태 */
let stale = false;
const touched = new Set<string>();

const options: SWRConfiguration = {
  isPaused: () => pending > 0,
  shouldRetryOnError: (error) => !(error instanceof RequestError && [401, 403, 404].includes(error.status)),
};

export type Result = { ok: boolean };

export function dispatch(op: Op, scheduleId: string | null, me: string): Promise<Result> {
  if (scheduleId) {
    const key = boardKey(scheduleId);
    touched.add(key);
    mutate<Board>(key, (board) => board && applyOp(board, op, me), { revalidate: false });
  }
  pending++;
  const request = queue.then(() => persist(() => post("/api/ops", op)));
  queue = request.catch(() => {});
  return request
    .then((): Result => ({ ok: true }))
    .catch((error: Error): Result => {
      toast(error.message);
      return { ok: false };
    })
    .finally(() => {
      if (--pending > 0) return;
      for (const key of [...touched, BOOTSTRAP, MY]) mutate(key);
      mutate((key) => typeof key === "string" && (stale ? key.startsWith("/api/") : /^\/api\/(cards|boards\/\w+\/(trash|share))/.test(key)));
      stale = false;
      touched.clear();
    });
}

/** 저장을 기다리지 않고 빈 보드를 바로 열 수 있게, 서버가 만들 상태를 미리 채워 둔다. */
export function createSchedule(
  session: Bootstrap, name: string, parentId: string | null, parent?: Board,
): { id: string; saved: Promise<Result> } {
  const id = uid();
  const { user } = session;
  const inherited = (parent?.members ?? []).map((m) => ({ ...m, inherited: true }));
  const boss = inherited.some((m) => m.id === user.id && m.role === "manager");
  mutate<Board>(
    boardKey(id),
    {
      id, name, parentId, role: "manager", requests: 0, cards: [],
      members: boss ? inherited : [{ ...user, role: "manager", inherited: false }, ...inherited.filter((m) => m.id !== user.id)],
    },
    { revalidate: false },
  );
  mutate<Bootstrap>(
    BOOTSTRAP,
    { user, account: session.account, unread: session.unread, invitations: session.invitations, schedules: [...session.schedules, { id, parentId, name, role: "manager", mine: 0 }] },
    { revalidate: false },
  );
  const saved = dispatch({ type: "schedule.create", id, parentId, name }, id, user.id).then((result) => {
    if (!result.ok) mutate(boardKey(id), undefined, { revalidate: false });
    return result;
  });
  return { id, saved };
}

/** 저장이 끝나지 않았는데 창을 닫으려 하면 한 번 묻는다. */
export function guardUnload(): () => void {
  const onUnload = (event: BeforeUnloadEvent) => {
    if (pending > 0) event.preventDefault();
  };
  window.addEventListener("beforeunload", onUnload);
  return () => window.removeEventListener("beforeunload", onUnload);
}

export function subscribe(): () => void {
  const refreshAll = () => {
    if (pending > 0) stale = true;
    else mutate((key) => typeof key === "string" && key.startsWith("/api/"));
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
export const useBoard = (id: string) => 
  useSWR<Board, RequestError>(boardKey(id), fetcher, {
    ...options,
    // 저장 중인 보드만 되돌아가지 않게 막는다. 다른 보드로 옮겨 갔다면 바로 읽어야 한다.
    isPaused: () => pending > 0 && touched.has(boardKey(id)),
  });
export const useMyCards = () => useSWR<MyCard[], RequestError>(MY, fetcher, options);
export const useRemote = <T>(key: string | null) => useSWR<T, RequestError>(key, fetcher, { keepPreviousData: true });
