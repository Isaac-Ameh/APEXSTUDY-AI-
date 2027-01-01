import { ChangeEvent, useRef } from 'react';
import {
  AvatarOrbStyle,
  AvatarRingColor,
  StudentAvatarConfig,
  StudyHabitProfile,
  UserAccount,
} from '../types';
import { ExpressiveAvatar, VerifiedCheckBadge } from './ExpressiveAvatar';
import {
  AVATAR_EYE_OPTIONS,
  AVATAR_ORB_PALETTES,
  AVATAR_RING_COLORS,
  getDisplayName,
  getVerifiedBadgeStatus,
} from '../lib/studentIdentity';

interface StudentIdentityStudioProps {
  user: UserAccount;
  fullName: string;
  avatarConfig: StudentAvatarConfig;
  habitProfile?: StudyHabitProfile | null;
  isCampusPartner?: boolean;
  onChangeFullName: (nextName: string) => void;
  onChangeAvatarConfig: (next: StudentAvatarConfig) => void;
  onOpenShareCard?: () => void;
}

const ORB_KEYS: AvatarOrbStyle[] = ['midnight', 'cobalt', 'slate', 'emerald'];
const RING_KEYS: AvatarRingColor[] = ['cobalt', 'sky', 'amber', 'emerald'];

export function StudentIdentityStudio({
  user,
  fullName,
  avatarConfig,
  habitProfile,
  isCampusPartner = false,
  onChangeFullName,
  onChangeAvatarConfig,
  onOpenShareCard,
}: StudentIdentityStudioProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const displayName = getDisplayName(fullName || user.fullName, user.email);
  const badgeStatus = getVerifiedBadgeStatus(user, habitProfile, isCampusPartner);
  const academicSubtitle = [user.institution, user.studyLevel]
    .map((v) => (v || '').trim())
    .filter((v) => v && v !== 'University' && v !== 'Undergraduate')
    .join(' · ');

  const handlePhotoUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1_500_000) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      if (dataUrl.startsWith('data:image/')) {
        onChangeAvatarConfig({ ...avatarConfig, customPhotoUrl: dataUrl });
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  return (
    <div className="rounded-md border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low/55 dark:bg-black p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
      {/* Live Centered Preview Card (Pure OLED Black Showcase) */}
      <div className="lg:col-span-5 rounded-md bg-[#0A0A0C] dark:bg-[#080809] border border-white/12 p-6 sm:p-7 flex flex-col items-center justify-center text-center gap-3.5 shadow-sm">
        <ExpressiveAvatar
          fullName={displayName}
          initials={user.initials}
          config={avatarConfig}
          habitProfile={habitProfile}
          size="xl"
          interactive
        />

        <div className="flex flex-col items-center gap-1 mt-1 max-w-full">
          <div className="flex items-center justify-center gap-1.5 max-w-full">
            <span className="font-headline text-[24px] font-bold tracking-tight text-white truncate">
              {displayName}
            </span>
            {badgeStatus.verified && (
              <VerifiedCheckBadge title={badgeStatus.reason} size="lg" />
            )}
          </div>
          {academicSubtitle && (
            <span className="font-body text-xs text-zinc-400 truncate max-w-full">
              {academicSubtitle}
            </span>
          )}
        </div>

        <span className="font-label text-[11px] text-zinc-400">
          {badgeStatus.verified
            ? badgeStatus.tierLabel
            : 'Hit a 7-day streak or Pro/Plus to unlock ✓'}
        </span>

        {onOpenShareCard && (
          <button
            type="button"
            onClick={onOpenShareCard}
            className="mt-0.5 min-h-[38px] inline-flex items-center gap-1.5 rounded-full bg-white/10 hover:bg-white/18 text-white px-4 py-1.5 font-label text-xs transition-colors"
          >
            <span className="material-symbols-outlined text-[15px]">share</span>
            <span>Preview WhatsApp card</span>
          </button>
        )}
      </div>

      {/* Interactive Customizer Controls */}
      <div className="lg:col-span-7 flex flex-col gap-4">
        {/* Display Name Input */}
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="student-display-name-input"
            className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface"
          >
            Display name
          </label>
          <input
            id="student-display-name-input"
            type="text"
            value={fullName}
            onChange={(e) => onChangeFullName(e.target.value)}
            maxLength={48}
            placeholder="Your name"
            className="min-h-[42px] w-full rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-[#141416] px-3.5 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary dark:focus:border-dark-primary focus:outline-none"
          />
        </div>

        {/* Expression Picker */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              Avatar expression
            </span>
            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
              <input
                type="checkbox"
                checked={avatarConfig.moodReactive}
                onChange={(e) =>
                  onChangeAvatarConfig({ ...avatarConfig, moodReactive: e.target.checked })
                }
                className="h-3.5 w-3.5 rounded accent-light-primary dark:accent-dark-primary"
              />
              <span>Auto-react to study streak</span>
            </label>
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {AVATAR_EYE_OPTIONS.map((opt) => {
              const active = !avatarConfig.customPhotoUrl && avatarConfig.eyeStyle === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    onChangeAvatarConfig({
                      ...avatarConfig,
                      eyeStyle: opt.id,
                      customPhotoUrl: undefined,
                    })
                  }
                  className={`min-h-[48px] px-2 py-1.5 rounded-DEFAULT border flex flex-col items-center justify-center gap-0.5 transition-colors ${
                    active
                      ? 'border-light-primary dark:border-dark-primary bg-light-primary/10 dark:bg-dark-primary/15 text-light-primary dark:text-dark-primary'
                      : 'border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-[#141416] text-light-on-surface dark:text-dark-on-surface hover:border-light-outline'
                  }`}
                >
                  <span className="font-mono text-xs font-bold leading-none">{opt.preview}</span>
                  <span className="font-label text-[10px] leading-tight">{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Ring Color & Orb Theme */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="flex flex-col gap-1.5">
            <span className="font-label text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Ring accent
            </span>
            <div className="flex items-center gap-2">
              {RING_KEYS.map((key) => {
                const active = avatarConfig.ringColor === key;
                const swatch = AVATAR_RING_COLORS[key];
                return (
                  <button
                    key={key}
                    type="button"
                    title={swatch.label}
                    aria-label={`Select ${swatch.label} ring`}
                    onClick={() => onChangeAvatarConfig({ ...avatarConfig, ringColor: key })}
                    className={`w-9 h-9 rounded-full inline-flex items-center justify-center transition-transform ${
                      active ? 'scale-110 ring-2 ring-offset-2 ring-light-primary dark:ring-dark-primary ring-offset-white dark:ring-offset-black' : 'opacity-85 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: swatch.stroke }}
                  >
                    {active && (
                      <span className="material-symbols-outlined text-[16px] text-white">check</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="font-label text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Avatar background
            </span>
            <div className="flex items-center gap-2">
              {ORB_KEYS.map((key) => {
                const active = !avatarConfig.customPhotoUrl && avatarConfig.orbStyle === key;
                const pal = AVATAR_ORB_PALETTES[key];
                return (
                  <button
                    key={key}
                    type="button"
                    title={pal.label}
                    aria-label={`Select ${pal.label} orb`}
                    onClick={() =>
                      onChangeAvatarConfig({
                        ...avatarConfig,
                        orbStyle: key,
                        customPhotoUrl: undefined,
                      })
                    }
                    className={`w-9 h-9 rounded-full border border-white/20 inline-flex items-center justify-center transition-transform ${
                      active ? 'scale-110 ring-2 ring-offset-2 ring-light-primary dark:ring-dark-primary ring-offset-white dark:ring-offset-black' : 'opacity-85 hover:opacity-100'
                    }`}
                    style={{ background: `radial-gradient(circle at 40% 35%, ${pal.center}, ${pal.edge})` }}
                  >
                    {active && (
                      <span className="material-symbols-outlined text-[16px] text-white">check</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Optional Photo Upload / Reset */}
        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={handlePhotoUpload}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="min-h-[36px] inline-flex items-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-[#141416] px-3.5 py-1.5 font-label text-xs text-light-on-surface dark:text-dark-on-surface hover:border-light-primary dark:hover:border-dark-primary transition-colors"
          >
            <span className="material-symbols-outlined text-[15px]">photo_camera</span>
            <span>{avatarConfig.customPhotoUrl ? 'Change photo' : 'Use real photo instead'}</span>
          </button>
          {avatarConfig.customPhotoUrl && (
            <button
              type="button"
              onClick={() => onChangeAvatarConfig({ ...avatarConfig, customPhotoUrl: undefined })}
              className="min-h-[36px] px-3 py-1.5 font-label text-xs text-light-primary dark:text-dark-primary hover:underline"
            >
              Switch back to expressive avatar
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
