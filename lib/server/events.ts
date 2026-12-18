import { EventEmitter } from "node:events";

/** 같은 일정을 보고 있는 사람들에게 변경을 알린다. 단일 프로세스 전제. */
export type ChangeEvent = { scheduleId: string; audience: string[]; origin: string | null };

const holder = globalThis as typeof globalThis & { __gerberaBus?: EventEmitter<{ change: [ChangeEvent] }> };

export function bus() {
  if (!holder.__gerberaBus) {
    holder.__gerberaBus = new EventEmitter();
    holder.__gerberaBus.setMaxListeners(0);
  }
  return holder.__gerberaBus;
}
