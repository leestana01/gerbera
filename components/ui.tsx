"use client";

import { Dialog as RDialog, DropdownMenu } from "radix-ui";
import {
  useEffect, useRef, useState, type ComponentProps, type KeyboardEvent, type ReactNode,
} from "react";
import { dismissToast, useToast } from "@/lib/client/toast";
import { STATUS_LABEL, STATUSES, type Status, type User } from "@/lib/types";
import { Check, Close, StatusGlyph } from "./icons";

export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");

/** 한글 조합을 끝내는 Enter 는 제출이 아니다. */
export const isSubmitKey = (e: KeyboardEvent) =>
  e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229;

/* ── 사람 ───────────────────────────────────────────────────────────── */

export function Avatar({ user, size = 20 }: { user: Pick<User, "id" | "name">; size?: number }) {
  const hue = (parseInt(user.id.slice(0, 6), 36) * 47) % 360;
  return (
    <span
      title={user.name}
      className="inline-grid flex-none place-items-center rounded-full font-semibold select-none"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.48,
        background: `light-dark(oklch(0.91 0.045 ${hue}), oklch(0.38 0.05 ${hue}))`,
        color: `light-dark(oklch(0.38 0.07 ${hue}), oklch(0.9 0.04 ${hue}))`,
      }}
    >
      {[...user.name][0]?.toUpperCase()}
    </span>
  );
}

export function Avatars({ users, max = 3, size = 20 }: { users: User[]; max?: number; size?: number }) {
  if (users.length === 0) return null;
  const shown = users.length > max ? users.slice(0, max - 1) : users;
  return (
    <span className="flex flex-none items-center" role="img" aria-label={`담당자 ${users.map((u) => u.name).join(", ")}`}>
      {shown.map((u, i) => (
        <span key={u.id} className="rounded-full ring-2 ring-paper" style={{ marginLeft: i ? -5 : 0 }}>
          <Avatar user={u} size={size} />
        </span>
      ))}
      {shown.length < users.length && (
        <span className="ml-1 text-xs text-soft tabular-nums">+{users.length - shown.length}</span>
      )}
    </span>
  );
}

/* ── 글자 편집 ──────────────────────────────────────────────────────── */

type EditableProps = Omit<ComponentProps<"textarea">, "value" | "onChange" | "onBlur"> & {
  value: string;
  onCommit: (value: string) => void;
  /** 여러 줄 허용 (Enter 로 저장하지 않음, 빈 값 허용) */
  multiline?: boolean;
};

/** 보이는 글자가 곧 입력창. 초점이 떠나거나 화면이 닫히면 저장한다. */
export function Editable({ value, onCommit, multiline, className, ...props }: EditableProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const latest = useRef({ draft, value, onCommit });
  useEffect(() => {
    latest.current = { draft, value, onCommit };
  });

  const flush = () => {
    const { draft, value, onCommit } = latest.current;
    if (draft === null) return;
    latest.current.draft = null;
    const next = draft.trim();
    if (next !== value && (next || multiline)) onCommit(next);
  };
  const flushRef = useRef(flush);
  useEffect(() => {
    flushRef.current = flush;
  });
  // 화면이 닫히거나 숨겨질 때(Next 는 이전 화면을 숨긴 채 유지한다)도 저장한다.
  useEffect(
    () => () => {
      flushRef.current();
      setDraft(null);
    },
    [],
  );

  return (
    <textarea
      rows={1}
      {...props}
      value={draft ?? value}
      onChange={(e) => setDraft(multiline ? e.target.value : e.target.value.replace(/\n/g, " "))}
      onBlur={() => {
        flush();
        setDraft(null);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.nativeEvent.isComposing) {
          e.stopPropagation();
          e.currentTarget.blur();
        } else if (!multiline && isSubmitKey(e)) {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      className={cx("block w-full resize-none bg-transparent field-sizing-content", className)}
    />
  );
}

/** Enter 로 추가하고, 이어서 바로 다음 것을 입력할 수 있다. */
export function AddInput({
  onAdd, className, ...props
}: Omit<ComponentProps<"input">, "onChange" | "value"> & { onAdd: (value: string) => void }) {
  const [value, setValue] = useState("");
  return (
    <input
      maxLength={200}
      enterKeyHint="done"
      autoComplete="off"
      {...props}
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        if (isSubmitKey(e)) {
          e.preventDefault();
          if (value.trim()) onAdd(value.trim());
          setValue("");
        } else if (e.key === "Escape" && !e.nativeEvent.isComposing) {
          e.stopPropagation();
          setValue("");
          e.currentTarget.blur();
        }
        props.onKeyDown?.(e);
      }}
      className={cx("w-full min-w-0 bg-transparent", className)}
    />
  );
}

/* ── 메뉴 ───────────────────────────────────────────────────────────── */

