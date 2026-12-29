import type { ReactNode } from 'react';

const STROKED: Record<string, ReactNode> = {
  plus: <path d="M12 5v14M5 12h14" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v6M12 7.4v.2" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6L6 18" />,
  left: <path d="M15 5l-7 7 7 7" />,
  right: <path d="M9 5l7 7-7 7" />,
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-3.6-3.6" />
    </>
  ),
  settings: (
    <>
      <path d="M4 7h9M19 7h1M4 17h3M13 17h7" />
      <circle cx="16" cy="7" r="2.5" />
      <circle cx="10" cy="17" r="2.5" />
    </>
  ),
  sound: (
    <>
      <path d="M4 9.5v5h3.5L12 18V6L7.5 9.5H4z" />
      <path d="M15.5 9a4.5 4.5 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11" />
    </>
  ),
  muted: (
    <>
      <path d="M4 9.5v5h3.5L12 18V6L7.5 9.5H4z" />
      <path d="M16 9.5l5 5M21 9.5l-5 5" />
    </>
  ),
  like: (
    <path d="M7 10.5V20H4.5a.5.5 0 0 1-.5-.5V11a.5.5 0 0 1 .5-.5H7zm0 0l3.8-6.2a1.6 1.6 0 0 1 2.9 1.2L13 9.5h5a2 2 0 0 1 2 2.4l-1.2 6.5A2 2 0 0 1 16.8 20H7" />
  ),
  external: <path d="M14 5h5v5M19 5l-8 8M10 6H7a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-3" />,
  trash: <path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12" />,
};

const FILLED: Record<string, ReactNode> = {
  play: <path d="M8 5.6v12.8a1 1 0 0 0 1.5.86l10.6-6.4a1 1 0 0 0 0-1.72L9.5 4.74A1 1 0 0 0 8 5.6z" />,
};

export type IconName =
  | 'plus'
  | 'check'
  | 'info'
  | 'close'
  | 'left'
  | 'right'
  | 'search'
  | 'settings'
  | 'sound'
  | 'muted'
  | 'like'
  | 'external'
  | 'trash'
  | 'play';

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  const filled = FILLED[name];
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill={filled ? 'currentColor' : 'none'}
      stroke={filled ? 'none' : 'currentColor'}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {filled ?? STROKED[name]}
    </svg>
  );
}
