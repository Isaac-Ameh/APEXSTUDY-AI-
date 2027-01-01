import { useId } from 'react';
import { StudentAvatarConfig, StudyHabitProfile } from '../types';
import {
  AVATAR_ORB_PALETTES,
  AVATAR_RING_COLORS,
  DEFAULT_AVATAR_CONFIG,
  EffectiveAvatarMood,
  getDisplayInitial,
  resolveEffectiveEyeStyle,
} from '../lib/studentIdentity';

interface ExpressiveAvatarProps {
  fullName: string;
  initials?: string;
  config?: StudentAvatarConfig;
  habitProfile?: StudyHabitProfile | null;
  moodOverride?: EffectiveAvatarMood;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  interactive?: boolean;
  animateBlink?: boolean;
  /** When true, generates a unique colorful geometric scholar badge per student instead of the uniform orb face */
  distinctBadge?: boolean;
  className?: string;
}

const SIZE_MAP: Record<NonNullable<ExpressiveAvatarProps['size']>, number> = {
  xs: 32,
  sm: 40,
  md: 64,
  lg: 92,
  xl: 136,
};

interface DistinctAvatarPalette {
  from: string;
  to: string;
  ring: string;
  accent: string;
  text: string;
}

const DISTINCT_AVATAR_PALETTES: DistinctAvatarPalette[] = [
  { from: '#F59E0B', to: '#B45309', ring: '#FCD34D', accent: 'rgba(255,255,255,0.22)', text: '#FFFFFF' }, // Warm Gold
  { from: '#2563EB', to: '#1D4ED8', ring: '#93C5FD', accent: 'rgba(255,255,255,0.20)', text: '#FFFFFF' }, // Royal Cobalt
  { from: '#10B981', to: '#047857', ring: '#6EE7B7', accent: 'rgba(255,255,255,0.20)', text: '#FFFFFF' }, // Campus Emerald
  { from: '#7C3AED', to: '#5B21B6', ring: '#C4B5FD', accent: 'rgba(255,255,255,0.20)', text: '#FFFFFF' }, // Deep Violet
  { from: '#EA580C', to: '#C2410C', ring: '#FDBA74', accent: 'rgba(255,255,255,0.20)', text: '#FFFFFF' }, // Terracotta
  { from: '#0D9488', to: '#115E59', ring: '#5EEAD4', accent: 'rgba(255,255,255,0.20)', text: '#FFFFFF' }, // Ocean Teal
  { from: '#E11D48', to: '#9F1239', ring: '#FDA4AF', accent: 'rgba(255,255,255,0.20)', text: '#FFFFFF' }, // Crimson Rose
  { from: '#4F46E5', to: '#312E81', ring: '#A5B4FC', accent: 'rgba(255,255,255,0.20)', text: '#FFFFFF' }, // Scholar Indigo
  { from: '#0284C7', to: '#0369A1', ring: '#7DD3FC', accent: 'rgba(255,255,255,0.20)', text: '#FFFFFF' }, // Sky Sapphire
  { from: '#D97706', to: '#92400E', ring: '#FDE68A', accent: 'rgba(255,255,255,0.22)', text: '#FFFFFF' }, // Burnished Ochre
];

