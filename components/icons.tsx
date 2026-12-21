import type { SVGProps } from "react";
import type { Status } from "@/lib/types";

function Svg(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden {...props}
    />
  );
}
type P = SVGProps<SVGSVGElement>;

export const Plus = (p: P) => <Svg {...p}><path d="M8 3.5v9M3.5 8h9" /></Svg>;
export const Close = (p: P) => <Svg {...p}><path d="m4 4 8 8M12 4l-8 8" /></Svg>;
export const Check = (p: P) => <Svg {...p}><path d="m3.5 8.5 3 3 6-7" /></Svg>;
export const Chevron = (p: P) => <Svg {...p}><path d="m6 4 4 4-4 4" /></Svg>;
export const Back = (p: P) => <Svg {...p}><path d="M10 3.5 5.5 8l4.5 4.5" /></Svg>;
export const Dots = (p: P) => (
  <Svg {...p} fill="currentColor" stroke="none">
    <circle cx="3.5" cy="8" r="1.2" /><circle cx="8" cy="8" r="1.2" /><circle cx="12.5" cy="8" r="1.2" />
  </Svg>
);
export const Menu = (p: P) => <Svg {...p}><path d="M2.5 5h11M2.5 11h11" /></Svg>;
export const Search = (p: P) => <Svg {...p}><circle cx="7" cy="7" r="4.2" /><path d="m10.2 10.2 3.3 3.3" /></Svg>;
export const Inbox = (p: P) => <Svg {...p}><path d="M2.5 9.5 4.3 3.5h7.4l1.8 6v3h-11zM2.5 9.5h3l1 1.5h3l1-1.5h3" /></Svg>;
export const Folder = (p: P) => <Svg {...p}><path d="M2 4.5a1 1 0 0 1 1-1h3l1.5 1.7H13a1 1 0 0 1 1 1v5.3a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z" /></Svg>;
export const FolderOpen = (p: P) => (
  <Svg {...p}><path d="M2 12V4.5a1 1 0 0 1 1-1h3l1.5 1.7H12a1 1 0 0 1 1 1V7M2 12l1.6-4.4A1 1 0 0 1 4.5 7h9a.8.8 0 0 1 .7 1.1l-1.4 3.7a1 1 0 0 1-.9.7H2.6A.6.6 0 0 1 2 12z" /></Svg>
);
export const ToCard = (p: P) => <Svg {...p}><path d="M9 3h4v4M13 3 7.5 8.5M11.5 9.5V12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5.5a1 1 0 0 1 1-1h2.5" /></Svg>;
export const Calendar = (p: P) => <Svg {...p}><rect x="2.5" y="3.5" width="11" height="10" rx="1.5" /><path d="M2.5 6.8h11M5.5 2v2.5M10.5 2v2.5" /></Svg>;
export const People = (p: P) => <Svg {...p}><circle cx="6" cy="5.5" r="2.3" /><path d="M1.8 13c.3-2.4 2-3.7 4.2-3.7s3.9 1.3 4.2 3.7M10.5 3.4a2.2 2.2 0 0 1 0 4.2M12 9.8c1.3.5 2 1.6 2.2 3.2" /></Svg>;
export const Link = (p: P) => <Svg {...p}><path d="M6.7 9.3a2.5 2.5 0 0 0 3.6 0l2.2-2.2a2.5 2.5 0 0 0-3.6-3.6L8 4.4M9.3 6.7a2.5 2.5 0 0 0-3.6 0L3.5 8.9a2.5 2.5 0 0 0 3.6 3.6l.9-.9" /></Svg>;
export const Eye = (p: P) => <Svg {...p}><path d="M1.5 8S3.8 3.8 8 3.8 14.5 8 14.5 8 12.2 12.2 8 12.2 1.5 8 1.5 8z" /><circle cx="8" cy="8" r="1.9" /></Svg>;
export const EyeOff = (p: P) => <Svg {...p}><path d="M6.4 4c.5-.1 1-.2 1.6-.2 4.2 0 6.5 4.2 6.5 4.2s-.7 1.3-2 2.5M9.9 12c-.6.1-1.2.2-1.9.2C3.8 12.2 1.5 8 1.5 8s.9-1.7 2.6-2.9M2.5 2.5l11 11" /></Svg>;
export const Bell = (p: P) => <Svg {...p}><path d="M3 11.5c1-1 1.2-2 1.2-4.2a3.8 3.8 0 0 1 7.6 0c0 2.2.2 3.2 1.2 4.2zM6.6 13.5a1.5 1.5 0 0 0 2.8 0" /></Svg>;
export const Comment = (p: P) => <Svg {...p}><path d="M2.5 4.5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H7l-3 2.2v-2.2h-.5a1 1 0 0 1-1-1z" /></Svg>;
export const Mail = (p: P) => <Svg {...p}><rect x="2" y="3.5" width="12" height="9" rx="1.2" /><path d="m2.5 4.5 5.5 4 5.5-4" /></Svg>;
export const Parent = (p: P) => <Svg {...p}><path d="M3.5 3v4.5a2 2 0 0 0 2 2h7M9.5 6.5l3 3-3 3" /></Svg>;

/** 상태는 색이 아니라 모양으로 구분한다: 빈 원 → 반 찬 원 → 채운 체크 / 점선. */
export function StatusGlyph({ status, ...props }: P & { status: Status }) {
  switch (status) {
    case "todo":
      return <Svg {...props}><circle cx="8" cy="8" r="5.8" /></Svg>;
    case "doing":
      return (
        <Svg {...props}><circle cx="8" cy="8" r="5.8" /><path d="M8 4.7a3.3 3.3 0 0 1 0 6.6z" fill="currentColor" stroke="none" /></Svg>
      );
    case "done":
      return (
        <Svg {...props}>
          <circle cx="8" cy="8" r="6.5" fill="currentColor" stroke="none" />
          <path d="m5.3 8.2 1.9 1.9 3.5-4" stroke="var(--paper)" />
        </Svg>
      );
    case "shared":
      return (
        <Svg {...props}>
          <circle cx="8" cy="8" r="6.5" fill="currentColor" stroke="none" />
          <path d="m5.8 10.2 4.3-4.3M6.7 5.8h3.5v3.5" stroke="var(--paper)" />
        </Svg>
      );
    case "delete_requested":
      return (
        <Svg {...props} className={`text-gerbera ${props.className ?? ""}`}>
          <circle cx="8" cy="8" r="5.8" strokeDasharray="2.4 2.15" /><path d="M5.8 8h4.4" />
        </Svg>
      );
  }
}

export function Logo({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className="text-gerbera">
      {Array.from({ length: 8 }, (_, i) => (
        <ellipse key={i} cx="16" cy="7" rx="3.4" ry="6" fill="currentColor" transform={`rotate(${i * 45} 16 16)`} />
      ))}
      <circle cx="16" cy="16" r="4" fill="var(--paper)" />
    </svg>
  );
}

/** 카카오 심볼(말풍선). 카카오 로그인 버튼 가이드의 모양을 따른다. */
export function KakaoSymbol({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" aria-hidden>
      <path
        fill="currentColor"
        d="M9 1.6c-4.5 0-8.1 2.8-8.1 6.3 0 2.2 1.5 4.2 3.8 5.3l-.8 2.9c-.1.3.2.5.4.3l3.4-2.3c.4.1.9.1 1.3.1 4.5 0 8.1-2.8 8.1-6.3S13.5 1.6 9 1.6z"
      />
    </svg>
  );
}
