import { useState } from 'react';
import { Trees } from 'lucide-react';

export function BrandCrest({ className = 'w-9 h-9' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Tadoba One Step Solution crest"
    >
      <rect width="64" height="64" rx="14" fill="#1B4332" />
      <path
        d="M14 48V29C14 19.0589 22.0589 11 32 11C41.9411 11 50 19.0589 50 29V48"
        stroke="#D8B48A"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <path
        d="M20 46C20 39 24.5 34 32 34C39.5 34 44 39 44 46"
        stroke="#FFFFFF"
        strokeOpacity="0.9"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M32 18C29 22.5 28 26.5 32 31C36 26.5 35 22.5 32 18Z"
        fill="#D8B48A"
      />
      <path
        d="M23 23C22.5 26.8 24 29.8 28 32C27.5 28 26 25 23 23Z"
        fill="#A7C4B5"
      />
      <path
        d="M41 23C41.5 26.8 40 29.8 36 32C36.5 28 38 25 41 23Z"
        fill="#A7C4B5"
      />
      <line x1="16" y1="48" x2="48" y2="48" stroke="#D8B48A" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

export function SafeImage({
  src,
  alt,
  className = '',
  fallbackTitle,
}: {
  src: string;
  alt: string;
  className?: string;
  fallbackTitle?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed || !src) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#1B4332] to-[#2D5A44] text-white p-4 ${className}`}
      >
        <Trees className="w-7 h-7 text-[#D8B48A] mb-1.5" />
        {fallbackTitle && (
          <span className="text-xs font-medium text-white/90 text-center">{fallbackTitle}</span>
        )}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
