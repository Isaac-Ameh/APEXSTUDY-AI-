import { useState } from 'react';

interface CourseImageProps {
  src: string;
  alt: string;
  code: string;
  className?: string;
}

export function CourseImage({ src, alt, code, className = 'w-full h-36 object-cover' }: CourseImageProps) {
  const [failed, setFailed] = useState(false);

  if (failed || !src) {
    return (
      <div
        className={`${className} bg-light-surface-variant dark:bg-dark-surface-variant flex flex-col items-center justify-center gap-1.5 text-light-primary dark:text-dark-primary`}
        role="img"
        aria-label={alt}
      >
        <span className="material-symbols-outlined text-[28px]" aria-hidden="true">
          menu_book
        </span>
        <span className="font-mono text-mono-sm font-medium">{code}</span>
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
