import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import type { Role, User } from "../types.ts";
import { CODE_TTL, RESET_TTL } from "./auth.ts";
import { AppError, INVITE_TTL } from "./store.ts";

const holder = globalThis as typeof globalThis & { __gerberaMail?: Transporter };

function transport(): Transporter | null {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD } = process.env;
  if (!SMTP_HOST) return null;
  return (holder.__gerberaMail ??= nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT ?? 587),
    // 인증 정보를 보낼 때는 반드시 암호화한다.
    ...(SMTP_USER && { auth: { user: SMTP_USER, pass: SMTP_PASSWORD }, requireTLS: true }),
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  }));
}

const escape = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

type Mail = { subject: string; lines: string[]; code?: string; link?: { label: string; url: string } };

async function send(to: string, { subject, lines, code, link }: Mail) {
  const text = [...lines, code, link && `${link.label}: ${link.url}`].filter(Boolean).join("\n\n");
  const html = `<!doctype html><html lang="ko"><body style="margin:0;padding:40px 24px;font-family:-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;font-size:15px;line-height:1.7;color:#1d1a1b">
<div style="max-width:440px;margin:0 auto">
<p style="margin:0 0 28px;font-weight:600;color:#d4234f">Gerbera</p>
${lines.map((line) => `<p style="margin:0 0 14px">${escape(line)}</p>`).join("\n")}
${code ? `<p style="margin:24px 0;font-size:30px;font-weight:600;letter-spacing:6px">${code}</p>` : ""}
${link ? `<p style="margin:28px 0"><a href="${escape(link.url)}" style="display:inline-block;padding:11px 20px;border-radius:8px;background:#1d1a1b;color:#ffffff;text-decoration:none;font-weight:500">${escape(link.label)}</a></p>` : ""}
</div></body></html>`;

  const mailer = transport();
  if (!mailer) {
    if (process.env.NODE_ENV === "production") throw new Error("SMTP_HOST 가 설정되지 않았습니다.");
    console.log(`\n[메일] ${to} — ${subject}\n${text}\n`);
    return;
  }
  try {
    await mailer.sendMail({ from: { name: "Gerbera", address: process.env.MAIL_FROM ?? "no-reply@klr.kr" }, to, subject, text, html });
  } catch (error) {
    console.error("메일 발송 실패", error);
    throw new AppError(502, "메일을 보내지 못했어요. 주소를 확인하고 잠시 후 다시 해 주세요.");
  }
}

/** 요청의 Host 를 믿지 않는다. 믿으면 재설정 링크를 공격자의 주소로 바꿔 보낼 수 있다. */
const url = (path: string) => new URL(path, process.env.APP_URL ?? "http://localhost:3000").href;
const minutes = (ms: number) => `${ms / 60_000}분`;

export const sendCode = (to: string, code: string) =>
  send(to, {
    subject: `인증 번호 ${code}`,
    lines: ["아래 번호를 Gerbera 화면에 입력해 주세요.", `${minutes(CODE_TTL)} 동안 쓸 수 있어요. 요청한 적이 없다면 이 메일은 무시해도 됩니다.`],
    code,
  });

export const sendAlreadyJoined = (to: string) =>
  send(to, {
    subject: "이미 가입된 이메일이에요",
    lines: [
      "방금 이 이메일로 새 계정을 만들려는 요청이 있었지만, 이미 계정이 있어요.",
      "로그인해 주세요. 비밀번호가 기억나지 않으면 로그인 화면에서 다시 정할 수 있어요. 본인이 요청한 것이 아니라면 무시해도 됩니다.",
    ],
    link: { label: "로그인", url: url("/login") },
  });

export const sendReset = (to: string, token: string) =>
  send(to, {
    subject: "비밀번호 다시 정하기",
    lines: ["아래 버튼을 눌러 새 비밀번호를 정해 주세요.", `${minutes(RESET_TTL)} 동안 한 번만 쓸 수 있어요. 요청한 적이 없다면 무시해도 되고, 비밀번호는 바뀌지 않습니다.`],
    link: { label: "새 비밀번호 정하기", url: url(`/reset/${token}`) },
  });

export const sendPasswordChanged = (to: string) =>
  send(to, {
    subject: "비밀번호가 바뀌었어요",
    lines: ["계정의 비밀번호가 방금 바뀌었고, 다른 기기에서는 로그아웃되었어요.", "본인이 바꾼 것이 아니라면 바로 비밀번호를 다시 정해 주세요."],
    link: { label: "비밀번호 다시 정하기", url: url("/forgot") },
  });

export const sendEmailChanged = (to: string, next: string) =>
  send(to, {
    subject: "로그인 이메일이 바뀌었어요",
    lines: [`계정의 이메일이 ${next} 로 바뀌었어요. 앞으로는 새 이메일로 로그인해 주세요.`],
  });

/** 남이 지은 이름이 메일 앱에서 링크로 바뀌지 않게 한다. 초대 메일을 피싱에 쓰지 못하도록. */
const inert = (text: string) => text.replace(/[\r\n]+/g, " ").replace(/([.:/@])(?=\S)/g, "$1\u2060");
const by = (user: User) => `${inert(user.name)} 님(${user.email})`;

export const sendInvite = (to: string, inviter: User, schedule: string, role: Role, token: string) =>
  send(to, {
    subject: `${inert(inviter.name)} 님이 ‘${inert(schedule)}’ 일정에 초대했어요`,
    lines: [
      `${by(inviter)}이 Gerbera 의 ‘${inert(schedule)}’ 일정에 ${role === "manager" ? "관리자" : "멤버"}로 초대했어요.`,
      `계정이 없어도 이 이메일로 바로 만들 수 있어요. 초대는 ${INVITE_TTL / 86_400_000}일 동안 유효해요. 모르는 사람의 초대라면 무시해도 됩니다.`,
    ],
    link: { label: "초대 확인하기", url: url(`/invite/${token}`) },
  });

export const sendAdded = (to: string, inviter: User, schedule: string, scheduleId: string) =>
  send(to, {
    subject: `${inert(inviter.name)} 님이 ‘${inert(schedule)}’ 일정에 추가했어요`,
    lines: [`${by(inviter)}이 ‘${inert(schedule)}’ 일정에 추가했어요. 지금부터 함께 볼 수 있어요.`],
    link: { label: "일정 열기", url: url(`/s/${scheduleId}`) },
  });

export const sendJoinRequest = (to: string, requester: User, schedule: string, scheduleId: string) =>
  send(to, {
    subject: `${inert(requester.name)} 님이 ‘${inert(schedule)}’ 일정에 참여를 요청했어요`,
    lines: [`${by(requester)}이 ‘${inert(schedule)}’ 일정에 참여하고 싶어 해요. 승인하기 전에는 아무것도 볼 수 없어요.`],
    link: { label: "요청 확인하기", url: url(`/s/${scheduleId}?share`) },
  });

export const sendApproved = (to: string, schedule: string, scheduleId: string) =>
  send(to, {
    subject: `‘${inert(schedule)}’ 일정에 참여할 수 있어요`,
    lines: [`관리자가 참여 요청을 승인했어요.`],
    link: { label: "일정 열기", url: url(`/s/${scheduleId}`) },
  });
