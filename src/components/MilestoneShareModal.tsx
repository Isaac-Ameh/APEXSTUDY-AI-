import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { StudyHabitProfile, UserAccount } from '../types';
import {
  AVATAR_ORB_PALETTES,
  AVATAR_RING_COLORS,
  getDisplayInitial,
  getDisplayName,
  getVerifiedBadgeStatus,
  resolveEffectiveEyeStyle,
  resolveStudentIdentity,
} from '../lib/studentIdentity';
import { getScholarLevelInfo } from '../lib/studyHabits';

export interface MilestoneSharePayload {
  kind: 'streak' | 'exam';
  headline: string;
  bigStat: string;
  bigStatLabel: string;
  subStatLeftLabel?: string;
  subStatLeftValue?: string;
  subStatRightLabel?: string;
  subStatRightValue?: string;
  courseLabel?: string;
}

interface MilestoneShareModalProps {
  open: boolean;
  user: UserAccount;
  habitProfile: StudyHabitProfile;
  payload: MilestoneSharePayload;
  isCampusPartner?: boolean;
  onClose: () => void;
}

type CardFormat = 'status' | 'square';

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawVerifiedBadge(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  ctx.save();
  ctx.fillStyle = '#F59E0B';
  ctx.beginPath();
  const spikes = 12;
  for (let i = 0; i < spikes * 2; i++) {
    const rad = i % 2 === 0 ? r : r * 0.84;
    const angle = (i * Math.PI) / spikes - Math.PI / 2;
    const px = cx + Math.cos(angle) * rad;
    const py = cy + Math.sin(angle) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = '#09090B';
  ctx.lineWidth = r * 0.22;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.34, cy + r * 0.02);
  ctx.lineTo(cx - r * 0.08, cy + r * 0.28);
  ctx.lineTo(cx + r * 0.38, cy - r * 0.26);
  ctx.stroke();
  ctx.restore();
}

