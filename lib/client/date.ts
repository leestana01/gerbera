const pad = (n: number) => String(n).padStart(2, "0");
export const toDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function today(offset = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return toDay(d);
}

export function dayLabel(day: string): string {
  if (day === today()) return "오늘";
  if (day === today(1)) return "내일";
  if (day === today(-1)) return "어제";
  const [y, m, d] = day.split("-").map(Number);
  return y === new Date().getFullYear() ? `${m}월 ${d}일` : `${y}. ${m}. ${d}.`;
}
