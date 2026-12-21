import { useSyncExternalStore } from "react";

const pad = (n: number) => String(n).padStart(2, "0");
export const toDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function today(offset = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return toDay(d);
}

/** 창을 밤새 열어 두어도 날짜가 바뀌면 화면이 따라간다. */
export function useToday(): string {
  return useSyncExternalStore(
    (listener) => {
      const timer = setInterval(listener, 60_000);
      document.addEventListener("visibilitychange", listener);
      return () => {
        clearInterval(timer);
        document.removeEventListener("visibilitychange", listener);
      };
    },
    () => today(),
    () => today(),
  );
}

export function dayLabel(day: string): string {
  if (day === today()) return "오늘";
  if (day === today(1)) return "내일";
  if (day === today(-1)) return "어제";
  const [y, m, d] = day.split("-").map(Number);
  return y === new Date().getFullYear() ? `${m}월 ${d}일` : `${y}. ${m}. ${d}.`;
}

/** 방금 · 5분 전 · 3시간 전 · 어제 · 4월 2일 */
export function timeLabel(at: number): string {
  const minutes = Math.floor((Date.now() - at) / 60_000);
  if (minutes < 1) return "방금";
  if (minutes < 60) return `${minutes}분 전`;
  const day = toDay(new Date(at));
  return day === today() ? `${Math.floor(minutes / 60)}시간 전` : dayLabel(day);
}

const DUE_GROUPS = ["지남", "오늘", "내일", "7일 안", "나중에", "기한 없음"] as const;
export type DueGroup = (typeof DUE_GROUPS)[number];

/** 기한이 가까운 순서로 묶는다. 묶음 안에서는 날짜순, 같은 날이면 원래 순서를 지킨다. 빈 묶음은 뺀다. */
export function groupByDue<T extends { dueDate: string | null }>(list: T[], now = today()): [DueGroup, T[]][] {
  const tomorrow = today(1);
  const week = today(7);
  const groups = DUE_GROUPS.map((g) => [g, [] as T[]] as [DueGroup, T[]]);
  for (const c of list) {
    const d = c.dueDate;
    const i = !d ? 5 : d < now ? 0 : d === now ? 1 : d === tomorrow ? 2 : d <= week ? 3 : 4;
    groups[i][1].push(c);
  }
  for (const [g, items] of groups) if (g !== "기한 없음") items.sort((a, b) => (a.dueDate! < b.dueDate! ? -1 : a.dueDate! > b.dueDate! ? 1 : 0));
  return groups.filter(([, items]) => items.length > 0);
}
