import { useEffect, useState } from 'react';
import { AuthenticateWithRedirectCallback, SignIn, SignUp } from '@clerk/react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ApexBrandLogo, APEXSTUDY_SUPPORT_WHATSAPP_URL } from './ApexBrandLogo';
import {
  AuthEntryStage,
  isSsoCallbackUrl,
  navigateAuthUrl,
  resolveAuthStageFromLocation,
} from '../lib/authRouting';
import { captureReferralFromUrl } from '../lib/referrals';
import { lookupReferralCodeApi } from '../lib/api';
import { LegalDocTab, LegalModal } from './LegalModal';

const VALUE_HIGHLIGHTS = [
  {
    icon: 'menu_book',
    title: 'University Course & Exam Studio',
    description: 'Start immediately with curated 100-level university courses or upload your own lecture PDFs and slides from any department.',
  },
  {
    icon: 'auto_stories',
    title: 'Step-by-Step Guided Tutoring',
    description: 'An AI teacher that builds deep step-by-step understanding with clear explanations, visual diagrams, and quick mastery checks.',
  },
  {
    icon: 'assignment_turned_in',
    title: 'Timed Practice Quizzes & Diagnostic Review',
    description: 'Take realistic objective and theory quiz practice exams modeled on university marking schemes, complete with diagnostic feedback.',
  },
];

