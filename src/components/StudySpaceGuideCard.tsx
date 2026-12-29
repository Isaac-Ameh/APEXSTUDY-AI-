import { memo, useState } from 'react';

interface StudySpaceGuideCardProps {
  onDismiss: () => void;
}

interface GuideGroup {
  id: 'learn' | 'track' | 'tools' | 'exams';
  shortLabel: string;
  title: string;
  icon: string;
  items: Array<{ name: string; desc: string }>;
}

const GUIDE_GROUPS: GuideGroup[] = [
  {
    id: 'learn',
    shortLabel: 'Learn',
    title: 'Learn Your Way',
    icon: 'lightbulb',
    items: [
      {
        name: 'Easy Mode',
        desc: 'Flip on in the top bar for plain English, everyday analogies, and zero heavy jargon.',
      },
      {
        name: 'Visual Slides & Auto-play',
        desc: 'Turn any lesson into swipeable cards with diagrams and optional hands-free narration.',
      },
      {
        name: 'Listen',
        desc: 'Tap Listen under any note to hear explanations read aloud while revising.',
      },
    ],
  },
  {
    id: 'track',
    shortLabel: 'Video & Track',
    title: 'Track Progress & Watch',
    icon: 'smart_display',
    items: [
      {
        name: 'Lesson Progress',
        desc: 'Tap any sub-topic part at the top to mark it Learnt—it auto-highlights in your quizzes.',
      },
      {
        name: 'Sub-Topic Videos',
        desc: 'Focused 1–20 min explainers with Connect to my notes and Test me buttons underneath.',
      },
    ],
  },
  {
    id: 'tools',
    shortLabel: 'Tools',
    title: 'Interactive Study Tools',
    icon: 'hub',
    items: [
      {
        name: 'Outline & Materials',
        desc: 'Jump to any topic, restart a part, or upload extra PDFs, slides, and photos anytime.',
      },
      {
        name: 'Visual Tree & Query Sandbox',
        desc: 'Switch XML/JSON code to Visual Tree and tap Try query to highlight live matches.',
      },
      {
        name: 'Quick Checks',
        desc: 'Test yourself inline at the end of a part with hints and instant explanations.',
      },
    ],
  },
  {
    id: 'exams',
    shortLabel: 'Exams',
    title: 'Exam Mastery Loop',
    icon: 'quiz',
    items: [
      {
        name: 'Practice Exam & Quizzes',
        desc: 'Generate timed or untimed tests focused on the exact Learnt topics you choose.',
      },
      {
        name: 'AI Diagnostic & Fix Weak Topics',
        desc: 'See exact gaps after any quiz and launch targeted re-teaching on what you missed.',
      },
    ],
  },
];

