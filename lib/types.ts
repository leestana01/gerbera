export const STATUSES = ["todo", "doing", "done", "delete_requested"] as const;
export type Status = (typeof STATUSES)[number];

export const STATUS_LABEL: Record<Status, string> = {
  todo: "작업 전",
  doing: "작업 중",
  done: "작업 완료",
  delete_requested: "삭제 요청",
};

export type Role = "manager" | "member";

export type User = { id: string; email: string; name: string };

export type ScheduleNode = {
  id: string;
  parentId: string | null;
  name: string;
  role: Role;
  /** 나에게 배정된, 아직 끝나지 않은 카드 수 */
  mine: number;
};

export type Bootstrap = { user: User; schedules: ScheduleNode[]; unread: number };

export type Member = User & {
  role: Role;
  /** 상위 일정에서 물려받은 권한이면 true. 이 일정에서는 변경할 수 없다. */
  inherited: boolean;
};

export type Item = { id: string; title: string; done: boolean; cardId: string | null };
export type Checklist = { id: string; title: string; items: Item[] };

export type Card = {
  id: string;
  title: string;
  description: string;
  status: Status;
  prevStatus: Status | null;
  dueDate: string | null;
  /** 삭제를 요청한 사람과 이유. 삭제 요청 상태일 때만 의미가 있다. */
  deleteBy: string | null;
  deleteReason: string | null;
  comments: number;
  assignees: string[];
  createdBy: string | null;
  createdAt: number;
  checklists: Checklist[];
};

/** cards 는 열 안에서의 표시 순서대로 정렬되어 있다. */
export type Board = {
  id: string;
  name: string;
  parentId: string | null;
  role: Role;
  members: Member[];
  cards: Card[];
};

export type MyCard = {
  id: string;
  title: string;
  status: Status;
  dueDate: string | null;
  scheduleId: string;
  scheduleName: string;
  total: number;
  done: number;
};

export type InviteInfo = { token: string; expiresAt: number } | null;

export type SearchHit = Pick<MyCard, "id" | "title" | "status" | "scheduleId" | "scheduleName">;

/** 카드에서 일어난 일. comment 만 사람이 쓴 글이고 나머지는 자동 기록이다. */
export type Activity = {
  id: string;
  kind: "comment" | "created" | "status" | "assigned" | "delete_requested" | "restored";
  text: string | null;
  userId: string | null;
  userName: string | null;
  createdAt: number;
};

export type Notice = {
  id: number;
  kind: "assigned" | "comment" | "delete_requested" | "restored" | "deleted";
  text: string | null;
  actorName: string | null;
  cardId: string;
  cardTitle: string;
  scheduleId: string;
  scheduleName: string;
  /** 카드가 지워졌으면 열 수 없다. */
  gone: boolean;
  createdAt: number;
  unread: boolean;
};

export type TrashedCard = { id: string; title: string; deletedAt: number };
