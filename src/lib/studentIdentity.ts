import {
  AvatarEyeStyle,
  AvatarOrbStyle,
  AvatarRingColor,
  StudentAvatarConfig,
  StudyHabitProfile,
  UserAccount,
} from '../types';

const FOUNDER_EMAIL = 'mularn622@gmail.com';
const IDENTITY_STORAGE_PREFIX = 'apex_student_identity_v1_';

export const DEFAULT_AVATAR_CONFIG: StudentAvatarConfig = {
  eyeStyle: 'happy',
  orbStyle: 'midnight',
  ringColor: 'cobalt',
  moodReactive: true,
};

export interface StoredStudentIdentity {
  handle: string;
  avatarConfig: StudentAvatarConfig;
}

export function sanitizeHandle(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 20);
  return cleaned;
}

export function suggestDefaultHandle(user: Pick<UserAccount, 'fullName' | 'email'>): string {
  const namePart = (user.fullName || '').trim().split(/\s+/)[0] || '';
  const fromName = sanitizeHandle(namePart);
  if (fromName.length >= 2) return fromName;
  const emailPrefix = (user.email || '').split('@')[0] || 'scholar';
  const fromEmail = sanitizeHandle(emailPrefix);
  return fromEmail.length >= 2 ? fromEmail : 'scholar';
}

export function getDisplayInitial(fullName: string, fallbackInitials?: string): string {
  const trimmed = (fullName || '').trim();
  if (trimmed.length > 0) return trimmed[0].toUpperCase();
  if (fallbackInitials && fallbackInitials.trim().length > 0) {
    return fallbackInitials.trim()[0].toUpperCase();
  }
  return 'A';
}

export function getDisplayName(fullName?: string, email?: string): string {
  const trimmed = (fullName || '').trim();
  if (trimmed.length > 0) return trimmed;
  const prefix = (email || '').split('@')[0]?.trim();
  if (prefix) return prefix;
  return 'Scholar';
}

export function loadStoredIdentity(user: UserAccount): StoredStudentIdentity {
  const fallback: StoredStudentIdentity = {
    handle: sanitizeHandle(user.handle || '') || suggestDefaultHandle(user),
    avatarConfig: {
      ...DEFAULT_AVATAR_CONFIG,
      ...(user.avatarConfig || {}),
    },
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(`${IDENTITY_STORAGE_PREFIX}${user.id}`);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<StoredStudentIdentity>;
    return {
      handle: sanitizeHandle(parsed.handle || '') || fallback.handle,
      avatarConfig: {
        ...fallback.avatarConfig,
        ...(parsed.avatarConfig || {}),
      },
    };
  } catch {
    return fallback;
  }
}

