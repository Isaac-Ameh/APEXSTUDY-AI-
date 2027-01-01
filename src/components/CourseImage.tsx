import { useState } from 'react';

interface CourseImageProps {
  src: string;
  alt: string;
  code: string;
  className?: string;
}

function getCourseIcon(code: string): string {
  const upper = code.toUpperCase();
  if (upper.startsWith('BIO') || upper.startsWith('AEB') || upper.startsWith('PBB')) return 'biotech';
  if (upper.startsWith('CHM')) return 'science';
  if (upper.startsWith('PHY')) return 'bolt';
  if (upper.startsWith('MTH')) return 'functions';
  if (upper.startsWith('GET')) return 'engineering';
  return 'menu_book';
}

export function CourseImage({ src, alt, code, className = 'w-full h-36 object-cover' }: CourseImageProps) {
  const [failed, setFailed] = useState(false);

  if (failed || !src || !src.trim()) {
    return (
      <div
        className={`${className} relative overflow-hidden bg-gradient-to-br from-light-surface-variant via-light-surface-container to-light-secondary-container/40 dark:from-dark-surface-variant dark:via-dark-surface-container dark:to-dark-secondary-container/30 flex flex-col items-center justify-center gap-1.5 text-light-primary dark:text-dark-primary border-b border-light-outline-variant/40 dark:border-dark-outline-variant/40`}
        role="img"
        aria-label={alt}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 320 160"
          className="absolute inset-0 w-full h-full opacity-[0.14] text-light-primary dark:text-dark-primary pointer-events-none"
          preserveAspectRatio="xMidYMid slice"
        >
          <defs>
            <pattern id={`grid-${code.replace(/[^a-zA-Z0-9]/g, '')}`} width="24" height="24" patternUnits="userSpaceOnUse">
              <path d="M 24 0 L 0 0 0 24" fill="none" stroke="currentColor" strokeWidth="0.75" />
            </pattern>
          </defs>
          <rect width="320" height="160" fill={`url(#grid-${code.replace(/[^a-zA-Z0-9]/g, '')})`} />
        </svg>
        <span className="relative material-symbols-outlined text-[30px]" aria-hidden="true">
          {getCourseIcon(code)}
        </span>
        <span className="relative font-mono text-mono-sm font-semibold tracking-wide">{code}</span>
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
