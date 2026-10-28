import type { SVGProps, ReactNode } from "react";

/** One consistent 24px outline icon family, shared by every SwipeLab surface. */
export type IconName =
  | "plus" | "search" | "download" | "upload" | "copy" | "trash" | "star"
  | "chevron-down" | "chevron-up" | "chevron-left" | "chevron-right"
  | "arrow-left" | "arrow-right" | "close" | "mic" | "mic-off"
  | "sparkles" | "undo" | "redo" | "pencil" | "rotate-ccw" | "crown" | "image"
  | "file" | "files" | "file-text" | "check" | "play" | "stop" | "info" | "user";

export function Icon({name, size=18, filled=false, ...rest}: SVGProps<SVGSVGElement> & {
  name: IconName; size?: number; filled?: boolean;
}) {
  const paths: Record<IconName, ReactNode> = {
    plus:<path d="M12 5v14M5 12h14"/>,
    search:<><circle cx="10.8" cy="10.8" r="6.6"/><path d="m16 16 5 5"/></>,
    download:<><path d="M12 3v12m-4-4 4 4 4-4M4 17v3h16v-3"/></>,
    upload:<><path d="M12 17V4m-4 4 4-4 4 4M4 17v3h16v-3"/></>,
    copy:<><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></>,
    trash:<><path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 11v6m4-6v6"/></>,
    star:<path d="m12 2 3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2Z"/>,
    "chevron-down":<path d="m6 9 6 6 6-6"/>,
    "chevron-up":<path d="m6 15 6-6 6 6"/>,
    "chevron-left":<path d="m15 6-6 6 6 6"/>,
    "chevron-right":<path d="m9 6 6 6-6 6"/>,
    "arrow-left":<path d="M19 12H5m6-6-6 6 6 6"/>,
    "arrow-right":<path d="M5 12h14m-6-6 6 6-6 6"/>,
    close:<path d="M6 6 18 18M18 6 6 18"/>,
    mic:<><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5.5 10v2a6.5 6.5 0 0 0 13 0v-2M12 18.5V22m-4 0h8"/></>,
    "mic-off":<><path d="m3 3 18 18M9 9v3a3 3 0 0 0 5.1 2.1M15 9V5a3 3 0 0 0-5.1-2.1M5.5 10v2a6.5 6.5 0 0 0 11 4.7M18.5 10v2c0 1.3-.4 2.5-1 3.5M12 18.5V22m-4 0h8"/></>,
    sparkles:<><path d="m12 2 2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2L12 2Z"/><path d="m19 2 .5 1.5L21 4l-1.5.5L19 6l-.5-1.5L17 4l1.5-.5L19 2Z"/></>,
    undo:<><path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-2"/></>,
    redo:<><path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h2"/></>,
    pencil:<><path d="m4 20 4.5-1L20 7.5a2.2 2.2 0 0 0-3.5-3.5L5 15.5 4 20ZM14.5 6l3.5 3.5"/></>,
    "rotate-ccw":<><path d="M3 10a9 9 0 1 1 1.8 7"/><path d="M3 4v6h6"/></>,
    crown:<><path d="m2 7 5 4 5-7 5 7 5-4-2 12H4L2 7Zm2 12h16v2H4z"/></>,
    image:<><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.4"/><path d="m4 18 6-6 3 3 2.5-2.5L20 17"/></>,
    file:<><path d="M6 2h8l5 5v15H6zM14 2v5h5"/></>,
    files:<><path d="M8 4h8l4 4v13H8zM16 4v4h4M4 17V2h8"/></>,
    "file-text":<><path d="M6 2h8l5 5v15H6zM14 2v5h5M9 12h7M9 16h7"/></>,
    check:<path d="m4 12 5 5L20 6"/>,
    play:<path d="m8 5 11 7-11 7V5Z"/>,
    stop:<rect x="6" y="6" width="12" height="12" rx="2"/>,
    info:<><circle cx="12" cy="12" r="10"/><path d="M12 11v6m0-10v1"/></>,
    user:<><circle cx="12" cy="8" r="4"/><path d="M5 21a7 7 0 0 1 14 0"/></>
  };
  return <svg viewBox="0 0 24 24" width={size} height={size} fill={filled ? "currentColor" : "none"}
    stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"
    aria-hidden="true" focusable="false" {...rest}>{paths[name]}</svg>;
}
