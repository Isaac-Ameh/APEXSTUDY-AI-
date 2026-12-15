import { useState, FormEvent, useEffect } from 'react';
import { useUser, SignIn, SignUp } from '@clerk/react';
import { UserAccount } from '../types';
import {
  computeInitials,
  loadAllUsers,
  saveAllUsers,
  setActiveSessionUserId,
} from '../lib/storage';

interface AuthViewProps {
  onAuthenticated: (user: UserAccount) => void;
}

export function AuthView({ onAuthenticated }: AuthViewProps) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [institution, setInstitution] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [forgotNotice, setForgotNotice] = useState('');

  const clerkPubKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY || '';
  const hasClerkConfigured = Boolean(clerkPubKey && clerkPubKey.trim() && !clerkPubKey.startsWith('MY_') && clerkPubKey.startsWith('pk_'));

  const clerkUser = hasClerkConfigured ? useUser() : { user: null, isLoaded: true };

  // Sync Clerk authenticated user to Supabase backend & App state
  useEffect(() => {
    if (clerkUser.isLoaded && clerkUser.user) {
      const u = clerkUser.user;
      const primaryEmail = u.primaryEmailAddress?.emailAddress || u.emailAddresses?.[0]?.emailAddress || 'student@university.edu';
      const name = u.fullName || u.username || 'ApexStudent';
      const clerkId = u.id;

      // Sync backend
      fetch('/api/auth/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clerkUserId: clerkId,
          email: primaryEmail,
          fullName: name,
          institution: 'University Student',
          studyLevel: 'Undergraduate',
          initials: computeInitials(name),
        }),
      })
        .then((res) => res.json())
        .then((data) => {
          const account: UserAccount = {
            id: data.userId || clerkId,
            fullName: name,
            email: primaryEmail,
            institution: 'University Student',
            studyLevel: 'Undergraduate',
            initials: computeInitials(name),
            planName: 'ApexStudy Pro — Semester Plan',
            planStatus: 'Pro · Active',
            renewsOn: 'Jan 18, 2027',
            settings: {
              defaultExamFormat: 'theory',
              mathSymbolHelperBar: true,
              voiceDictation: true,
              studyReminders: false,
              theme: 'light',
            },
            createdAt: new Date().toISOString(),
          };
          onAuthenticated(account);
        })
        .catch(() => {
          const account: UserAccount = {
            id: clerkId,
            fullName: name,
            email: primaryEmail,
            institution: 'University Student',
            studyLevel: 'Undergraduate',
            initials: computeInitials(name),
            planName: 'ApexStudy Pro — Semester Plan',
            planStatus: 'Pro · Active',
            renewsOn: 'Jan 18, 2027',
            settings: {
              defaultExamFormat: 'theory',
              mathSymbolHelperBar: true,
              voiceDictation: true,
              studyReminders: false,
              theme: 'light',
            },
            createdAt: new Date().toISOString(),
          };
          onAuthenticated(account);
        });
    }
  }, [clerkUser.isLoaded, clerkUser.user, onAuthenticated]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setForgotNotice('');

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setError('Please enter a valid university or personal email address.');
      return;
    }

    const users = loadAllUsers();

    if (mode === 'signin') {
      if (!password) {
        setError('Please enter your password.');
        return;
      }
      const match = Object.values(users).find((u) => u.email.toLowerCase() === trimmedEmail);
      if (!match) {
        setError('No account found for that email. Switch to Create account to get started.');
        return;
      }
      if (match.password && match.password !== password) {
        setError('Incorrect password. Please try again.');
        return;
      }
      setActiveSessionUserId(match.id);
      onAuthenticated(match);
      return;
    }

    if (!fullName.trim()) {
      setError('Please enter your full name.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    const existing = Object.values(users).find((u) => u.email.toLowerCase() === trimmedEmail);
    if (existing) {
      setError('An account with this email already exists. Switch to Sign in.');
      return;
    }

    const newUser: UserAccount & { password?: string } = {
      id: `user-${Date.now()}`,
      fullName: fullName.trim(),
      email: trimmedEmail,
      institution: institution.trim() || 'University Student',
      studyLevel: institution.trim() || 'Undergraduate',
      initials: computeInitials(fullName),
      planName: 'ApexStudy Pro — Semester Plan',
      planStatus: 'Pro · Active',
      renewsOn: 'Jan 18, 2027',
      settings: {
        defaultExamFormat: 'theory',
        mathSymbolHelperBar: true,
        voiceDictation: true,
        studyReminders: false,
        theme: 'light',
      },
      createdAt: new Date().toISOString(),
      password,
    };

    users[newUser.id] = newUser;
    saveAllUsers(users);
    setActiveSessionUserId(newUser.id);
    onAuthenticated(newUser);
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-4 md:px-6 py-8 md:py-12 bg-light-surface dark:bg-dark-surface">
      {/* Brand Mark */}
      <div className="flex items-center gap-2 md:gap-2.5 mb-6 md:mb-8">
        <span className="inline-flex items-center justify-center w-9 h-9 md:w-10 md:h-10 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary">
          <span className="material-symbols-outlined text-[18px] md:text-[20px]" aria-hidden="true">
            school
          </span>
        </span>
        <span className="font-headline text-headline-sm md:text-headline-md text-light-on-surface dark:text-dark-on-surface">
          ApexStudy
        </span>
      </div>

      {/* Centered Auth Card / Clerk Component */}
      <main className="w-full max-w-[440px] rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-5 md:p-8 flex flex-col gap-5 md:gap-6">
        {hasClerkConfigured ? (
          <div className="flex flex-col items-center justify-center py-2">
            {mode === 'signin' ? (
              <SignIn routing="hash" />
            ) : (
              <SignUp routing="hash" />
            )}
            <div className="mt-4 flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setMode(mode === 'signin' ? 'signup' : 'signin')}
                className="font-label text-label-md text-light-primary dark:text-dark-primary hover:underline"
              >
                {mode === 'signin' ? 'Need an account? Sign up' : 'Already have an account? Sign in'}
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Mode Switcher */}
            <div
              className="grid grid-cols-2 gap-1 md:gap-1.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container p-1"
              role="tablist"
              aria-label="Authentication mode"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signin'}
                onClick={() => {
                  setMode('signin');
                  setError('');
                  setForgotNotice('');
                }}
                className={
                  mode === 'signin'
                    ? 'rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface py-1.5 md:py-2 font-label text-label-md md:text-label-lg shadow-sm'
                    : 'rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant py-1.5 md:py-2 font-label text-label-md md:text-label-lg hover:text-light-on-surface dark:hover:text-dark-on-surface'
                }
              >
                Sign in
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signup'}
                onClick={() => {
                  setMode('signup');
                  setError('');
                  setForgotNotice('');
                }}
                className={
                  mode === 'signup'
                    ? 'rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface py-1.5 md:py-2 font-label text-label-md md:text-label-lg shadow-sm'
                    : 'rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant py-1.5 md:py-2 font-label text-label-md md:text-label-lg hover:text-light-on-surface dark:hover:text-dark-on-surface'
                }
              >
                Create account
              </button>
            </div>

            <header className="flex flex-col gap-1">
              <h1 className="font-headline text-headline-sm md:text-headline-md text-light-on-surface dark:text-dark-on-surface">
                {mode === 'signin' ? 'Welcome back' : 'Create your account'}
              </h1>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-balance">
                {mode === 'signin'
                  ? 'Continue your course conversations and practice exams.'
                  : 'Start learning from prepared courses or upload your own notes.'}
              </p>
            </header>

            {error && (
              <div
                role="alert"
                className="rounded-DEFAULT bg-light-error-container text-light-on-error-container px-4 py-3 font-body text-body-sm flex items-start gap-2"
              >
                <span className="material-symbols-outlined text-[18px] shrink-0 mt-0.5" aria-hidden="true">
                  error
                </span>
                <span>{error}</span>
              </div>
            )}

            {forgotNotice && (
              <div
                role="status"
                className="rounded-DEFAULT bg-light-secondary-container text-light-on-secondary-container px-4 py-3 font-body text-body-sm"
              >
                {forgotNotice}
              </div>
            )}

            <form onSubmit={handleSubmit} className="flex flex-col gap-3.5 md:gap-4">
              {mode === 'signup' && (
                <label className="flex flex-col gap-1 md:gap-1.5">
                  <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                    Full name
                  </span>
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Your full name"
                    className="w-full rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container px-3.5 md:px-4 py-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-outline focus:border-light-primary focus:ring-1 focus:ring-light-primary focus:outline-none"
                  />
                </label>
              )}

              <label className="flex flex-col gap-1 md:gap-1.5">
                <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                  University or personal email
                </span>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="student@university.edu"
                  className="w-full rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container px-3.5 md:px-4 py-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-outline focus:border-light-primary focus:ring-1 focus:ring-light-primary focus:outline-none"
                />
              </label>

              {mode === 'signup' && (
                <label className="flex flex-col gap-1 md:gap-1.5">
                  <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                    Institution or level (optional)
                  </span>
                  <input
                    type="text"
                    value={institution}
                    onChange={(e) => setInstitution(e.target.value)}
                    placeholder="e.g. 200-level · Computer Science"
                    className="w-full rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container px-3.5 md:px-4 py-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-outline focus:border-light-primary focus:ring-1 focus:ring-light-primary focus:outline-none"
                  />
                </label>
              )}

              <div className="flex flex-col gap-1 md:gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="auth-password"
                    className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface"
                  >
                    Password
                  </label>
                </div>
                <div className="relative flex items-center">
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === 'signin' ? 'Enter your password' : 'At least 8 characters'}
                    className="w-full rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container pl-3.5 md:pl-4 pr-11 py-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-outline focus:border-light-primary focus:ring-1 focus:ring-light-primary focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 md:right-3 text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface p-1.5"
                  >
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      {showPassword ? 'visibility_off' : 'visibility'}
                    </span>
                  </button>
                </div>
              </div>

              <button
                type="submit"
                className="mt-1 md:mt-2 w-full inline-flex items-center justify-center gap-2 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 md:px-6 py-2.5 font-label text-label-lg transition-colors duration-state-change ease-state-change hover:bg-light-primary-container"
              >
                <span>
                  {mode === 'signin' ? (
                    <>
                      Sign in<span className="hidden md:inline"> to ApexStudy</span>
                    </>
                  ) : (
                    'Create account'
                  )}
                </span>
              </button>
            </form>
          </>
        )}

        <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-center text-pretty">
          Your uploaded notes and learning state stay private to your account.
        </p>
      </main>
    </div>
  );
}
