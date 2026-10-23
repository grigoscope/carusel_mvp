import type { SVGProps } from "react";

export function SwipeMark({size=38,...rest}: SVGProps<SVGSVGElement> & {size?:number}) {
  return <svg viewBox="0 0 48 48" width={size} height={size} role="img"
    aria-label="SwipeLab" {...rest}>
    <defs>
      <linearGradient id="swipelab-ink" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#684534"/>
        <stop offset="1" stopColor="#bd8665"/>
      </linearGradient>
    </defs>
    <rect x="4" y="4" width="40" height="40" rx="13" fill="url(#swipelab-ink)"/>
    <rect x="12" y="11" width="19" height="24" rx="4" fill="#f9eee1" opacity=".42"
      transform="rotate(-12 21 23)"/>
    <rect x="16" y="12" width="19" height="24" rx="4" fill="#fff8ef" stroke="#fff8ef" strokeWidth="1.2"
      transform="rotate(7 25 24)"/>
    <path d="M20.3 24.5c2.6 2.4 6 2.6 9.7.7" fill="none" stroke="#8e5741"
      strokeWidth="3" strokeLinecap="round"/>
    <path d="m28.7 19.5 1-3.1 3.1-1-3.1-1-1-3.1-1 3.1-3.1 1 3.1 1z"
      fill="#deac74"/>
  </svg>;
}

export function SwipeWordmark() {
  return <span className="swipelab-wordmark">Swipe<span>Lab</span></span>;
}
