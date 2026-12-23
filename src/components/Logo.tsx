import { useId } from 'react';

export function LogoMark({ size = 36 }: { size?: number }) {
  const gradientId = useId().replace(/:/g, '');

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="logo-mark"
    >
      <defs>
        <linearGradient
          id={gradientId}
          x1="8"
          y1="8"
          x2="56"
          y2="56"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#B18CFF" />
          <stop offset="0.5" stopColor="#7C5CFF" />
          <stop offset="1" stopColor="#14F195" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="18" fill="#0D0B14" />
      <rect x="1" y="1" width="62" height="62" rx="17" stroke="rgba(255,255,255,0.14)" />
      <g fill={`url(#${gradientId})`}>
        <path d="M17.5 18.5h32.2c1.8 0 2.7 2.1 1.5 3.4l-3.4 4.1c-.9 1-2.2 1.6-3.6 1.6H12.8c-1.8 0-2.7-2.1-1.5-3.4l3.4-4.1c.9-1 2.2-1.6 3.6-1.6Z" />
        <path
          d="M20.8 27.8h30.6c1.8 0 2.7 2.1 1.5 3.4l-4.4 5.2c-.9 1-2.2 1.6-3.6 1.6H14.4c-1.8 0-2.7-2.1-1.5-3.4l4.4-5.2c.9-1 2.2-1.6 3.5-1.6Z"
          opacity="0.88"
        />
        <path
          d="M23.5 37.4h28c1.8 0 2.7 2.1 1.5 3.4l-3.7 4.6c-.9 1.1-2.3 1.8-3.7 1.8H17c-1.8 0-2.7-2.1-1.5-3.4l4.3-4.6c.9-1.1 2.3-1.8 3.7-1.8Z"
          opacity="0.72"
        />
      </g>
    </svg>
  );
}

export function Brand({ subtitle = true }: { subtitle?: boolean }) {
  return (
    <a className="brand" href="#top" aria-label="RentBack 首页">
      <LogoMark size={36} />
      <span className="brand-copy">
        <span className="brand-name">RentBack</span>
        {subtitle && <span className="brand-sub">SOL RENT RECLAIM</span>}
      </span>
    </a>
  );
}
