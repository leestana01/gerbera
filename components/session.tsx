"use client";

import { createContext, use, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useSWRConfig } from "swr";
import { boardKey, createSchedule, dispatch } from "@/lib/client/data";
import type { Op } from "@/lib/ops";
import type { Board, Bootstrap, ScheduleNode } from "@/lib/types";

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
  return useCallback((op: Op) => dispatch(op, scheduleId, user.id), [scheduleId, user.id]);
}

/** 일정을 만들고 곧바로 연다. 저장에 실패하면 있던 곳으로 돌아온다. */
export function useCreateSchedule() {
  const session = useSession();
  const router = useRouter();
  const { cache } = useSWRConfig();
  return (name: string, parentId: string | null) => {
    const parent = parentId ? (cache.get(boardKey(parentId))?.data as Board | undefined) : undefined;
    const { id, saved } = createSchedule(session, name, parentId, parent);
    router.push(`/s/${id}`);
    saved.then(({ ok }) => {
      if (!ok && window.location.pathname === `/s/${id}`) router.replace(parentId ? `/s/${parentId}` : "/");
    });
  };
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