export function Popup({
  trigger, children, align = "start",
}: {
  trigger: ReactNode;
  children: ReactNode;
  align?: "start" | "end";
}) {
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align={align}
          sideOffset={4}
          collisionPadding={8}
          onClick={(e) => e.stopPropagation()}
          className="z-60 max-h-(--radix-dropdown-menu-content-available-height) min-w-44 animate-fade overflow-y-auto rounded-lg border border-line bg-raised p-1 shadow-[0_8px_30px_rgb(0_0_0/0.12)]"
        >
          {children}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

const menuRow =
  "flex min-h-8 items-center gap-2.5 rounded-md px-2 py-1 select-none data-highlighted:bg-hover pointer-coarse:min-h-11 data-disabled:opacity-45";

export function MenuItem({ danger, className, ...props }: ComponentProps<typeof DropdownMenu.Item> & { danger?: boolean }) {
  return <DropdownMenu.Item {...props} className={cx(menuRow, danger && "text-gerbera", className)} />;
}

export function MenuCheck({ children, ...props }: ComponentProps<typeof DropdownMenu.CheckboxItem>) {
  return (
    <DropdownMenu.CheckboxItem {...props} onSelect={(e) => e.preventDefault()} className={menuRow}>
      {children}
      <span className="ml-auto w-4">{props.checked && <Check />}</span>
    </DropdownMenu.CheckboxItem>
  );
}

export const MenuLine = () => <DropdownMenu.Separator className="mx-2 my-1 h-px bg-line" />;

export function StatusMenu({ status, onSelect, children }: {
  status: Status;
  onSelect: (status: Status) => void;
  children: ReactNode;
}) {
  return (
    <Popup trigger={children}>
      <DropdownMenu.RadioGroup value={status} onValueChange={(v) => v !== status && onSelect(v as Status)}>
        {STATUSES.map((s) => (
          <DropdownMenu.RadioItem key={s} value={s} className={menuRow}>
            <StatusGlyph status={s} />
            {STATUS_LABEL[s]}
            <span className="ml-auto w-4">{s === status && <Check />}</span>
          </DropdownMenu.RadioItem>
        ))}
      </DropdownMenu.RadioGroup>
    </Popup>
  );
}

/* ── 대화상자 ───────────────────────────────────────────────────────── */

export function Dialog({
  open, onClose, title, hideTitle, children, className,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  hideTitle?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <RDialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <RDialog.Portal>
        <RDialog.Overlay className="fixed inset-0 z-50 animate-fade bg-black/25 dark:bg-black/50" />
        <RDialog.Content
          aria-describedby={undefined}
          className={cx(
            "fixed top-[12dvh] left-1/2 z-50 flex max-h-[76dvh] w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 animate-rise flex-col rounded-xl bg-raised shadow-[0_20px_60px_rgb(0_0_0/0.2)]",
            className,
          )}
        >
          <div className={cx("flex items-center justify-between px-5 pt-4 pb-2", hideTitle && "sr-only")}>
            <RDialog.Title className="text-base font-semibold">{title}</RDialog.Title>
            <RDialog.Close className="icon-btn -mr-1.5" aria-label="닫기"><Close /></RDialog.Close>
          </div>
          {children}
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}

export function Confirm({
  open, onClose, title, body, action, onConfirm, typeToConfirm,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  body: ReactNode;
  action: string;
  onConfirm: () => void;
  /** 되돌릴 수 없고 영향이 큰 일은 이 글자를 그대로 적어야 실행된다. */
  typeToConfirm?: string;
}) {
  const [typed, setTyped] = useState("");
  const close = () => {
    setTyped("");
    onClose();
  };
  return (
    <Dialog open={open} onClose={close} title={title} className="max-w-sm">
      <p className="px-5 text-soft">{body}</p>
      {typeToConfirm && (
        <label className="mx-5 mt-4 block text-soft">
          확인을 위해 <span className="font-medium text-ink">{typeToConfirm}</span> 을(를) 적어 주세요
          <input autoFocus autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} className="field text-ink" />
        </label>
      )}
      <div className="flex justify-end gap-1 p-4 pt-5">
        <button className="btn text-soft hover:bg-hover" onClick={close}>취소</button>
        <button
          disabled={typeToConfirm !== undefined && typed.trim() !== typeToConfirm.trim()}
          className="btn bg-gerbera text-paper hover:opacity-90"
          onClick={() => {
            close();
            onConfirm();
          }}
        >
          {action}
        </button>
      </div>
    </Dialog>
  );
}

export function Toaster() {
  const message = useToast();
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-70 flex justify-center">
      {message && (
        <p key={message.id} className="flex animate-rise items-center gap-4 rounded-lg bg-ink px-4 py-2.5 text-paper shadow-lg">
          {message.text}
          {message.action && (
            <button
              className="pointer-events-auto relative flex-none font-semibold underline underline-offset-4 after:absolute after:-inset-3"
              onClick={() => {
                const { run } = message.action!;
                dismissToast();
                run();
              }}
            >
              {message.action.label}
            </button>
          )}
        </p>
      )}
    </div>
  );
}