export function WelcomeAuthView() {
  const [stage, setStage] = useState<AuthEntryStage>(() => resolveAuthStageFromLocation());
  const [isHandlingCallback, setIsHandlingCallback] = useState<boolean>(() => isSsoCallbackUrl());
  const [invitedBy, setInvitedBy] = useState<{ name: string; partnerType: 'ambassador' | 'tutorial' } | null>(null);
  const [legalModal, setLegalModal] = useState<LegalDocTab | null>(null);
  const prefersReducedMotion = useReducedMotion();

  useEffect(() => {
    const code = captureReferralFromUrl();
    if (!code) return;
    let cancelled = false;
    void lookupReferralCodeApi(code).then((res) => {
      if (!cancelled && res.valid && res.partnerName) {
        setInvitedBy({
          name: res.partnerName,
          partnerType: res.partnerType === 'tutorial' ? 'tutorial' : 'ambassador',
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const syncFromLocation = () => {
      setStage(resolveAuthStageFromLocation());
      setIsHandlingCallback(isSsoCallbackUrl());
    };

    window.addEventListener('popstate', syncFromLocation);
    window.addEventListener('hashchange', syncFromLocation);
    return () => {
      window.removeEventListener('popstate', syncFromLocation);
      window.removeEventListener('hashchange', syncFromLocation);
    };
  }, []);

  const goToStage = (next: 'welcome' | 'sign-up' | 'sign-in') => {
    const targetPath = next === 'welcome' ? '/' : `/${next}`;
    navigateAuthUrl(targetPath, false);
    setStage(next);
    setIsHandlingCallback(false);
  };

  const clerkAppearance = {
    elements: {
      rootBox: 'w-full max-w-[420px] flex justify-center',
      cardBox: 'w-full max-w-full shadow-sm rounded-md',
    },
  };

  return (
    <div className="min-h-[100dvh] w-full bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface flex flex-col overflow-x-hidden">
      {/* Quiet Top Bar */}
      <header className="w-full max-w-5xl mx-auto px-5 md:px-8 h-16 flex items-center justify-between gap-4">
        <ApexBrandLogo size="sm" />
        <a
          href={APEXSTUDY_SUPPORT_WHATSAPP_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-[40px] px-3 inline-flex items-center gap-1.5 rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-primary dark:hover:text-dark-primary font-label text-label-md transition-colors whitespace-nowrap shrink-0"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            support_agent
          </span>
          <span>Support</span>
        </a>
      </header>

      <main className="flex-1 w-full max-w-5xl mx-auto px-5 md:px-8 py-6 md:py-12 pb-[max(2rem,env(safe-area-inset-bottom))] flex flex-col justify-center">
        <AnimatePresence mode="wait">
          {stage === 'welcome' ? (
            <motion.section
              key="welcome"
              initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReducedMotion ? undefined : { opacity: 0, y: -10 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center"
            >
              {/* Primary Hero & Actions */}
              <div className="lg:col-span-7 flex flex-col gap-6">
                <div className="flex flex-col gap-3">
                  {invitedBy && (
                    <div className="inline-flex items-center gap-1.5 self-start rounded-DEFAULT border border-light-primary/25 dark:border-dark-primary/30 bg-light-secondary-container/45 dark:bg-dark-primary-container/40 px-3 py-1.5 font-label text-xs text-light-primary dark:text-dark-primary">
                      <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                        verified
                      </span>
                      <span>
                        Invited by {invitedBy.name} · 10% off your first upgrade
                      </span>
                    </div>
                  )}
                  <p className="font-label text-label-md text-[#8E4E00] dark:text-[#FFB778]">
                    Personalized AI Tutor · University Course &amp; Exam Studio
                  </p>
                  <h1 className="font-display text-[32px] sm:text-[40px] lg:text-[46px] leading-[1.12] tracking-tight text-light-on-surface dark:text-dark-on-surface text-balance">
                    Study to your apex with step-by-step AI tutoring.
                  </h1>
                  <p className="font-body text-body-md sm:text-body-lg text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-xl text-pretty">
                    Your personalized university tutor for lecture notes, past questions, and timed quiz practice exams—tailored to your level, faculty, and learning style in under a minute.
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1 max-w-md">
                  <button
                    type="button"
                    onClick={() => goToStage('sign-up')}
                    className="min-h-[48px] flex-1 inline-flex items-center justify-center gap-2 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-6 py-3 font-label text-label-lg hover:bg-light-primary-container transition-colors whitespace-nowrap"
                  >
                    <span>Get started</span>
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      arrow_forward
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => goToStage('sign-in')}
                    className="min-h-[48px] inline-flex items-center justify-center rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-light-on-surface dark:text-dark-on-surface px-6 py-3 font-label text-label-lg hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container transition-colors whitespace-nowrap"
                  >
                    I already have an account
                  </button>
                </div>
              </div>

              {/* Clean Editorial Value Stack */}
              <div className="lg:col-span-5 flex flex-col divide-y divide-light-outline-variant/60 dark:divide-dark-outline-variant/60 border-t lg:border-t-0 lg:border-l border-light-outline-variant/60 dark:border-dark-outline-variant/60 pt-6 lg:pt-0 lg:pl-10">
                {VALUE_HIGHLIGHTS.map((item) => (
                  <div key={item.title} className="py-4 first:pt-0 last:pb-0 flex items-start gap-3.5">
                    <span className="inline-flex items-center justify-center w-10 h-10 rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container text-light-primary dark:text-dark-primary shrink-0 mt-0.5">
                      <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                        {item.icon}
                      </span>
                    </span>
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <h2 className="font-headline text-[16px] leading-snug text-light-on-surface dark:text-dark-on-surface">
                        {item.title}
                      </h2>
                      <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
                        {item.description}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </motion.section>
          ) : stage === 'sso-callback' ? (
            <motion.section
              key="sso-callback"
              initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReducedMotion ? undefined : { opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="w-full max-w-md mx-auto flex flex-col items-center text-center gap-4 py-12"
            >
              <span
                className="w-10 h-10 rounded-full border-2 border-light-primary/25 border-t-light-primary dark:border-dark-primary/25 dark:border-t-dark-primary animate-spin"
                aria-hidden="true"
              />
              <div className="flex flex-col gap-1">
                <h1 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                  Completing your sign-in…
                </h1>
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Taking you straight into your ApexStudy AI study spaces.
                </p>
              </div>
              <AuthenticateWithRedirectCallback
                signInUrl="/sign-in"
                signUpUrl="/sign-up"
                signInFallbackRedirectUrl="/"
                signUpFallbackRedirectUrl="/"
                continueSignUpUrl="/sign-up/continue"
              />
            </motion.section>
          ) : (
            <motion.section
              key={stage}
              initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReducedMotion ? undefined : { opacity: 0, y: -10 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="w-full max-w-[440px] mx-auto flex flex-col items-center gap-5"
            >
              {!isHandlingCallback && (
                <>
                  <div className="w-full flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => goToStage('welcome')}
                      className="min-h-[44px] -ml-2 px-2.5 inline-flex items-center gap-1.5 rounded-full font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container transition-colors"
                    >
                      <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                        arrow_back
                      </span>
                      <span>Back</span>
                    </button>
                    <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      {stage === 'sign-up' ? 'Create account' : 'Welcome back'}
                    </span>
                  </div>

                  <div className="text-center flex flex-col items-center gap-1.5">
                    <h1 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
                      {stage === 'sign-up' ? 'Start your ApexStudy AI account' : 'Sign in to ApexStudy AI'}
                    </h1>
                    <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      {stage === 'sign-up'
                        ? 'Next, we’ll personalize your level, courses, and tutoring style.'
                        : 'Pick up right where you left off across all your study spaces.'}
                    </p>
                  </div>
                </>
              )}

              {isHandlingCallback && (
                <div className="text-center flex flex-col items-center gap-1">
                  <h1 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                    Completing your sign-in…
                  </h1>
                  <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Redirecting you directly into ApexStudy AI.
                  </p>
                </div>
              )}

              <div className="w-full flex justify-center">
                {stage === 'sign-in' ? (
                  <SignIn
                    routing="path"
                    path="/sign-in"
                    signUpUrl="/sign-up"
                    fallbackRedirectUrl="/"
                    signUpFallbackRedirectUrl="/"
                    appearance={clerkAppearance}
                  />
                ) : (
                  <SignUp
                    routing="path"
                    path="/sign-up"
                    signInUrl="/sign-in"
                    fallbackRedirectUrl="/"
                    signInFallbackRedirectUrl="/"
                    appearance={clerkAppearance}
                  />
                )}
              </div>

              {!isHandlingCallback && (
                <button
                  type="button"
                  onClick={() => goToStage(stage === 'sign-in' ? 'sign-up' : 'sign-in')}
                  className="min-h-[44px] px-4 inline-flex items-center justify-center font-label text-label-md text-light-primary dark:text-dark-primary hover:underline"
                >
                  {stage === 'sign-in'
                    ? 'New to ApexStudy AI? Create an account'
                    : 'Already have an account? Sign in'}
                </button>
              )}
            </motion.section>
          )}
        </AnimatePresence>
      </main>

      <footer className="w-full max-w-5xl mx-auto px-5 md:px-8 py-4 border-t border-light-outline-variant/40 dark:border-dark-outline-variant/40 flex flex-wrap items-center justify-between gap-2 text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
        <span>© {new Date().getFullYear()} ApexStudy AI</span>
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => setLegalModal('terms')}
            className="hover:text-light-primary dark:hover:text-dark-primary transition-colors"
          >
            Terms of Service
          </button>
          <button
            type="button"
            onClick={() => setLegalModal('privacy')}
            className="hover:text-light-primary dark:hover:text-dark-primary transition-colors"
          >
            Privacy Policy
          </button>
        </div>
      </footer>

      <LegalModal
        open={legalModal !== null}
        initialTab={legalModal || 'terms'}
        onClose={() => setLegalModal(null)}
      />
    </div>
  );
}
