"use client";

import { useRouter } from "next/navigation";
import { useDeferredValue, useState } from "react";
import { useRemote } from "@/lib/client/data";
import { STATUS_LABEL, type SearchHit } from "@/lib/types";
import { Folder, Search, StatusGlyph } from "./icons";
import { pathOf, useSession } from "./session";
import { cx, Dialog, isSubmitKey } from "./ui";

export function Finder({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="찾기" hideTitle className="max-w-lg">
      <FinderBody onClose={onClose} />
    </Dialog>
  );
}

function FinderBody({ onClose }: { onClose: () => void }) {
  const { schedules } = useSession();
  const router = useRouter();
  const [text, setText] = useState("");
  const [cursor, setCursor] = useState(0);
  const query = useDeferredValue(text.trim());
  const { data: cards = [], isLoading } = useRemote<SearchHit[]>(query ? `/api/search?q=${encodeURIComponent(query)}` : null);

  const results = [
    ...schedules
      .filter((s) => s.name.toLowerCase().includes(query.toLowerCase()))
      .slice(0, query ? 6 : 12)
      .map((s) => ({
        key: s.id,
        href: `/s/${s.id}`,
        icon: <Folder className="flex-none text-soft" />,
        title: s.name,
        note: pathOf(schedules, s.id).slice(0, -1).map((p) => p.name).join(" / "),
      })),
    ...(query ? cards : []).map((c) => ({
      key: c.id,
      href: `/s/${c.scheduleId}?card=${c.id}`,
      icon: <StatusGlyph status={c.status} className="flex-none text-soft" aria-label={STATUS_LABEL[c.status]} />,
      title: c.title,
      note: c.scheduleName,
    })),
  ];
  const active = Math.min(cursor, results.length - 1);
  const go = (href: string) => {
    onClose();
    router.push(href);
  };

  return (
    <>
      <div className="flex items-center gap-3 border-b border-line px-4">
        <Search className="flex-none text-faint" />
        <input
          autoFocus
          role="combobox"
          aria-expanded
          aria-controls="finder-results"
          aria-activedescendant={results[active] && `find-${results[active].key}`}
          aria-label="일정과 카드 찾기"
          placeholder="일정이나 카드 찾기"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setCursor(0);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setCursor(Math.max(0, Math.min(results.length - 1, active + (e.key === "ArrowDown" ? 1 : -1))));
            } else if (isSubmitKey(e) && results[active]) go(results[active].href);
          }}
          className="h-13 flex-1 bg-transparent text-base"
        />
      </div>
      <ul id="finder-results" role="listbox" className="scroll-quiet min-h-0 overflow-y-auto p-2">
        {results.map((r, i) => (
          <li
            key={r.key}
            id={`find-${r.key}`}
            role="option"
            aria-selected={i === active}
            ref={i === active ? (el) => el?.scrollIntoView({ block: "nearest" }) : undefined}
            onClick={() => go(r.href)}
            onMouseMove={() => setCursor(i)}
            className={cx("flex min-h-9 cursor-pointer items-center gap-3 rounded-md px-2 pointer-coarse:min-h-11", i === active && "bg-hover")}
          >
            {r.icon}
            <span className="truncate">{r.title}</span>
            <span className="ml-auto max-w-[40%] flex-none truncate text-xs text-faint">{r.note}</span>
          </li>
        ))}
        {results.length === 0 && !isLoading && <li className="px-2 py-6 text-center text-soft">찾는 내용이 없어요.</li>}
      </ul>
    </>
  );
}