export function saveStoredIdentity(userId: string, identity: StoredStudentIdentity): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${IDENTITY_STORAGE_PREFIX}${userId}`, JSON.stringify(identity));
  } catch {
    // Ignore storage quota issues
  }
}

export function resolveStudentIdentity(user: UserAccount): StoredStudentIdentity {
  const stored = loadStoredIdentity(user);
  return {
    handle: sanitizeHandle(user.handle || '') || stored.handle,
    avatarConfig: {
      ...DEFAULT_AVATAR_CONFIG,
      ...stored.avatarConfig,
      ...(user.avatarConfig || {}),
    },
  };
}

export interface VerifiedBadgeStatus {
  verified: boolean;
  reason: string;
  tierLabel: string;
}

/**
 * Blue Verified Checkmark rule:
 * Awarded automatically to Pro/Plus subscribers, Campus Partners, Founder,
 * and dedicated scholars who achieve a 7-day study streak.
 */
export function getVerifiedBadgeStatus(
  user: UserAccount,
  habitProfile?: StudyHabitProfile | null,
  isCampusPartner = false
): VerifiedBadgeStatus {
  if (user.email?.trim().toLowerCase() === FOUNDER_EMAIL) {
    return {
      verified: true,
      reason: 'ApexStudy AI Founder',
      tierLabel: 'Verified Founder',
    };
  }
  const planId = (user.planId || user.planName || '').toLowerCase();
  if (planId === 'pro' || planId === 'plus') {
    return {
      verified: true,
      reason: `Verified ApexStudy ${planId === 'plus' ? 'Plus' : 'Pro'} Scholar`,
      tierLabel: `${planId === 'plus' ? 'Plus' : 'Pro'} Scholar`,
    };
  }
  if (isCampusPartner) {
    return {
      verified: true,
      reason: 'Verified Campus Partner',
      tierLabel: 'Campus Partner',
    };
  }
  const bestStreak = Math.max(habitProfile?.currentStreak || 0, habitProfile?.longestStreak || 0);
  if (bestStreak >= 7 || habitProfile?.unlockedBadgeIds?.includes('streak_7')) {
    return {
      verified: true,
      reason: 'Earned by maintaining a 7-day study streak',
      tierLabel: '7-Day Consistent Scholar',
    };
  }
  return {
    verified: false,
    reason: 'Unlock by hitting a 7-day study streak or upgrading to Pro/Plus',
    tierLabel: 'Scholar',
  };
}

export type EffectiveAvatarMood = AvatarEyeStyle | 'sleepy';

export function resolveEffectiveEyeStyle(
  config: StudentAvatarConfig,
  habitProfile?: StudyHabitProfile | null
): EffectiveAvatarMood {
  if (!config.moodReactive || !habitProfile) {
    return config.eyeStyle;
  }
  const hour = new Date().getHours();
  // Evening streak-at-risk mood: gentle sleepy eyes reminding student to protect streak
  if (hour >= 18 && habitProfile.currentStreak > 0 && habitProfile.todayMinutes === 0) {
    return 'sleepy';
  }
  // Daily goal smashed: happy smile eyes (or starry if 7+ streak)
  if (habitProfile.todayMinutes >= habitProfile.dailyGoalMinutes && habitProfile.dailyGoalMinutes > 0) {
    return habitProfile.currentStreak >= 7 ? 'starry' : 'happy';
  }
  return config.eyeStyle;
}

export const AVATAR_ORB_PALETTES: Record<
  AvatarOrbStyle,
  { label: string; center: string; edge: string; text: string; eye: string }
> = {
  midnight: {
    label: 'Graphite Charcoal',
    center: '#323236',
    edge: '#141416',
    text: '#FFFFFF',
    eye: '#FFFFFF',
  },
  cobalt: {
    label: 'Royal Blue',
    center: '#2563EB',
    edge: '#1E3A8A',
    text: '#FFFFFF',
    eye: '#FFFFFF',
  },
  slate: {
    label: 'Pure Obsidian',
    center: '#202024',
    edge: '#050506',
    text: '#FFFFFF',
    eye: '#FFFFFF',
  },
  emerald: {
    label: 'Honours Emerald',
    center: '#059669',
    edge: '#064E3B',
    text: '#FFFFFF',
    eye: '#FFFFFF',
  },
};

export const AVATAR_RING_COLORS: Record<
  AvatarRingColor,
  { label: string; stroke: string; glow: string }
> = {
  cobalt: {
    label: 'Cobalt Blue',
    stroke: '#4F8DF5',
    glow: 'rgba(79, 141, 245, 0.28)',
  },
  sky: {
    label: 'Luminous Sky',
    stroke: '#38BDF8',
    glow: 'rgba(56, 189, 248, 0.28)',
  },
  amber: {
    label: 'Streak Amber',
    stroke: '#F59E0B',
    glow: 'rgba(245, 158, 11, 0.28)',
  },
  emerald: {
    label: 'Mastery Emerald',
    stroke: '#10B981',
    glow: 'rgba(16, 185, 129, 0.28)',
  },
};

export const AVATAR_EYE_OPTIONS: Array<{ id: AvatarEyeStyle; label: string; preview: string }> = [
  { id: 'happy', label: 'Happy', preview: '◠ ◠' },
  { id: 'focused', label: 'Focused', preview: '• •' },
  { id: 'glasses', label: 'Scholar', preview: 'o-o' },
  { id: 'wink', label: 'Wink', preview: '◠ –' },
  { id: 'starry', label: 'Starry', preview: '✦ ✦' },
];
