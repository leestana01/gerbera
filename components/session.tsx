"use client";

import { createContext, use, useCallback } from "react";
import { dispatch } from "@/lib/client/data";
import type { Op } from "@/lib/ops";
import type { Bootstrap, ScheduleNode } from "@/lib/types";

type Session = Bootstrap & { openNav: () => void };

export const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const session = use(SessionContext);
  if (!session) throw new Error("SessionContext 밖에서 사용했습니다.");
  return session;
}

/** 한 일정 안에서의 변경. 보드 화면에 즉시 반영된다. */
export function useAct(scheduleId: string | null) {
  const { user } = useSession();
  return useCallback(<T = unknown,>(op: Op) => dispatch<T>(op, scheduleId, user.id), [scheduleId, user.id]);
}

export function pathOf(schedules: ScheduleNode[], id: string): ScheduleNode[] {
  const path: ScheduleNode[] = [];
  let node = schedules.find((s) => s.id === id);
  while (node) {
    path.unshift(node);
    const { parentId } = node;
    node = parentId ? schedules.find((s) => s.id === parentId) : undefined;
  }
  return path;
}

/** 트리 순서로 펼친 목록 */
export function flatten(schedules: ScheduleNode[], parentId: string | null = null, depth = 0): (ScheduleNode & { depth: number })[] {
  return schedules
    .filter((s) => s.parentId === parentId)
    .flatMap((s) => [{ ...s, depth }, ...flatten(schedules, s.id, depth + 1)]);
}