function hashSeed(input: string): number {
  const normalized = (input || 'student').trim().toLowerCase();
  let hash = 2166136261;
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

function getTwoLetterInitials(fullName: string, fallbackInitials?: string): string {
  const parts = (fullName || '')
    .trim()
    .split(/[\s._-]+/)
    .filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  if (parts.length === 1 && parts[0].length >= 2) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  const fb = (fallbackInitials || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 2).toUpperCase();
  return fb || getDisplayInitial(fullName, fallbackInitials);
}

export function ExpressiveAvatar({
  fullName,
  initials,
  config,
  habitProfile,
  moodOverride,
  size = 'md',
  interactive = false,
  animateBlink = true,
  distinctBadge = false,
  className = '',
}: ExpressiveAvatarProps) {
  const uid = useId().replace(/:/g, '');
  const px = SIZE_MAP[size];
  const resolvedConfig = config || DEFAULT_AVATAR_CONFIG;
  const interactiveCls = interactive ? 'apex-avatar-interactive' : '';

  if (resolvedConfig.customPhotoUrl && resolvedConfig.customPhotoUrl.trim()) {
    const ring = AVATAR_RING_COLORS[resolvedConfig.ringColor] || AVATAR_RING_COLORS.cobalt;
    return (
      <div
        className={`relative inline-flex items-center justify-center rounded-full overflow-hidden shrink-0 ${interactiveCls} ${className}`}
        style={{
          width: px,
          height: px,
          boxShadow: `0 0 0 2.5px ${ring.stroke}`,
        }}
      >
        <img
          src={resolvedConfig.customPhotoUrl}
          alt={fullName}
          className="w-full h-full object-cover"
        />
      </div>
    );
  }

  // Distinct, unique per-student scholar avatar for leaderboards & multi-student lists
  if (distinctBadge) {
    const h = hashSeed(fullName);
    const palette = DISTINCT_AVATAR_PALETTES[h % DISTINCT_AVATAR_PALETTES.length];
    const patternIndex = (h >> 4) % 5;
    const monogram = getTwoLetterInitials(fullName, initials);

    return (
      <svg
        width={px}
        height={px}
        viewBox="0 0 100 100"
        role="img"
        aria-label={`${fullName} avatar`}
        className={`shrink-0 select-none ${interactiveCls} ${className}`}
      >
        <defs>
          <linearGradient id={`apex-distinct-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={palette.from} />
            <stop offset="100%" stopColor={palette.to} />
          </linearGradient>
          <clipPath id={`apex-clip-${uid}`}>
            <circle cx="50" cy="50" r="45.5" />
          </clipPath>
        </defs>

        <circle
          cx="50"
          cy="50"
          r="45.5"
          fill={`url(#apex-distinct-${uid})`}
          stroke={palette.ring}
          strokeOpacity="0.65"
          strokeWidth="3"
        />

        {/* Subtle unique geometric background pattern per student */}
        <g clipPath={`url(#apex-clip-${uid})`}>
          {patternIndex === 0 && (
            <>
              <circle cx="82" cy="18" r="24" fill={palette.accent} />
              <circle cx="16" cy="84" r="18" fill={palette.accent} />
            </>
          )}
          {patternIndex === 1 && (
            <>
              <path d="M -10 28 Q 50 6 110 34 L 110 -10 L -10 -10 Z" fill={palette.accent} />
              <circle cx="76" cy="78" r="11" fill={palette.accent} />
            </>
          )}
          {patternIndex === 2 && (
            <>
              <polygon points="50,6 94,50 50,94 6,50" fill="none" stroke={palette.accent} strokeWidth="6" />
              <circle cx="50" cy="18" r="5" fill={palette.accent} />
            </>
          )}
          {patternIndex === 3 && (
            <>
              <line x1="-10" y1="80" x2="80" y2="-10" stroke={palette.accent} strokeWidth="10" />
              <line x1="25" y1="110" x2="115" y2="20" stroke={palette.accent} strokeWidth="8" />
            </>
          )}
          {patternIndex === 4 && (
            <>
              <circle cx="50" cy="50" r="35" fill="none" stroke={palette.accent} strokeWidth="3.5" strokeDasharray="10 7" />
              <path d="M 76 17 L 78.5 22.5 L 84 25 L 78.5 27.5 L 76 33 L 73.5 27.5 L 68 25 L 73.5 22.5 Z" fill={palette.accent} />
            </>
          )}
        </g>

        <text
          x="50"
          y="52"
          textAnchor="middle"
          dominantBaseline="central"
          fill={palette.text}
          fontFamily="'Plus Jakarta Sans', 'Space Grotesk', system-ui, sans-serif"
          fontWeight="800"
          fontSize={monogram.length > 1 ? '33' : '38'}
          letterSpacing="-0.03em"
        >
          {monogram}
        </text>
      </svg>
    );
  }

  const letter = getDisplayInitial(fullName, initials);
  const orb = AVATAR_ORB_PALETTES[resolvedConfig.orbStyle] || AVATAR_ORB_PALETTES.midnight;
  const ring = AVATAR_RING_COLORS[resolvedConfig.ringColor] || AVATAR_RING_COLORS.cobalt;
  const effectiveEyes = moodOverride ?? resolveEffectiveEyeStyle(resolvedConfig, habitProfile);

  return (
    <svg
      width={px}
      height={px}
      viewBox="0 0 100 100"
      role="img"
      aria-label={`${fullName} avatar`}
      className={`shrink-0 select-none ${interactiveCls} ${className}`}
      style={{ filter: size === 'xl' || size === 'lg' ? `drop-shadow(0 8px 20px ${ring.glow})` : undefined }}
    >
      <defs>
        <radialGradient id={`apex-orb-${uid}`} cx="50%" cy="42%" r="60%">
          <stop offset="0%" stopColor={orb.center} />
          <stop offset="100%" stopColor={orb.edge} />
        </radialGradient>
      </defs>

      {/* Subtle circular orb + crisp glowing ring */}
      <circle
        cx="50"
        cy="50"
        r="45.5"
        fill={`url(#apex-orb-${uid})`}
        stroke={ring.stroke}
        strokeWidth="3.6"
      />

      {/* Expressive Blinking Eyes */}
      <g className={animateBlink ? 'apex-avatar-eyes' : undefined}>
        {effectiveEyes === 'happy' && (
          <g fill="none" stroke={orb.eye} strokeWidth="5.2" strokeLinecap="round">
            <path d="M 27 39 Q 34.5 32.5 42 38" />
            <path d="M 58 38 Q 65.5 32.5 73 39" />
          </g>
        )}

        {effectiveEyes === 'focused' && (
          <g fill={orb.eye}>
            <circle cx="35" cy="36.5" r="4.4" />
            <circle cx="65" cy="36.5" r="4.4" />
          </g>
        )}

        {effectiveEyes === 'glasses' && (
          <g fill="none" stroke={orb.eye} strokeWidth="3.4" strokeLinecap="round">
            <rect x="24" y="30" width="20" height="14" rx="5.5" />
            <rect x="56" y="30" width="20" height="14" rx="5.5" />
            <line x1="44" y1="36.5" x2="56" y2="36.5" />
            <circle cx="34" cy="37" r="2.2" fill={orb.eye} stroke="none" />
            <circle cx="66" cy="37" r="2.2" fill={orb.eye} stroke="none" />
          </g>
        )}

        {effectiveEyes === 'wink' && (
          <g fill="none" stroke={orb.eye} strokeWidth="5" strokeLinecap="round">
            <path d="M 27 39 Q 34.5 32.5 42 38" />
            <line x1="59" y1="37" x2="72" y2="37" />
          </g>
        )}

        {effectiveEyes === 'starry' && (
          <g fill="#FBBF24">
            <path d="M 35 29 L 37.2 34.6 L 42.8 36.8 L 37.2 39 L 35 44.6 L 32.8 39 L 27.2 36.8 L 32.8 34.6 Z" />
            <path d="M 65 29 L 67.2 34.6 L 72.8 36.8 L 67.2 39 L 65 44.6 L 62.8 39 L 57.2 36.8 L 62.8 34.6 Z" />
          </g>
        )}

        {effectiveEyes === 'sleepy' && (
          <g fill="none" stroke={orb.eye} strokeWidth="4.4" strokeLinecap="round" opacity="0.88">
            <path d="M 28 38 Q 35 41.5 42 38" />
            <path d="M 58 38 Q 65 41.5 72 38" />
          </g>
        )}
      </g>

      {/* Centered Student Initial */}
      <text
        x="50"
        y="66.5"
        textAnchor="middle"
        dominantBaseline="central"
        fill={orb.text}
        fontFamily="'Plus Jakarta Sans', 'Space Grotesk', system-ui, sans-serif"
        fontWeight="600"
        fontSize="27"
        letterSpacing="-0.02em"
      >
        {letter}
      </text>
    </svg>
  );
}

interface VerifiedCheckBadgeProps {
  title?: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export function VerifiedCheckBadge({
  title = 'Verified ApexStudy Scholar',
  size = 'md',
  className = '',
}: VerifiedCheckBadgeProps) {
  const px = size === 'sm' ? 16 : size === 'lg' ? 22 : 18;
  return (
    <span
      title={title}
      aria-label={title}
      className={`inline-flex items-center justify-center shrink-0 ${className}`}
    >
      <svg width={px} height={px} viewBox="0 0 24 24" aria-hidden="true">
        <path
          fill="#F59E0B"
          d="M12 1.75l2.37 1.88 3.01-.31 1.24 2.76 2.76 1.24-.31 3.01L22.95 12l-1.88 2.37.31 3.01-2.76 1.24-1.24 2.76-3.01-.31L12 22.95l-2.37-1.88-3.01.31-1.24-2.76-2.76-1.24.31-3.01L1.05 12l1.88-2.37-.31-3.01 2.76-1.24 1.24-2.76 3.01.31L12 1.75z"
        />
        <path
          fill="none"
          stroke="#09090B"
          strokeWidth="2.3"
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M8.4 12.2l2.35 2.4 4.95-5.1"
        />
      </svg>
    </span>
  );
}
