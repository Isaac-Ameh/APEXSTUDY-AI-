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
  className?: string;
}

const SIZE_MAP: Record<NonNullable<ExpressiveAvatarProps['size']>, number> = {
  xs: 32,
  sm: 40,
  md: 64,
  lg: 92,
  xl: 136,
};

export function ExpressiveAvatar({
  fullName,
  initials,
  config = DEFAULT_AVATAR_CONFIG,
  habitProfile,
  moodOverride,
  size = 'md',
  interactive = false,
  animateBlink = true,
  className = '',
}: ExpressiveAvatarProps) {
  const uid = useId().replace(/:/g, '');
  const px = SIZE_MAP[size];
  const letter = getDisplayInitial(fullName, initials);
  const orb = AVATAR_ORB_PALETTES[config.orbStyle] || AVATAR_ORB_PALETTES.midnight;
  const ring = AVATAR_RING_COLORS[config.ringColor] || AVATAR_RING_COLORS.cobalt;
  const effectiveEyes = moodOverride ?? resolveEffectiveEyeStyle(config, habitProfile);
  const interactiveCls = interactive ? 'apex-avatar-interactive' : '';

  if (config.customPhotoUrl && config.customPhotoUrl.trim()) {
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
          src={config.customPhotoUrl}
          alt={fullName}
          className="w-full h-full object-cover"
        />
      </div>
    );
  }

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
          fill="#3897F0"
          d="M12 1.75l2.37 1.88 3.01-.31 1.24 2.76 2.76 1.24-.31 3.01L22.95 12l-1.88 2.37.31 3.01-2.76 1.24-1.24 2.76-3.01-.31L12 22.95l-2.37-1.88-3.01.31-1.24-2.76-2.76-1.24.31-3.01L1.05 12l1.88-2.37-.31-3.01 2.76-1.24 1.24-2.76 3.01.31L12 1.75z"
        />
        <path
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="2.3"
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M8.4 12.2l2.35 2.4 4.95-5.1"
        />
      </svg>
    </span>
  );
}
