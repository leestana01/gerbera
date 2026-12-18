import { useSyncExternalStore } from "react";

/**
 * 인증 번호를 기다리는 가입. 휴대폰에서 메일 앱에 다녀오는 사이 브라우저가
 * 화면을 새로 열어도 이어서 입력할 수 있도록 이 탭에 보관한다.
 */
type Pending = { ticket: string; email: string };

const KEY = "gerbera.signup";
const listeners = new Set<() => void>();
let cache: { raw: string | null; value: Pending | null } = { raw: null, value: null };

function read(): Pending | null {
  const raw = sessionStorage.getItem(KEY);
  if (raw !== cache.raw) cache = { raw, value: raw ? (JSON.parse(raw) as Pending) : null };
  return cache.value;
}

export function setPendingSignup(value: Pending | null) {
  if (value) sessionStorage.setItem(KEY, JSON.stringify(value));
  else sessionStorage.removeItem(KEY);
  listeners.forEach((listener) => listener());
}

export const usePendingSignup = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    read,
    () => null,
  );
