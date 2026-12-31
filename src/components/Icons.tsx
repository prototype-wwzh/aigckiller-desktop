import type { CSSProperties, ReactNode } from 'react';

const P: Record<string, ReactNode> = {
  home: (
    <>
      <path d="M3 10.2 12 3l9 7.2" />
      <path d="M5 9.5V20h14V9.5" />
      <path d="M9.5 20v-6h5v6" />
    </>
  ),
  tasks: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="3.5" />
      <path d="M8 9h8M8 13h8M8 17h5" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.6-3.6" />
    </>
  ),
  book: (
    <>
      <path d="M2.5 5h6a4 4 0 0 1 3.5 2 4 4 0 0 1 3.5-2h6v14h-6a4 4 0 0 0-3.5 2 4 4 0 0 0-3.5-2h-6z" />
      <path d="M12 7v14" />
    </>
  ),
  settings: (
    <>
      <path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h7M15 18h5" />
      <circle cx="15" cy="6" r="2" />
      <circle cx="9" cy="12" r="2" />
      <circle cx="13" cy="18" r="2" />
    </>
  ),
  minimize: <path d="M5 12h14" />,
  maximize: <rect x="5" y="5" width="14" height="14" rx="1.5" />,
  restore: (
    <>
      <rect x="4.5" y="8" width="11.5" height="11.5" rx="1.5" />
      <path d="M8 8V6.2A1.7 1.7 0 0 1 9.7 4.5h8A1.7 1.7 0 0 1 19.5 6.2v8A1.7 1.7 0 0 1 17.8 16H16" />
    </>
  ),
  x: <path d="M6 6l12 12M18 6 6 18" />,
  chevronRight: <path d="m9 6 6 6-6 6" />,
  chevronDown: <path d="m6 9 6 6 6-6" />,
  chevronLeft: <path d="m15 6-6 6 6 6" />,
  arrowLeft: <path d="M19 12H5M11 6l-6 6 6 6" />,
  arrowRight: <path d="M5 12h14M13 6l6 6-6 6" />,
  check: <path d="m5 12.6 4.4 4.4L19 7.4" />,
  checkCircle: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m8 12.4 2.8 2.8 5.2-5.6" />
    </>
  ),
  alert: (
    <>
      <path d="M12 4 2.8 19.5h18.4z" />
      <path d="M12 10v4.4" />
      <circle cx="12" cy="17" r="0.9" fill="currentColor" stroke="none" />
    </>
  ),
  alertCircle: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5v5.3" />
      <circle cx="12" cy="16.3" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5.3" />
      <circle cx="12" cy="7.8" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  upload: (
    <>
      <path d="M12 16V5" />
      <path d="m7.5 9 4.5-4.5L16.5 9" />
      <path d="M4 16.5V19a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2.5" />
    </>
  ),
  fileText: (
    <>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5" />
      <path d="M9 13h6M9 17h6" />
    </>
  ),
  fileZip: (
    <>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5" />
      <path d="M10 9.5h1M10 12h1M10 14.5h1" />
    </>
  ),
  filePdf: (
    <>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5" />
      <path d="M8.5 16.5c2-1 3.5-4.5 2.8-6.2-.8-1.6-2 .6-1.3 3 .7 2.7 3 3.3 4.5 2.2" />
    </>
  ),
  fileHtml: (
    <>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5" />
      <path d="m10 12.5-2 2 2 2M14 12.5l2 2-2 2" />
    </>
  ),
  folder: (
    <>
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    </>
  ),
  trash: (
    <>
      <path d="M4 7h16" />
      <path d="M9 7V5.2A1.2 1.2 0 0 1 10.2 4h3.6A1.2 1.2 0 0 1 15 5.2V7" />
      <path d="M6.5 7l.9 12a2 2 0 0 0 2 1.8h5.2a2 2 0 0 0 2-1.8l.9-12" />
      <path d="M10 11.2v5.3M14 11.2v5.3" />
    </>
  ),
  refresh: (
    <>
      <path d="M20 11a8 8 0 0 0-14.6-3.5L4 9" />
      <path d="M4 4v5h5" />
      <path d="M4 13a8 8 0 0 0 14.6 3.5L20 15" />
      <path d="M20 20v-5h-5" />
    </>
  ),
  sparkles: (
    <>
      <path d="m11 4 1.8 4.7L17.5 10.5l-4.7 1.8L11 17l-1.8-4.7L4.5 10.5l4.7-1.8z" />
      <path d="M18.5 15.5 19.3 17.7 21.5 18.5 19.3 19.3 18.5 21.5 17.7 19.3 15.5 18.5 17.7 17.7z" />
    </>
  ),
  wand: (
    <>
      <path d="M4 20h4L19 9a2.12 2.12 0 0 0-3-3L5 17z" />
      <path d="m13.5 6.5 4 4" />
      <path d="M5 4v3M3.5 5.5h3M19 16v3M17.5 17.5h3" />
    </>
  ),
  download: (
    <>
      <path d="M12 4v11" />
      <path d="m7.5 11 4.5 4.5 4.5-4.5" />
      <path d="M4.5 19.5h15" />
    </>
  ),
  eye: (
    <>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="2.8" />
    </>
  ),
  eyeOff: (
    <>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="2.8" />
      <path d="M4 4l16 16" />
    </>
  ),
  external: (
    <>
      <path d="M14 4h6v6" />
      <path d="M20 4 11 13" />
      <path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" />
    </>
  ),
  cpu: (
    <>
      <rect x="6" y="6" width="12" height="12" rx="2.2" />
      <rect x="9.6" y="9.6" width="4.8" height="4.8" rx="1" />
      <path d="M9 2.8V6M15 2.8V6M9 18v3.2M15 18v3.2M2.8 9H6M2.8 15H6M18 9h3.2M18 15h3.2" />
    </>
  ),
  key: (
    <>
      <circle cx="8" cy="15.5" r="3.8" />
      <path d="m10.8 12.7 8.7-8.7 2.3 2.3-1.8 1.8 1.4 1.4-2.3 2.3-1.4-1.4-2.6 2.6" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2.2M12 19.3v2.2M4.6 4.6 6.2 6.2M17.8 17.8l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.6 19.4 6.2 17.8M17.8 6.2l1.6-1.6" />
    </>
  ),
  moon: <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z" />,
  monitor: (
    <>
      <rect x="3" y="4.5" width="18" height="12.5" rx="2" />
      <path d="M8.5 20h7M12 17v3" />
    </>
  ),
  stop: <rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor" stroke="none" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3.2 2" />
    </>
  ),
  scissors: (
    <>
      <circle cx="6.5" cy="7" r="2.8" />
      <circle cx="6.5" cy="17" r="2.8" />
      <path d="M8.8 8.8 20 19M8.8 15.2 20 5" />
    </>
  ),
  layers: (
    <>
      <path d="m12 3 9 5-9 5-9-5z" />
      <path d="m3 12.5 9 5 9-5" />
      <path d="m3 16.5 9 5 9-5" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3 5 6v5.5c0 4.6 3 8 7 9.5 4-1.5 7-4.9 7-9.5V6z" />
      <path d="m9 12 2.2 2.2L15.5 10" />
    </>
  ),
  terminal: (
    <>
      <path d="m5 7 5 5-5 5" />
      <path d="M12.5 17H19" />
    </>
  ),
  copy: (
    <>
      <rect x="8" y="8" width="12" height="12" rx="2.2" />
      <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
    </>
  ),
  rotateCcw: (
    <>
      <path d="M4 11a8 8 0 0 1 14-4.5" />
      <path d="M4 5v6h6" />
      <path d="M4 13a8 8 0 0 0 13 4.5" />
    </>
  ),
  more: (
    <>
      <circle cx="5.5" cy="12" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="18.5" cy="12" r="1.4" fill="currentColor" stroke="none" />
    </>
  ),
  circleDot: <circle cx="12" cy="12" r="3.2" fill="currentColor" stroke="none" />,
  help: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.4 9.3a2.7 2.7 0 1 1 3.9 2.4c-.8.5-1.3 1.1-1.3 2.1" />
      <circle cx="12" cy="17.1" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  lightbulb: (
    <>
      <path d="M9.2 18h5.6M10 21h4" />
      <path d="M8.6 14.6a6 6 0 1 1 6.8 0c-.5.4-.8.9-.8 1.4H9.4c0-.5-.3-1-.8-1.4z" />
    </>
  ),
  bookOpen: (
    <>
      <path d="M12 6.5C10.8 5.4 9.2 5 7.5 5H3.5v13h4c1.7 0 3.3.4 4.5 1.5 1.2-1.1 2.8-1.5 4.5-1.5h4V5h-4c-1.7 0-3.3.4-4.5 1.5z" />
      <path d="M12 6.5V19.5" />
    </>
  ),
};

export type IconName = keyof typeof P;

export function Icon({
  name,
  size = 18,
  stroke = 1.8,
  className,
  style,
}: {
  name: IconName | string;
  size?: number;
  stroke?: number;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <svg
      className={className}
      style={style}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {P[name] ?? null}
    </svg>
  );
}

/** 应用标志：与 icon.png 同一套几何（渐变圆角方块 + K 字标） */
export function LogoMark({ size = 20, className }: { size?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" style={{ flex: 'none' }}>
      <defs>
        <linearGradient id="acg-mark-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#5C72FF" />
          <stop offset="1" stopColor="#2934C4" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="14.5" fill="url(#acg-mark-bg)" />
      <path d="M21.4 18.2v27.6" stroke="#fff" strokeWidth="6" strokeLinecap="round" fill="none" />
      <path d="M29 32.3 42.8 18.2" stroke="#FF6F61" strokeWidth="6" strokeLinecap="round" fill="none" />
      <path d="M29 32.3 43 45.8" stroke="#fff" strokeWidth="6" strokeLinecap="round" fill="none" />
    </svg>
  );
}
