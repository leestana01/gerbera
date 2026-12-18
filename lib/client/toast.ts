import { useSyncExternalStore } from "react";

export type Toast = { id: number; text: string; action?: { label: string; run: () => void } };

let message: Toast | null = null;
let seq = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

export function dismissToast() {
  clearTimeout(timer);
  message = null;
  emit();
}

export function toast(text: string, action?: Toast["action"]) {
  clearTimeout(timer);
  message = { id: ++seq, text, action };
  timer = setTimeout(dismissToast, action ? 8000 : 4000);
  emit();
}

export const useToast = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => message,
    () => null,
  );
