export const APEXSTUDY_SUPPORT_WHATSAPP_URL =
  'https://chat.whatsapp.com/JcT7zuDu5GMEIRAmDzANMk?s=cl&p=a&iam=2';

interface ApexEmblemProps {
  className?: string;
  decorative?: boolean;
}

/**
 * Scalable ApexStudy AI geometric trademark emblem:
 * Forest green architectural double-ridge peak "A", warm amber inner diamond,
 * and a refined four-point amber AI star at the upper-right crest.
 */
export function ApexEmblem({ className = 'w-9 h-9', decorative = false }: ApexEmblemProps) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden={decorative ? true : undefined}
      aria-label={decorative ? undefined : 'ApexStudy AI emblem'}
      className={className}
    >
      {/* Outer architectural mountain peak forming A */}
      <path
        d="M32 9L38.4 20.8L41.6 16.2L55 52H44.6L32 29.2L19.4 52H9L22.4 18.6L25.6 22.8L32 9Z"
        className="fill-light-primary dark:fill-dark-primary"
      />
      {/* Crisp inner cut forming double-ridge peak */}
      <path
        d="M32 18.5L25.2 31.2L22.8 27.6L15.4 46.8H19.8L32 24.4L44.2 46.8H48.6L40.8 26.2L38.2 30.2L32 18.5Z"
        className="fill-light-surface dark:fill-dark-surface"
      />
      {/* Warm amber diamond core */}
      <path d="M32 37.5L37.5 45L32 52.5L26.5 45L32 37.5Z" fill="#C87D32" />
      {/* Subtle 4-point amber AI sparkle at upper-right crest */}
      <path
        d="M44.5 9.5L45.8 13.2L49.5 14.5L45.8 15.8L44.5 19.5L43.2 15.8L39.5 14.5L43.2 13.2L44.5 9.5Z"
        fill="#C87D32"
      />
    </svg>
  );
}

interface ApexBrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export function ApexBrandLogo({ size = 'sm', className = '' }: ApexBrandLogoProps) {
  const config = {
    sm: {
      gap: 'gap-1.5 sm:gap-2',
      emblem: 'w-6 h-6 sm:w-8 sm:h-8 shrink-0',
      wordmark: 'font-headline text-[15px] min-[370px]:text-[17px] sm:text-[19px] md:text-[21px] leading-none tracking-tight',
      aiText: 'font-headline font-semibold text-[#C87D32] dark:text-[#E59B4C] tracking-tight',
    },
    md: {
      gap: 'gap-2.5',
      emblem: 'w-11 h-11 shrink-0',
      wordmark: 'font-headline text-[24px] md:text-[26px] leading-none tracking-tight',
      aiText: 'font-headline font-semibold text-[#C87D32] dark:text-[#E59B4C] tracking-tight',
    },
    lg: {
      gap: 'gap-3 md:gap-4',
      emblem: 'w-13 h-13 md:w-16 md:h-16 shrink-0',
      wordmark: 'font-display text-display-lg-mobile md:text-display-lg leading-none tracking-tight',
      aiText: 'font-display font-semibold text-[#C87D32] dark:text-[#E59B4C] tracking-tight',
    },
  }[size];

  return (
    <span className={`inline-flex items-center ${config.gap} select-none ${className}`}>
      <ApexEmblem className={config.emblem} decorative />
      <span className={`${config.wordmark} text-light-on-surface dark:text-dark-on-surface whitespace-nowrap`}>
        <span className="font-semibold">Apex</span>
        <span className="font-normal">Study</span>{' '}
        <span className={config.aiText}>AI</span>
      </span>
    </span>
  );
}
