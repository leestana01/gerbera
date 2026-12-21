export const STATUSES = ["todo", "doing", "done", "shared", "delete_requested"] as const;
export type Status = (typeof STATUSES)[number];

export const STATUS_LABEL: Record<Status, string> = {
  todo: "작업 전",
  doing: "작업 중",
  done: "작업 완료",
  shared: "공유 완료",
  delete_requested: "삭제 요청",
};

/** 한 번에 공유 완료로 넘길 수 있는 카드 수 */
export const SHARE_LIMIT = 1000;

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

/** 나에게 온, 아직 답하지 않은 초대 */
export type Invitation = { id: string; scheduleName: string; inviterName: string | null; role: Role };

/** 로그인 수단. kakaoReady 는 이 서버에 카카오 로그인이 설정되어 있는지 */
export type Account = { password: boolean; kakao: boolean; kakaoReady: boolean };

export type Bootstrap = { user: User; account: Account; schedules: ScheduleNode[]; unread: number; invitations: Invitation[] };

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
  /** 작업을 끝낸 때와 결과를 공유한 때. 다시 작업 전·중으로 돌아가면 지워진다. */
  completedAt: number | null;
  sharedAt: number | null;
  checklists: Checklist[];
};

/** cards 는 열 안에서의 표시 순서대로 정렬되어 있다. */
export type Board = {
  id: string;
  name: string;
  parentId: string | null;
  role: Role;
  members: Member[];
  /** 승인을 기다리는 참여 요청 수. 관리자에게만 보인다. */
  requests: number;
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

/** 링크로 들어온 사람을 어떻게 할지. approve: 관리자 승인 후 참여, open: 바로 참여 */
export type LinkMode = "approve" | "open";

export type PendingInvite = { id: string; email: string; role: Role; expired: boolean; mail: "sending" | "sent" | "failed" };

/** 공유 창에서 관리자만 보는 정보 */
export type ShareInfo = {
  link: { token: string; mode: LinkMode } | null;
  invites: PendingInvite[];
  requests: User[];
  /** 다른 일정에서 이미 함께하고 있어 바로 추가할 수 있는 사람 */
  people: User[];
};

/** added: 바로 추가됨, invited: 초대 메일을 보내고 수락을 기다림, already: 이미 멤버, limited: 너무 자주 보냄 */
export type InviteOutcome = { email: string; status: "added" | "invited" | "already" | "limited" };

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
  kind:
    | "assigned" | "comment" | "delete_requested" | "restored" | "deleted"
    | "added" | "joined" | "declined" | "join_requested" | "join_approved";
  text: string | null;
  actorName: string | null;
  /** 일정에 대한 알림이면 null */
  cardId: string | null;
  cardTitle: string | null;
  scheduleId: string;
  scheduleName: string;
  /** 카드가 지워졌으면 열 수 없다. */
  gone: boolean;
  createdAt: number;
  unread: boolean;
};

export type TrashedCard = { id: string; title: string; deletedAt: number };
