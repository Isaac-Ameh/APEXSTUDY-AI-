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
import { ApexLandingPage } from './landing/ApexLandingPage';

export function WelcomeAuthView() {
  const [stage, setStage] = useState<AuthEntryStage>(() => resolveAuthStageFromLocation());
  const [isHandlingCallback, setIsHandlingCallback] = useState<boolean>(() => isSsoCallbackUrl());
  const [invitedBy, setInvitedBy] = useState<{ name: string; partnerType: 'ambassador' | 'tutorial' } | null>(null);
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
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  if (stage === 'welcome') {
    return (
      <ApexLandingPage
        invitedBy={invitedBy}
        onStartSignUp={() => goToStage('sign-up')}
        onStartSignIn={() => goToStage('sign-in')}
      />
    );
  }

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
        <button
          type="button"
          onClick={() => goToStage('welcome')}
          className="rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-light-primary"
          aria-label="Back to ApexStudy AI landing page"
        >
          <ApexBrandLogo size="sm" />
        </button>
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
          {stage === 'sso-callback' ? (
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
        <span>© {new Date().getFullYear()} ApexStudy AI · hello@apexstudyai.com.ng</span>
        <div className="flex items-center gap-4">
          <a
            href="/terms"
            className="hover:text-light-primary dark:hover:text-dark-primary transition-colors"
          >
            Terms of Service
          </a>
          <a
            href="/privacy"
            className="hover:text-light-primary dark:hover:text-dark-primary transition-colors"
          >
            Privacy Policy
          </a>
        </div>
      </footer>
    </div>
  );
}
