import { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';

export type ApexOwlMood =
  | 'curious'
  | 'thinking'
  | 'teaching'
  | 'celebrating'
  | 'encouraging'
  | 'focused';

interface OwlMoodEventDetail {
  mood: ApexOwlMood;
  note?: string;
  durationMs?: number;
}

const OWL_MOOD_EVENT = 'apex:owl-mood';

/**
 * Broadcasts a temporary live expression reaction to any mounted Apex Owl tutor companion
 * (e.g. when a student answers a Quick Check MCQ, gets a theory answer graded, or masters a topic).
 */
export function emitOwlMood(mood: ApexOwlMood, note?: string, durationMs = 4500): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<OwlMoodEventDetail>(OWL_MOOD_EVENT, {
      detail: { mood, note, durationMs },
    })
  );
}

/**
 * Listens for temporary mood reactions (like quiz celebrations or encouragement)
 * and automatically falls back to the baseline workspace mood after durationMs.
 */
export function useOwlReactionMood(): { mood: ApexOwlMood | null; note: string | null } {
  const [reaction, setReaction] = useState<{ mood: ApexOwlMood | null; note: string | null }>({
    mood: null,
    note: null,
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let timerId: number | null = null;

    const handler = (event: Event) => {
      const detail = (event as CustomEvent<OwlMoodEventDetail>).detail;
      if (!detail?.mood) return;
      if (timerId !== null) window.clearTimeout(timerId);
      setReaction({ mood: detail.mood, note: detail.note || null });
      const duration = typeof detail.durationMs === 'number' ? detail.durationMs : 4500;
      if (duration > 0) {
        timerId = window.setTimeout(() => {
          setReaction({ mood: null, note: null });
          timerId = null;
        }, duration);
      }
    };

    window.addEventListener(OWL_MOOD_EVENT, handler);
    return () => {
      window.removeEventListener(OWL_MOOD_EVENT, handler);
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, []);

  return reaction;
}

interface ApexOwlAvatarProps {
  mood?: ApexOwlMood;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
  decorative?: boolean;
}

const SIZE_MAP: Record<NonNullable<ApexOwlAvatarProps['size']>, string> = {
  xs: 'w-7 h-7',
  sm: 'w-9 h-9',
  md: 'w-12 h-12',
  lg: 'w-16 h-16 sm:w-[72px] sm:h-[72px]',
};

const MOOD_ARIA_LABEL: Record<ApexOwlMood, string> = {
  curious: 'ApexStudy AI tutor ready to help',
  thinking: 'ApexStudy AI tutor thinking',
  teaching: 'ApexStudy AI tutor explaining',
  celebrating: 'ApexStudy AI tutor celebrating your answer',
  encouraging: 'ApexStudy AI tutor encouraging you',
  focused: 'ApexStudy AI tutor in exam focus mode',
};

/**
 * Monochrome + Gold Night Owl study companion for ApexStudy AI.
 * Smoothly shifts eyes, eyebrows, head tilt, tassel sway, and ambient micro-accents
 * to match the student's live study moment.
 */
export function ApexOwlAvatar({
  mood = 'curious',
  size = 'md',
  className = '',
  decorative = false,
}: ApexOwlAvatarProps) {
  const prefersReducedMotion = useReducedMotion();
  const [isBlinking, setIsBlinking] = useState(false);

  // Subtle natural blinking on calm/attentive moods
  useEffect(() => {
    if (prefersReducedMotion || mood === 'celebrating') {
      setIsBlinking(false);
      return;
    }
    let timeoutId: number;
    let blinkOffId: number;

    const scheduleBlink = () => {
      const nextDelay = 3100 + Math.random() * 2600;
      timeoutId = window.setTimeout(() => {
        setIsBlinking(true);
        blinkOffId = window.setTimeout(() => {
          setIsBlinking(false);
          scheduleBlink();
        }, 140);
      }, nextDelay);
    };

    scheduleBlink();
    return () => {
      window.clearTimeout(timeoutId);
      window.clearTimeout(blinkOffId);
    };
  }, [mood, prefersReducedMotion]);

  // Body micro-motion tuned to each mood
  const bodyAnimate = prefersReducedMotion
    ? undefined
    : mood === 'celebrating'
      ? { y: [0, -4, 0, -2.5, 0], rotate: [0, -3, 3, -1.5, 0] }
      : mood === 'thinking'
        ? { rotate: [-4, -2.5, -4], y: [0, -1, 0] }
        : mood === 'teaching'
          ? { y: [0, -1.8, 0], rotate: [0, 1.5, -1, 0] }
          : mood === 'encouraging'
            ? { rotate: [4.5, 3, 4.5], y: [0, -1, 0] }
            : mood === 'focused'
              ? { y: [0, -0.8, 0], rotate: 0 }
              : { y: [0, -1.5, 0], rotate: 0 };

  const bodyTransition =
    mood === 'celebrating'
      ? { duration: 0.9, repeat: Infinity, repeatDelay: 1.4, ease: 'easeInOut' as const }
      : mood === 'thinking'
        ? { duration: 2.2, repeat: Infinity, ease: 'easeInOut' as const }
        : mood === 'teaching'
          ? { duration: 1.8, repeat: Infinity, ease: 'easeInOut' as const }
          : { duration: 3.4, repeat: Infinity, ease: 'easeInOut' as const };

  // Pupil shift depending on mood
  const pupilOffsetX = mood === 'thinking' ? 2.2 : mood === 'encouraging' ? 0.8 : 0;
  const pupilOffsetY = mood === 'thinking' ? -2.2 : mood === 'focused' ? 0.6 : 0;

  return (
    <motion.div
      animate={bodyAnimate}
      transition={bodyTransition}
      className={`relative inline-flex items-center justify-center shrink-0 select-none ${SIZE_MAP[size]} ${className}`}
      role={decorative ? undefined : 'img'}
      aria-hidden={decorative ? true : undefined}
      aria-label={decorative ? undefined : MOOD_ARIA_LABEL[mood]}
    >
      <svg
        viewBox="0 0 96 96"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full overflow-visible"
      >
        {/* Subtle circular halo on dark/light backgrounds so the owl always pops cleanly */}
        <circle
          cx="48"
          cy="52"
          r="40"
          className="fill-[#F4F4F5] dark:fill-[#16161A] stroke-[#E4E4E7] dark:stroke-[#27272A]"
          strokeWidth="2"
        />

        {/* Celebrating gold sparkles around the mortarboard */}
        {mood === 'celebrating' && (
          <g>
            <motion.path
              d="M15 26 L17.2 20.5 L19.4 26 L25 28.2 L19.4 30.4 L17.2 36 L15 30.4 L9.5 28.2 Z"
              fill="#F59E0B"
              animate={prefersReducedMotion ? undefined : { scale: [0.85, 1.15, 0.85], opacity: [0.7, 1, 0.7] }}
              transition={{ duration: 1.1, repeat: Infinity }}
              style={{ transformOrigin: '17px 28px' }}
            />
            <motion.path
              d="M78 21 L79.7 17 L81.4 21 L85.5 22.7 L81.4 24.4 L79.7 28.5 L78 24.4 L74 22.7 Z"
              fill="#FBBF24"
              animate={prefersReducedMotion ? undefined : { scale: [1.1, 0.8, 1.1], opacity: [1, 0.65, 1] }}
              transition={{ duration: 1.2, repeat: Infinity, delay: 0.25 }}
              style={{ transformOrigin: '80px 23px' }}
            />
          </g>
        )}

        {/* Thinking floating gold dots */}
        {mood === 'thinking' && (
          <g>
            <motion.circle
              cx="76"
              cy="28"
              r="2.4"
              fill="#F59E0B"
              animate={prefersReducedMotion ? undefined : { opacity: [0.3, 1, 0.3], y: [0, -1.5, 0] }}
              transition={{ duration: 1.1, repeat: Infinity, delay: 0 }}
            />
            <motion.circle
              cx="83"
              cy="21"
              r="3.2"
              fill="#FBBF24"
              animate={prefersReducedMotion ? undefined : { opacity: [0.3, 1, 0.3], y: [0, -2, 0] }}
              transition={{ duration: 1.1, repeat: Infinity, delay: 0.22 }}
            />
          </g>
        )}

        {/* Owl Ear Tufts (Ink Black) */}
        <path
          d="M24 38 L20 23 C20 21 22.2 20 24 21.4 L35 30 Z"
          fill="#09090B"
        />
        <path
          d="M72 38 L76 23 C76 21 73.8 20 72 21.4 L61 30 Z"
          fill="#09090B"
        />

        {/* Owl Torso / Wings Silhouette */}
        <path
          d="M22 57 C22 39 33 28 48 28 C63 28 74 39 74 57 C74 73 64 84 48 84 C32 84 22 73 22 57 Z"
          fill="#09090B"
        />

        {/* Subtle Wing Contours */}
        <path
          d="M24 59 C20 65 21 74 27 78 C29 72 29 65 27 58 Z"
          fill="#18181B"
        />
        <path
          d="M72 59 C76 65 75 74 69 78 C67 72 67 65 69 58 Z"
          fill="#18181B"
        />

        {/* Soft Alabaster Belly Plume */}
        <path
          d="M34 74 C36 66 41 63 48 63 C55 63 60 66 62 74 C58 80 53 83 48 83 C43 83 38 80 34 74 Z"
          fill="#FAFAFA"
        />
        {/* Subtle belly feather marks */}
        <path
          d="M42 73 Q44 75 46 73 M50 73 Q52 75 54 73 M46 78 Q48 80 50 78"
          stroke="#D4D4D8"
          strokeWidth="1.6"
          strokeLinecap="round"
        />

        {/* Iconic Owl Heart-Shaped Facial Disc */}
        <path
          d="M48 39 C43 33 30 34 28 46 C26.5 56 35 64 48 65 C61 64 69.5 56 68 46 C66 34 53 33 48 39 Z"
          fill="#FFFFFF"
        />

        {/* Eyes Group */}
        {mood === 'celebrating' ? (
          /* Joyful curved happy eyes (^ ^) */
          <g stroke="#09090B" strokeWidth="3.2" strokeLinecap="round" fill="none">
            <path d="M33 49 Q39 42 44.5 49" />
            <path d="M51.5 49 Q57 42 63 49" />
            {/* Warm subtle rosy-gold cheek dots */}
            <circle cx="32" cy="54" r="2.2" fill="#FDE68A" stroke="none" />
            <circle cx="64" cy="54" r="2.2" fill="#FDE68A" stroke="none" />
          </g>
        ) : isBlinking ? (
          /* Gentle blink */
          <g stroke="#09090B" strokeWidth="2.8" strokeLinecap="round">
            <path d="M33 49 Q39 51 44 49" />
            <path d="M52 49 Q57 51 63 49" />
          </g>
        ) : (
          /* Expressive Open Eyes */
          <g>
            {/* Left eye socket + pupil */}
            <circle cx="38.5" cy="48.5" r="7.2" fill="#09090B" />
            <circle
              cx={38.5 + pupilOffsetX}
              cy={48.5 + pupilOffsetY}
              r="3.2"
              fill="#FFFFFF"
            />
            <circle
              cx={36.4 + pupilOffsetX * 0.5}
              cy={46.2 + pupilOffsetY * 0.5}
              r="1.4"
              fill="#FFFFFF"
              opacity="0.9"
            />

            {/* Right eye socket + pupil */}
            <circle cx="57.5" cy="48.5" r="7.2" fill="#09090B" />
            <circle
              cx={57.5 + pupilOffsetX}
              cy={48.5 + pupilOffsetY}
              r="3.2"
              fill="#FFFFFF"
            />
            <circle
              cx={55.4 + pupilOffsetX * 0.5}
              cy={46.2 + pupilOffsetY * 0.5}
              r="1.4"
              fill="#FFFFFF"
              opacity="0.9"
            />

            {/* Focused eyelid/brow angle */}
            {mood === 'focused' && (
              <g>
                <path d="M31 41.5 L45.5 44.5" stroke="#09090B" strokeWidth="2.6" strokeLinecap="round" />
                <path d="M65 41.5 L50.5 44.5" stroke="#09090B" strokeWidth="2.6" strokeLinecap="round" />
              </g>
            )}

            {/* Thinking asymmetrical curious brow */}
            {mood === 'thinking' && (
              <g>
                <path d="M32 40.5 Q38.5 38.5 44.5 41" stroke="#09090B" strokeWidth="2.2" strokeLinecap="round" />
                <path d="M52 38.5 Q57.5 35.5 64 39" stroke="#09090B" strokeWidth="2.2" strokeLinecap="round" />
              </g>
            )}

            {/* Encouraging soft empathetic brows */}
            {mood === 'encouraging' && (
              <g>
                <path d="M31.5 42.5 Q37 39.5 44 39.5" stroke="#09090B" strokeWidth="2.2" strokeLinecap="round" />
                <path d="M64.5 42.5 Q59 39.5 52 39.5" stroke="#09090B" strokeWidth="2.2" strokeLinecap="round" />
              </g>
            )}

            {/* Teaching subtle gold scholar glasses rim accent */}
            {mood === 'teaching' && (
              <g stroke="#F59E0B" strokeWidth="1.4" fill="none" opacity="0.85">
                <circle cx="38.5" cy="48.5" r="8.6" />
                <circle cx="57.5" cy="48.5" r="8.6" />
                <path d="M47.1 48.5 L48.9 48.5" />
              </g>
            )}
          </g>
        )}

        {/* Crisp Gold Owl Beak */}
        <path
          d={
            mood === 'teaching' || mood === 'celebrating'
              ? 'M44.5 55.2 Q48 53.6 51.5 55.2 L48 61.2 Z'
              : 'M45 55.5 Q48 54.2 51 55.5 L48 60.4 Z'
          }
          fill="#F59E0B"
          stroke="#09090B"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />

        {/* Signature Scholar Mortarboard Cap */}
        <g>
          {/* Cap base sitting cleanly on crown */}
          <path
            d="M34 27 L34 32.5 C38 35 58 35 62 32.5 L62 27 Z"
            fill="#18181B"
            stroke="#09090B"
            strokeWidth="1.3"
          />
          {/* Top diamond mortarboard */}
          <path
            d="M48 15.5 L71 24 L48 31.5 L25 24 Z"
            fill="#09090B"
            stroke="#27272A"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          {/* Gold top cap button */}
          <circle cx="48" cy="23.6" r="2.2" fill="#F59E0B" />
          {/* Animated Gold Tassel */}
          <motion.g
            animate={
              prefersReducedMotion
                ? undefined
                : mood === 'celebrating'
                  ? { rotate: [-10, 12, -8, 0] }
                  : { rotate: [-3, 3, -3] }
            }
            transition={{
              duration: mood === 'celebrating' ? 0.8 : 3.2,
              repeat: Infinity,
              ease: 'easeInOut',
            }}
            style={{ transformOrigin: '67px 25px' }}
          >
            <path
              d="M48 23.6 Q60 23.8 67 26 L68.5 34.5"
              stroke="#F59E0B"
              strokeWidth="1.9"
              strokeLinecap="round"
              fill="none"
            />
            <path
              d="M66.2 34.2 L70.8 34.2 L71.6 39.2 Q68.5 40.8 65.4 39.2 Z"
              fill="#FBBF24"
            />
          </motion.g>
        </g>
      </svg>
    </motion.div>
  );
}

interface ApexOwlStatusPillProps {
  mood: ApexOwlMood;
  label: string;
  sublabel?: string;
  size?: 'xs' | 'sm';
  className?: string;
}

/**
 * Compact live status pill showing the animated Apex Owl paired with a concise
 * plain-English status cue (e.g., "Thinking...", "Spot on!", "Explaining...").
 */
export function ApexOwlStatusPill({
  mood,
  label,
  sublabel,
  size = 'sm',
  className = '',
}: ApexOwlStatusPillProps) {
  return (
    <div
      className={`inline-flex items-center gap-2.5 rounded-full border border-light-outline-variant/80 dark:border-dark-outline-variant/80 bg-light-surface-container-lowest dark:bg-dark-surface-container-low pl-1.5 pr-3.5 py-1 shadow-xs max-w-full ${className}`}
    >
      <ApexOwlAvatar mood={mood} size={size} decorative />
      <div className="flex flex-col min-w-0 leading-tight">
        <span className="font-label text-xs font-semibold text-light-on-surface dark:text-dark-on-surface truncate">
          {label}
        </span>
        {sublabel && (
          <span className="font-body text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
            {sublabel}
          </span>
        )}
      </div>
    </div>
  );
}
