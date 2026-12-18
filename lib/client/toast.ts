import { useSyncExternalStore } from "react";

let message: { id: number; text: string } | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

export function toast(text: string) {
  message = { id: Date.now(), text };
  clearTimeout(timer);
  timer = setTimeout(() => {
    message = null;
    emit();
  }, 4000);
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