export function MilestoneShareModal({
  open,
  user,
  habitProfile,
  payload,
  isCampusPartner = false,
  onClose,
}: MilestoneShareModalProps) {
  const prefersReducedMotion = useReducedMotion();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [format, setFormat] = useState<CardFormat>('status');
  const [sharing, setSharing] = useState(false);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);

  const identity = resolveStudentIdentity(user);
  const badgeStatus = getVerifiedBadgeStatus(user, habitProfile, isCampusPartner);
  const levelInfo = getScholarLevelInfo(habitProfile.xpTotal);

  const renderCardToCanvas = useCallback(async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const width = 1080;
    const height = format === 'status' ? 1920 : 1080;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const isTall = format === 'status';

    // 1. Pure OLED Black Background with subtle monochrome depth
    const bgGrad = ctx.createLinearGradient(0, 0, width, height);
    bgGrad.addColorStop(0, '#000000');
    bgGrad.addColorStop(0.55, '#0A0A0C');
    bgGrad.addColorStop(1, '#040406');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    // Subtle monochrome white + gold/emerald ambient glow orbs
    const silverGlow = ctx.createRadialGradient(width * 0.2, height * 0.16, 40, width * 0.2, height * 0.16, 540);
    silverGlow.addColorStop(0, 'rgba(255, 255, 255, 0.08)');
    silverGlow.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = silverGlow;
    ctx.fillRect(0, 0, width, height);

    const accentGlow = ctx.createRadialGradient(width * 0.85, height * 0.82, 30, width * 0.85, height * 0.82, 480);
    accentGlow.addColorStop(
      0,
      payload.kind === 'exam' ? 'rgba(16, 185, 129, 0.16)' : 'rgba(245, 158, 11, 0.18)'
    );
    accentGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = accentGlow;
    ctx.fillRect(0, 0, width, height);

    // Outer crisp hairline frame
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.lineWidth = 2;
    roundRectPath(ctx, 56, 56, width - 112, height - 112, 42);
    ctx.stroke();

    // Top Brand Header (Unified ApexStudy AI A-Emblem + Wordmark)
    const topY = isTall ? 150 : 124;
    const emblemBox = 44;
    const headerText = 'ApexStudy AI';
    ctx.font = '700 32px "Plus Jakarta Sans", system-ui, sans-serif';
    const textWidth = ctx.measureText(headerText).width;
    const lockupWidth = emblemBox + 14 + textWidth;
    const lockupStartX = width / 2 - lockupWidth / 2;
    const emblemTopY = topY - 34;

    // White rounded tile
    ctx.save();
    ctx.fillStyle = '#FFFFFF';
    roundRectPath(ctx, lockupStartX, emblemTopY, emblemBox, emblemBox, 11);
    ctx.fill();
    // Black geometric A peak scaled from 64x64 viewBox
    const s = emblemBox / 64;
    const ox = lockupStartX;
    const oy = emblemTopY;
    ctx.fillStyle = '#09090B';
    ctx.beginPath();
    ctx.moveTo(ox + 32 * s, oy + 15 * s);
    ctx.lineTo(ox + 49 * s, oy + 48 * s);
    ctx.lineTo(ox + 40.2 * s, oy + 48 * s);
    ctx.lineTo(ox + 32 * s, oy + 31.2 * s);
    ctx.lineTo(ox + 23.8 * s, oy + 48 * s);
    ctx.lineTo(ox + 15 * s, oy + 48 * s);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(ox + 27.4 * s, oy + 42.5 * s);
    ctx.lineTo(ox + 36.6 * s, oy + 42.5 * s);
    ctx.lineTo(ox + 34.3 * s, oy + 37.6 * s);
    ctx.lineTo(ox + 29.7 * s, oy + 37.6 * s);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 32px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(headerText, lockupStartX + emblemBox + 14, topY);
    ctx.textAlign = 'center';

    ctx.fillStyle = '#A1A1AA';
    ctx.font = '500 22px "Instrument Sans", system-ui, sans-serif';
    const campusText = [user.institution, user.studyLevel]
      .filter((v) => v && v !== 'University' && v !== 'Undergraduate')
      .join(' · ');
    ctx.fillText(campusText || 'University Study Milestone', width / 2, topY + 42);

    // 2. Expressive Student Avatar
    const avatarCenterY = isTall ? 460 : 310;
    const avatarR = isTall ? 124 : 88;
    const orb = AVATAR_ORB_PALETTES[identity.avatarConfig.orbStyle] || AVATAR_ORB_PALETTES.midnight;
    const ring = AVATAR_RING_COLORS[identity.avatarConfig.ringColor] || AVATAR_RING_COLORS.cobalt;
    const eyes = resolveEffectiveEyeStyle(identity.avatarConfig, habitProfile);
    const letter = getDisplayInitial(user.fullName, user.initials);

    // Ring halo
    ctx.save();
    ctx.shadowColor = ring.stroke;
    ctx.shadowBlur = 36;
    ctx.beginPath();
    ctx.arc(width / 2, avatarCenterY, avatarR + 4, 0, Math.PI * 2);
    ctx.strokeStyle = ring.stroke;
    ctx.lineWidth = 8;
    ctx.stroke();
    ctx.restore();

    let drewCustomPhoto = false;
    if (identity.avatarConfig.customPhotoUrl) {
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = reject;
          el.src = identity.avatarConfig.customPhotoUrl || '';
        });
        ctx.save();
        ctx.beginPath();
        ctx.arc(width / 2, avatarCenterY, avatarR, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(img, width / 2 - avatarR, avatarCenterY - avatarR, avatarR * 2, avatarR * 2);
        ctx.restore();
        drewCustomPhoto = true;
      } catch {
        drewCustomPhoto = false;
      }
    }

    if (!drewCustomPhoto) {
      const orbGrad = ctx.createRadialGradient(
        width / 2,
        avatarCenterY - avatarR * 0.2,
        avatarR * 0.1,
        width / 2,
        avatarCenterY,
        avatarR
      );
      orbGrad.addColorStop(0, orb.center);
      orbGrad.addColorStop(1, orb.edge);
      ctx.fillStyle = orbGrad;
      ctx.beginPath();
      ctx.arc(width / 2, avatarCenterY, avatarR, 0, Math.PI * 2);
      ctx.fill();

      // Eyes
      const scale = avatarR / 46;
      ctx.save();
      ctx.translate(width / 2 - 50 * scale, avatarCenterY - 50 * scale);
      ctx.scale(scale, scale);
      ctx.strokeStyle = orb.eye;
      ctx.fillStyle = orb.eye;
      ctx.lineCap = 'round';

      if (eyes === 'happy') {
        ctx.lineWidth = 5.2;
        ctx.beginPath();
        ctx.moveTo(27, 39);
        ctx.quadraticCurveTo(34.5, 32.5, 42, 38);
        ctx.moveTo(58, 38);
        ctx.quadraticCurveTo(65.5, 32.5, 73, 39);
        ctx.stroke();
      } else if (eyes === 'focused') {
        ctx.beginPath();
        ctx.arc(35, 36.5, 4.4, 0, Math.PI * 2);
        ctx.arc(65, 36.5, 4.4, 0, Math.PI * 2);
        ctx.fill();
      } else if (eyes === 'wink') {
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(27, 39);
        ctx.quadraticCurveTo(34.5, 32.5, 42, 38);
        ctx.moveTo(59, 37);
        ctx.lineTo(72, 37);
        ctx.stroke();
      } else if (eyes === 'glasses') {
        ctx.lineWidth = 3.4;
        roundRectPath(ctx, 24, 30, 20, 14, 5.5);
        ctx.stroke();
        roundRectPath(ctx, 56, 30, 20, 14, 5.5);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(44, 36.5);
        ctx.lineTo(56, 36.5);
        ctx.stroke();
      } else if (eyes === 'starry') {
        ctx.fillStyle = '#FBBF24';
        for (const cx of [35, 65]) {
          ctx.beginPath();
          ctx.moveTo(cx, 29);
          ctx.lineTo(cx + 2.2, 34.6);
          ctx.lineTo(cx + 7.8, 36.8);
          ctx.lineTo(cx + 2.2, 39);
          ctx.lineTo(cx, 44.6);
          ctx.lineTo(cx - 2.2, 39);
          ctx.lineTo(cx - 7.8, 36.8);
          ctx.lineTo(cx - 2.2, 34.6);
          ctx.closePath();
          ctx.fill();
        }
      } else {
        ctx.lineWidth = 4.4;
        ctx.beginPath();
        ctx.moveTo(28, 38);
        ctx.quadraticCurveTo(35, 41.5, 42, 38);
        ctx.moveTo(58, 38);
        ctx.quadraticCurveTo(65, 41.5, 72, 38);
        ctx.stroke();
      }
      ctx.restore();

      // Initial letter
      ctx.fillStyle = orb.text;
      ctx.font = `600 ${Math.round(avatarR * 0.58)}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(letter, width / 2, avatarCenterY + avatarR * 0.34);
    }

    // 3. Student's Real Name + Verified Badge + Scholar Tier
    const nameY = avatarCenterY + avatarR + (isTall ? 72 : 54);
    const displayName = getDisplayName(user.fullName, user.email);
    ctx.textBaseline = 'alphabetic';
    ctx.font = `700 ${isTall ? 56 : 44}px "Plus Jakarta Sans", system-ui, sans-serif`;
    const nameWidth = ctx.measureText(displayName).width;
    const badgeSpace = badgeStatus.verified ? (isTall ? 52 : 42) : 0;
    const startX = width / 2 - (nameWidth + badgeSpace) / 2;

    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'left';
    ctx.fillText(displayName, startX, nameY);

    if (badgeStatus.verified) {
      drawVerifiedBadge(
        ctx,
        startX + nameWidth + (isTall ? 32 : 26),
        nameY - (isTall ? 18 : 14),
        isTall ? 21 : 17
      );
    }

    ctx.textAlign = 'center';
    ctx.fillStyle = '#A1A1AA';
    ctx.font = `500 ${isTall ? 28 : 22}px "Instrument Sans", system-ui, sans-serif`;
    ctx.fillText(
      `Level ${levelInfo.level} · ${levelInfo.title}`,
      width / 2,
      nameY + (isTall ? 44 : 34)
    );

    // 4. Center Milestone Card (Pure Obsidian Neutral)
    const boxX = 112;
    const boxW = width - 224;
    const boxY = isTall ? 790 : 510;
    const boxH = isTall ? 650 : 370;

    ctx.fillStyle = 'rgba(14, 14, 16, 0.96)';
    ctx.strokeStyle =
      payload.kind === 'exam' ? 'rgba(52, 211, 153, 0.42)' : 'rgba(251, 191, 36, 0.42)';
    ctx.lineWidth = 3;
    roundRectPath(ctx, boxX, boxY, boxW, boxH, 36);
    ctx.fill();
    ctx.stroke();

    // Accent pill label
    ctx.fillStyle = payload.kind === 'exam' ? '#34D399' : '#FBBF24';
    ctx.font = `700 ${isTall ? 28 : 22}px "Space Mono", monospace`;
    ctx.fillText(
      (payload.courseLabel || payload.headline).toUpperCase(),
      width / 2,
      boxY + (isTall ? 92 : 66)
    );

    // Big Stat
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 ${isTall ? 156 : 108}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.fillText(payload.bigStat, width / 2, boxY + (isTall ? 285 : 190));

    ctx.fillStyle = '#D4D4D8';
    ctx.font = `600 ${isTall ? 36 : 26}px "Instrument Sans", system-ui, sans-serif`;
    ctx.fillText(payload.bigStatLabel, width / 2, boxY + (isTall ? 355 : 240));

    // Divider + Dual Sub-Stats
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(boxX + 64, boxY + (isTall ? 430 : 272));
    ctx.lineTo(boxX + boxW - 64, boxY + (isTall ? 430 : 272));
    ctx.stroke();

    const leftVal = payload.subStatLeftValue ?? `${habitProfile.weeklyXp} XP`;
    const leftLbl = payload.subStatLeftLabel ?? 'Weekly XP';
    const rightVal = payload.subStatRightValue ?? `Lv.${levelInfo.level} ${levelInfo.title}`;
    const rightLbl = payload.subStatRightLabel ?? 'Scholar Rank';

    const subY = boxY + (isTall ? 520 : 326);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${isTall ? 40 : 28}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.fillText(leftVal, width * 0.31, subY);
    ctx.fillText(rightVal, width * 0.69, subY);

    ctx.fillStyle = '#A1A1AA';
    ctx.font = `500 ${isTall ? 24 : 18}px "Instrument Sans", system-ui, sans-serif`;
    ctx.fillText(leftLbl, width * 0.31, subY + (isTall ? 40 : 28));
    ctx.fillText(rightLbl, width * 0.69, subY + (isTall ? 40 : 28));

    // 5. Footer Branding
    const footerY = isTall ? 1720 : 970;
    ctx.fillStyle = '#E4E4E7';
    ctx.font = `600 ${isTall ? 30 : 23}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.fillText('Study smarter. Master every exam.', width / 2, footerY);

    ctx.fillStyle = '#F59E0B';
    ctx.font = `600 ${isTall ? 28 : 22}px "Space Mono", monospace`;
    ctx.fillText('apexstudyai.com.ng', width / 2, footerY + (isTall ? 46 : 34));
  }, [badgeStatus.verified, format, habitProfile, identity, levelInfo, payload, user]);

  useEffect(() => {
    if (!open) return;
    void renderCardToCanvas();
  }, [open, renderCardToCanvas]);

  const handleDownload = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement('a');
    link.download = `apexstudy-${payload.kind}-${format}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
    setShareFeedback('Card saved! Ready to post on WhatsApp Status.');
    window.setTimeout(() => setShareFeedback(null), 3500);
  };

  const handleNativeShare = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setSharing(true);
    try {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/png')
      );
      if (blob && typeof navigator !== 'undefined' && navigator.share) {
        const file = new File([blob], `apexstudy-${payload.kind}.png`, { type: 'image/png' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({
            title: 'My ApexStudy AI Milestone',
            text: `${payload.bigStat} ${payload.bigStatLabel} on ApexStudy AI! apexstudyai.com.ng`,
            files: [file],
          });
          setShareFeedback('Shared!');
          return;
        }
      }
      handleDownload();
    } catch {
      // User cancelled share sheet or unsupported — fall back silently
    } finally {
      setSharing(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={onClose}
        >
          <motion.div
            initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={prefersReducedMotion ? undefined : { opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="share-card-title"
            className="w-full max-w-md rounded-md border border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-[#0E0E10] shadow-2xl overflow-hidden flex flex-col max-h-[92dvh]"
          >
            <div className="px-5 py-4 border-b border-light-outline-variant/80 dark:border-dark-outline-variant/80 flex items-center justify-between gap-3">
              <div>
                <h2
                  id="share-card-title"
                  className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface"
                >
                  Share your study milestone
                </h2>
                <p className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Built for WhatsApp Status, X, and Instagram Stories
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close share modal"
                className="w-9 h-9 rounded-full inline-flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            <div className="p-5 overflow-y-auto flex flex-col items-center gap-4">
              {/* Format Toggle */}
              <div className="inline-flex rounded-full bg-light-surface-container dark:bg-dark-surface-container p-1">
                <button
                  type="button"
                  onClick={() => setFormat('status')}
                  className={`px-3.5 py-1.5 rounded-full font-label text-xs transition-colors ${
                    format === 'status'
                      ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                      : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                  }`}
                >
                  WhatsApp Status (9:16)
                </button>
                <button
                  type="button"
                  onClick={() => setFormat('square')}
                  className={`px-3.5 py-1.5 rounded-full font-label text-xs transition-colors ${
                    format === 'square'
                      ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                      : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                  }`}
                >
                  Square Post (1:1)
                </button>
              </div>

              {/* Live High-DPI Canvas Preview */}
              <div className="w-full flex justify-center">
                <canvas
                  ref={canvasRef}
                  className={`rounded-md shadow-lg border border-white/10 ${
                    format === 'status' ? 'max-h-[46dvh] w-auto' : 'max-w-[300px] w-full h-auto'
                  }`}
                />
              </div>

              {shareFeedback && (
                <p className="font-label text-xs text-emerald-600 dark:text-emerald-400 text-center">
                  {shareFeedback}
                </p>
              )}
            </div>

            <div className="px-5 py-4 border-t border-light-outline-variant/80 dark:border-dark-outline-variant/80 flex items-center gap-2.5">
              <button
                type="button"
                onClick={handleDownload}
                className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-4 py-2 font-label text-label-md hover:border-light-primary transition-colors"
              >
                <span className="material-symbols-outlined text-[18px]">download</span>
                <span>Save PNG</span>
              </button>
              <button
                type="button"
                disabled={sharing}
                onClick={() => void handleNativeShare()}
                className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-4 py-2 font-label text-label-md hover:opacity-95 transition-opacity disabled:opacity-60"
              >
                <span className="material-symbols-outlined text-[18px]">share</span>
                <span>{sharing ? 'Preparing…' : 'Share Now'}</span>
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
