export const APEXSTUDY_SUPPORT_WHATSAPP_URL =
  'https://chat.whatsapp.com/JcT7zuDu5GMEIRAmDzANMk?s=cl&p=a&iam=2';

interface ApexEmblemProps {
  className?: string;
  decorative?: boolean;
}

/**
 * Clean monochrome geometric ApexStudy monogram:
 * Precision architectural "A" peak in pure black (light) / pure white (dark).
 */
export function ApexEmblem({ className = 'w-8 h-8', decorative = false }: ApexEmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden={decorative ? true : undefined}
      aria-label={decorative ? undefined : 'ApexStudy AI logo'}
      className={className}
    >
      {/* Solid high-contrast rounded tile */}
      <rect
        x="4"
        y="4"
        width="56"
        height="56"
        rx="14"
        className="fill-[#09090B] dark:fill-[#FFFFFF]"
      />
      {/* Crisp geometric Apex "A" peak */}
      <path
        d="M32 15L49 48H40.2L32 31.2L23.8 48H15L32 15Z"
        className="fill-[#FFFFFF] dark:fill-[#000000]"
      />
      {/* Architectural inner capstone bar */}
      <path
        d="M27.4 42.5H36.6L34.3 37.6H29.7L27.4 42.5Z"
        className="fill-[#FFFFFF] dark:fill-[#000000]"
      />
    </svg>
  );
}

interface ApexBrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  compactMobile?: boolean;
  className?: string;
}

export function ApexBrandLogo({
  size = 'sm',
  compactMobile = false,
  className = '',
}: ApexBrandLogoProps) {
  const config = {
    sm: {
      gap: 'gap-2',
      emblem: 'w-7 h-7 sm:w-8 sm:h-8 shrink-0',
      wordmark: 'font-headline text-[15px] min-[370px]:text-[16.5px] sm:text-[18.5px] md:text-[20px] leading-none tracking-tight',
      aiText: 'font-headline font-medium text-zinc-500 dark:text-zinc-400 tracking-tight',
    },
    md: {
      gap: 'gap-2.5',
      emblem: 'w-10 h-10 shrink-0',
      wordmark: 'font-headline text-[22px] md:text-[25px] leading-none tracking-tight',
      aiText: 'font-headline font-medium text-zinc-500 dark:text-zinc-400 tracking-tight',
    },
    lg: {
      gap: 'gap-3 md:gap-4',
      emblem: 'w-12 h-12 md:w-15 md:h-15 shrink-0',
      wordmark: 'font-display text-display-lg-mobile md:text-display-lg leading-none tracking-tight',
      aiText: 'font-display font-medium text-zinc-500 dark:text-zinc-400 tracking-tight',
    },
  }[size];

  return (
    <span className={`inline-flex items-center ${config.gap} select-none ${className}`}>
      <ApexEmblem className={config.emblem} decorative />
      <span
        className={`${config.wordmark} ${
          compactMobile ? 'hidden min-[430px]:inline' : ''
        } text-[#09090B] dark:text-[#FFFFFF] whitespace-nowrap`}
      >
        <span className="font-bold">Apex</span>
        <span className="font-medium">Study</span>{' '}
        <span className={config.aiText}>AI</span>
      </span>
    </span>
  );
}