export const StudySpaceGuideCard = memo(function StudySpaceGuideCard({
  onDismiss,
}: StudySpaceGuideCardProps) {
  const [mobileTab, setMobileTab] = useState<GuideGroup['id']>('learn');
  const activeMobileGroup = GUIDE_GROUPS.find((g) => g.id === mobileTab) || GUIDE_GROUPS[0];

  return (
    <section
      aria-label="How your Study Space works"
      className="rounded-md border border-light-primary/30 dark:border-dark-primary/35 bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-3.5 sm:p-5 flex flex-col gap-3.5 min-w-0 max-w-full"
    >
      {/* Header */}
      <div className="flex items-start sm:items-center justify-between gap-2.5 border-b border-light-outline-variant/60 dark:border-dark-outline-variant/60 pb-2.5">
        <div className="flex items-start sm:items-center gap-2 min-w-0">
          <span
            className="material-symbols-outlined text-[20px] text-light-primary dark:text-dark-primary shrink-0 mt-0.5 sm:mt-0"
            aria-hidden="true"
          >
            help
          </span>
          <div className="min-w-0">
            <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface leading-snug">
              How your Study Space works
            </h2>
            <p className="font-body text-[12.5px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Everything you can use here — remove this guide anytime once you&apos;re familiar.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onDismiss}
          aria-label="Remove Study Space guide"
          className="min-h-[36px] inline-flex items-center gap-1 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface px-3 py-1 font-label text-[12px] text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container whitespace-nowrap shrink-0"
        >
          <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
            close
          </span>
          <span>Remove</span>
        </button>
      </div>

      {/* Mobile Compact Tabbed View (< 640px) */}
      <div className="flex sm:hidden flex-col gap-3 min-w-0">
        <div
          role="tablist"
          aria-label="Study Space guide sections"
          className="grid grid-cols-4 gap-1 rounded-lg bg-light-surface-container dark:bg-dark-surface-container p-1"
        >
          {GUIDE_GROUPS.map((group) => {
            const active = group.id === mobileTab;
            return (
              <button
                key={group.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setMobileTab(group.id)}
                className={`min-h-[34px] rounded-md px-1.5 py-1 font-label text-[11px] transition-colors truncate ${
                  active
                    ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface font-semibold shadow-xs'
                    : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                }`}
              >
                {group.shortLabel}
              </button>
            );
          })}
        </div>

        <div className="rounded-DEFAULT border border-light-outline-variant/65 dark:border-dark-outline-variant/65 bg-light-surface-container-low/55 dark:bg-dark-surface-container/70 p-3 flex flex-col gap-2 min-w-0">
          <div className="flex items-center gap-1.5">
            <span
              className="material-symbols-outlined text-[17px] text-light-primary dark:text-dark-primary shrink-0"
              aria-hidden="true"
            >
              {activeMobileGroup.icon}
            </span>
            <h3 className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              {activeMobileGroup.title}
            </h3>
          </div>
          <ul className="flex flex-col gap-2">
            {activeMobileGroup.items.map((item) => (
              <li key={item.name} className="font-body text-[13px] leading-[1.5] text-light-on-surface-variant dark:text-dark-on-surface-variant break-words">
                <strong className="font-medium text-light-on-surface dark:text-dark-on-surface">
                  {item.name}:
                </strong>{' '}
                {item.desc}
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Tablet & Desktop 2x2 Grid (>= 640px) */}
      <div className="hidden sm:grid sm:grid-cols-2 gap-3 min-w-0">
        {GUIDE_GROUPS.map((group) => (
          <div
            key={group.id}
            className="rounded-DEFAULT border border-light-outline-variant/65 dark:border-dark-outline-variant/65 bg-light-surface-container-low/50 dark:bg-dark-surface-container/65 p-3.5 flex flex-col gap-2 min-w-0"
          >
            <div className="flex items-center gap-1.5">
              <span
                className="material-symbols-outlined text-[17px] text-light-primary dark:text-dark-primary shrink-0"
                aria-hidden="true"
              >
                {group.icon}
              </span>
              <h3 className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                {group.title}
              </h3>
            </div>
            <ul className="flex flex-col gap-1.5">
              {group.items.map((item) => (
                <li
                  key={item.name}
                  className="font-body text-[12.5px] leading-[1.5] text-light-on-surface-variant dark:text-dark-on-surface-variant break-words"
                >
                  <strong className="font-medium text-light-on-surface dark:text-dark-on-surface">
                    {item.name}:
                  </strong>{' '}
                  {item.desc}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      {/* Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <span className="font-body text-[12px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
          You can re-open this anytime from the <strong className="font-medium text-light-on-surface dark:text-dark-on-surface">Guide (?)</strong> button in the top bar.
        </span>
        <button
          type="button"
          onClick={onDismiss}
          className="min-h-[36px] inline-flex items-center justify-center rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-4 py-1.5 font-label text-[12px] hover:opacity-95 whitespace-nowrap shrink-0"
        >
          Got it, hide guide
        </button>
      </div>
    </section>
  );
});
