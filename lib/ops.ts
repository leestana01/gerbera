import { z } from "zod";
import { SHARE_LIMIT, STATUSES } from "./types.ts";

const id = z.string().regex(/^[a-z0-9]{16,32}$/);
const title = z.string().trim().min(1).max(200);
const name = z.string().trim().min(1).max(60);
const dueDate = z.iso.date().nullable();

export const opSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("schedule.create"), id, parentId: id.nullable(), name }),
  z.object({ type: z.literal("schedule.rename"), id, name }),
  z.object({ type: z.literal("schedule.move"), id, parentId: id.nullable() }),
  z.object({ type: z.literal("schedule.delete"), id }),
  z.object({ type: z.literal("member.role"), scheduleId: id, userId: id, role: z.enum(["manager", "member"]) }),
  z.object({ type: z.literal("member.remove"), scheduleId: id, userId: id }),
  z.object({ type: z.literal("link.set"), scheduleId: id, mode: z.enum(["off", "approve", "open"]) }),
  /** 이미 퍼진 링크를 못 쓰게 하고 새 링크로 바꾼다. */
  z.object({ type: z.literal("link.reset"), scheduleId: id }),
  z.object({ type: z.literal("invite.cancel"), scheduleId: id, id }),
  z.object({ type: z.literal("request.approve"), scheduleId: id, userId: id }),
  z.object({ type: z.literal("request.deny"), scheduleId: id, userId: id }),

  z.object({ type: z.literal("card.create"), id, scheduleId: id, title }),
  z.object({
    type: z.literal("card.update"),
    id,
    title: title.optional(),
    description: z.string().max(10_000).optional(),
    dueDate: dueDate.optional(),
  }),
  z.object({ type: z.literal("card.assign"), id, userIds: z.array(id).max(100) }),
  /** beforeId 카드 바로 앞에 놓는다. null 이면 열의 맨 끝. */
  z.object({ type: z.literal("card.move"), id, status: z.enum(STATUSES), beforeId: id.nullable() }),
  /** 끝난 카드를 한 번에 공유 완료로 넘기고, 그것을 되돌린다. */
  z.object({ type: z.literal("card.share"), scheduleId: id, ids: z.array(id).min(1).max(SHARE_LIMIT) }),
  z.object({ type: z.literal("card.unshare"), scheduleId: id, ids: z.array(id).min(1).max(SHARE_LIMIT) }),
  z.object({ type: z.literal("card.requestDelete"), id, reason: z.string().trim().max(200) }),
  z.object({ type: z.literal("card.restore"), id }),
  /* 삭제는 30일 동안 되돌릴 수 있다 (undelete). */
  z.object({ type: z.literal("card.delete"), id }),
  z.object({ type: z.literal("card.undelete"), id }),
  z.object({ type: z.literal("comment.create"), id, cardId: id, text: z.string().trim().min(1).max(2000) }),
  z.object({ type: z.literal("comment.delete"), id }),

  z.object({ type: z.literal("checklist.create"), id, cardId: id, title }),
  z.object({ type: z.literal("checklist.rename"), id, title }),
  z.object({ type: z.literal("checklist.delete"), id }),
  z.object({ type: z.literal("checklist.undelete"), id }),

  z.object({ type: z.literal("item.create"), id, checklistId: id, title }),
  z.object({ type: z.literal("item.rename"), id, title }),
  z.object({ type: z.literal("item.toggle"), id, done: z.boolean() }),
  z.object({ type: z.literal("item.delete"), id }),
  z.object({ type: z.literal("item.undelete"), id }),
  z.object({ type: z.literal("item.promote"), id, cardId: id }),
]);

export type Op = z.infer<typeof opSchema>;
