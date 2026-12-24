import React from 'react';
import { PRODUCT_NAME } from '../config/brand';

/**
 * Original Teamware logo: three people (centre figure, two teammates either
 * side) in a rounded indigo-to-blue tile. Geometric and bold so it stays
 * legible at favicon size. The same artwork ships as /logo.svg and
 * /favicon.svg for emails and browser chrome.
 */
export function TeamwareMark({ size = 36, className = '' }: { size?: number; className?: string }) {
  const gradientId = React.useId();
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role="img"
      aria-label={PRODUCT_NAME}
      className={`shrink-0 ${className}`}
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#4f46e5" />
          <stop offset="1" stopColor="#2563eb" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="15" fill={`url(#${gradientId})`} />
      <circle cx="17" cy="27" r="5" fill="#ffffff" opacity="0.55" />
      <circle cx="47" cy="27" r="5" fill="#ffffff" opacity="0.55" />
      <circle cx="32" cy="21" r="7.5" fill="#ffffff" />
      <path d="M13.5 52c1.2-10.4 8.8-16.5 18.5-16.5S49.3 41.6 50.5 52Z" fill="#ffffff" />
    </svg>
  );
}

/** Logo mark + "Teamware" wordmark. `dark` for navy/dark backgrounds. */
export function TeamwareLogo({
  size = 36,
  dark = false,
  wordmarkClassName = 'text-[17px]',
}: {
  size?: number;
  dark?: boolean;
  wordmarkClassName?: string;
}) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <TeamwareMark size={size} />
      <span className={`font-extrabold tracking-tight ${wordmarkClassName} ${dark ? 'text-white' : 'text-slate-900'}`}>
        Team<span className={dark ? 'text-indigo-300' : 'text-indigo-600'}>ware</span>
      </span>
    </span>
  );
}
