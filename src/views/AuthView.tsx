import { useState, FormEvent } from 'react';
import { UserAccount } from '../types';
import {
  computeInitials,
  DEFAULT_USER_ID,
  getSeedUser,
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

  const handleGoogleSignIn = () => {
    const users = loadAllUsers();
    const seed = users[DEFAULT_USER_ID] || getSeedUser();
    users[seed.id] = { ...seed, password: users[seed.id]?.password || 'password123' };
    saveAllUsers(users);
    setActiveSessionUserId(seed.id);
    onAuthenticated(seed);
  };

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
        setError('Incorrect password. Please try again or use Forgot password.');
        return;
      }
      setActiveSessionUserId(match.id);
      onAuthenticated(match);
      return;
    }

    // Create account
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
    <div className="min-h-screen flex flex-col items-center justify-center px-6 py-12 bg-light-surface dark:bg-dark-surface">
      {/* Brand Mark */}
      <div className="flex items-center gap-2.5 mb-8">
        <span className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary">
          <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
            school
          </span>
        </span>
        <span className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
          ApexStudy
        </span>
      </div>

      {/* Centered Auth Card */}
      <main className="w-full max-w-[440px] rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-8 flex flex-col gap-6">
        {/* Mode Switcher */}
        <div
          className="grid grid-cols-2 gap-1.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container p-1"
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
                ? 'rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface py-2 font-label text-label-lg shadow-sm'
                : 'rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant py-2 font-label text-label-lg hover:text-light-on-surface dark:hover:text-dark-on-surface'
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
                ? 'rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface py-2 font-label text-label-lg shadow-sm'
                : 'rounded-full text-light-on-surface-variant dark:text-dark-on-surface-variant py-2 font-label text-label-lg hover:text-light-on-surface dark:hover:text-dark-on-surface'
            }
          >
            Create account
          </button>
        </div>

        <header className="flex flex-col gap-1">
          <h1 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
            {mode === 'signin' ? 'Welcome back' : 'Create your account'}
          </h1>
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-balance">
            {mode === 'signin'
              ? 'Continue your course conversations and practice exams.'
              : 'Start learning from prepared courses or upload your own notes.'}
          </p>
        </header>

        {/* Google Alternative */}
        <button
          type="button"
          onClick={handleGoogleSignIn}
          className="w-full inline-flex items-center justify-center gap-2.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-5 py-2.5 font-label text-label-lg transition-colors duration-state-change ease-state-change hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high"
        >
          <span className="material-symbols-outlined text-[18px] text-light-primary dark:text-dark-primary" aria-hidden="true">
            account_circle
          </span>
          <span>Continue with Google (Adaora Okafor)</span>
        </button>

        <div className="flex items-center gap-3">
          <div className="flex-1 h-px bg-light-outline-variant dark:bg-dark-outline-variant" />
          <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            or with email
          </span>
          <div className="flex-1 h-px bg-light-outline-variant dark:bg-dark-outline-variant" />
        </div>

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

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          {mode === 'signup' && (
            <label className="flex flex-col gap-1.5">
              <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Full name
              </span>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Adaora Okafor"
                className="w-full rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container px-4 py-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-outline focus:border-light-primary focus:ring-1 focus:ring-light-primary focus:outline-none"
              />
            </label>
          )}

          <label className="flex flex-col gap-1.5">
            <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              University or personal email
            </span>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="adaora@student.edu"
              className="w-full rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container px-4 py-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-outline focus:border-light-primary focus:ring-1 focus:ring-light-primary focus:outline-none"
            />
          </label>

          {mode === 'signup' && (
            <label className="flex flex-col gap-1.5">
              <span className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Institution or level (optional)
              </span>
              <input
                type="text"
                value={institution}
                onChange={(e) => setInstitution(e.target.value)}
                placeholder="e.g. 200-level · Computer Science"
                className="w-full rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container px-4 py-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-outline focus:border-light-primary focus:ring-1 focus:ring-light-primary focus:outline-none"
              />
            </label>
          )}

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="auth-password"
                className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface"
              >
                Password
              </label>
              {mode === 'signin' && (
                <button
                  type="button"
                  onClick={() =>
                    setForgotNotice(
                      'For local preview accounts, use "Continue with Google (Adaora Okafor)" or sign in with adaora.okafor@unilag.edu.ng / password123.'
                    )
                  }
                  className="font-label text-label-md text-light-primary dark:text-dark-primary hover:underline"
                >
                  Forgot password?
                </button>
              )}
            </div>
            <div className="relative flex items-center">
              <input
                id="auth-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'signin' ? 'Enter your password' : 'At least 8 characters'}
                className="w-full rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container pl-4 pr-11 py-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-outline focus:border-light-primary focus:ring-1 focus:ring-light-primary focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-3 text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface p-1"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  {showPassword ? 'visibility_off' : 'visibility'}
                </span>
              </button>
            </div>
          </div>

          <button
            type="submit"
            className="mt-2 w-full inline-flex items-center justify-center gap-2 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-6 py-2.5 font-label text-label-lg transition-colors duration-state-change ease-state-change hover:bg-light-primary-container"
          >
            <span>{mode === 'signin' ? 'Sign in to ApexStudy' : 'Create account'}</span>
          </button>
        </form>

        <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-center text-pretty">
          Your uploaded notes and learning state stay private to your account.
        </p>
      </main>
    </div>
  );
}
