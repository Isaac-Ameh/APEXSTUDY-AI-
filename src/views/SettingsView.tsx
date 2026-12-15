import { useState } from 'react';
import { ExamFormat, UserAccount } from '../types';
import { computeInitials } from '../lib/storage';

interface SettingsViewProps {
  user: UserAccount;
  onUpdateUser: (updated: UserAccount) => void;
  onSignOut: () => void;
  onDeleteAccount: () => void;
}

export function SettingsView({
  user,
  onUpdateUser,
  onSignOut,
  onDeleteAccount,
}: SettingsViewProps) {
  const [fullName, setFullName] = useState(user.fullName);
  const [email, setEmail] = useState(user.email);
  const [institution, setInstitution] = useState(user.institution);
  const [studyLevel, setStudyLevel] = useState(user.studyLevel);
  const [profileSaved, setProfileSaved] = useState(false);

  const [modal, setModal] = useState<'none' | 'invoices' | 'plan' | 'delete'>('none');

  const handleSaveProfile = () => {
    const trimmedName = fullName.trim() || user.fullName;
    onUpdateUser({
      ...user,
      fullName: trimmedName,
      initials: computeInitials(trimmedName),
      email: email.trim() || user.email,
      institution: institution.trim(),
      studyLevel: studyLevel.trim(),
    });
    setProfileSaved(true);
    window.setTimeout(() => setProfileSaved(false), 2500);
  };

  const updateSetting = <K extends keyof UserAccount['settings']>(
    key: K,
    value: UserAccount['settings'][K]
  ) => {
    onUpdateUser({
      ...user,
      settings: {
        ...user.settings,
        [key]: value,
      },
    });
  };

  return (
    <main className="flex-1 w-full max-w-5xl mx-auto px-4 md:px-6 pt-5 pb-24 md:py-10 flex flex-col gap-6 md:gap-8">
      {/* Page Header & Identity Summary */}
      <section className="flex flex-wrap items-center justify-between gap-4 md:gap-6 pb-5 md:pb-6 border-b border-light-outline-variant dark:border-dark-outline-variant">
        <div className="flex items-center gap-3.5 md:gap-4 min-w-0 flex-1">
          <div className="inline-flex items-center justify-center w-12 h-12 md:w-14 md:h-14 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-headline text-headline-sm md:text-headline-md shrink-0">
            {user.initials}
          </div>
          <div className="flex flex-col gap-0.5 min-w-0">
            <h1 className="font-headline text-headline-md md:text-headline-lg text-light-on-surface dark:text-dark-on-surface">
              Settings
            </h1>
            <p className="font-body text-body-sm md:text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
              {user.fullName} · {user.email}
            </p>
          </div>
        </div>

        <nav aria-label="Settings sections" className="hidden md:flex flex-wrap items-center gap-2 shrink-0">
          <a
            href="#profile"
            className="rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-4 py-1.5 font-label text-label-md"
          >
            Profile
          </a>
          <a
            href="#subscription"
            className="rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-4 py-1.5 font-label text-label-md hover:bg-light-surface-container-low"
          >
            Subscription
          </a>
          <a
            href="#workspace-settings"
            className="rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-4 py-1.5 font-label text-label-md hover:bg-light-surface-container-low"
          >
            Workspace
          </a>
        </nav>
      </section>

      {/* 1. Profile Section */}
      <section
        id="profile"
        className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-6 flex flex-col gap-4 md:gap-5"
      >
        <header className="flex items-baseline justify-between gap-4 pb-2.5 md:pb-3 border-b border-light-surface-container dark:border-dark-surface-container">
          <div className="flex flex-col gap-0.5">
            <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
              Profile
            </h2>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Academic details used to tailor lesson pacing and exam patterns.
            </p>
          </div>
        </header>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 md:gap-5">
          <div className="flex flex-col gap-1 md:gap-1.5">
            <label htmlFor="full-name" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              Full name
            </label>
            <input
              id="full-name"
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container px-3 md:px-3.5 py-2 md:py-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:ring-light-primary"
            />
          </div>

          <div className="flex flex-col gap-1 md:gap-1.5">
            <label htmlFor="email-addr" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              University email
            </label>
            <input
              id="email-addr"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container px-3 md:px-3.5 py-2 md:py-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:ring-light-primary"
            />
          </div>

          <div className="flex flex-col gap-1 md:gap-1.5">
            <label htmlFor="institution" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              Institution
            </label>
            <input
              id="institution"
              type="text"
              value={institution}
              onChange={(e) => setInstitution(e.target.value)}
              className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container px-3 md:px-3.5 py-2 md:py-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:ring-light-primary"
            />
          </div>

          <div className="flex flex-col gap-1 md:gap-1.5">
            <label htmlFor="study-level" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              Level &amp; programme
            </label>
            <input
              id="study-level"
              type="text"
              value={studyLevel}
              onChange={(e) => setStudyLevel(e.target.value)}
              className="rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container px-3 md:px-3.5 py-2 md:py-2.5 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:ring-light-primary"
            />
          </div>
        </div>

        <footer className="flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2.5 sm:gap-3 pt-1 md:pt-2">
          {profileSaved && (
            <span role="status" className="font-label text-label-md text-light-primary dark:text-dark-primary text-center sm:text-left">
              Profile saved
            </span>
          )}
          <button
            type="button"
            onClick={handleSaveProfile}
            className="w-full sm:w-auto inline-flex items-center justify-center rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-2.5 md:py-2 font-label text-label-lg hover:bg-light-primary-container"
          >
            Save profile
          </button>
        </footer>
      </section>

      {/* 2. Subscription Section */}
      <section
        id="subscription"
        className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-6 flex flex-col gap-3.5 md:gap-5"
      >
        <header className="flex items-center justify-between gap-3 md:gap-4 pb-2.5 md:pb-3 border-b border-light-surface-container dark:border-dark-surface-container">
          <div className="flex flex-col gap-0.5 min-w-0">
            <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
              Subscription
            </h2>
            <p className="hidden md:block font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Manage your study plan, AI grading allowance, and billing.
            </p>
          </div>
          <span className="inline-flex items-center rounded-full bg-light-secondary-container text-light-on-secondary-container px-2.5 md:px-3 py-0.5 md:py-1 font-label text-label-md shrink-0">
            {user.planStatus}
          </span>
        </header>

        <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container p-3.5 md:p-5 flex flex-col md:flex-row md:items-center justify-between gap-3.5 md:gap-6">
          <div className="flex flex-col gap-1 max-w-lg">
            <span className="font-label text-label-lg md:font-headline md:text-headline-sm text-light-on-surface dark:text-dark-on-surface">
              {user.planName}
            </span>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-pretty">
              Unlimited course workspaces, theory paper AI grading, and handwritten derivation uploads. Renews{' '}
              {user.renewsOn}.
            </p>
          </div>
          <div className="grid grid-cols-2 md:flex md:items-center gap-2.5 md:gap-3 shrink-0 w-full md:w-auto">
            <button
              type="button"
              onClick={() => setModal('invoices')}
              className="rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-light-on-surface dark:text-dark-on-surface px-3 md:px-4 py-2 font-label text-label-md md:text-label-lg hover:bg-light-surface-container text-center whitespace-nowrap"
            >
              <span className="md:hidden">Invoices</span>
              <span className="hidden md:inline">View invoices</span>
            </button>
            <button
              type="button"
              onClick={() => setModal('plan')}
              className="rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-3 md:px-5 py-2 font-label text-label-md md:text-label-lg hover:bg-light-primary-container text-center whitespace-nowrap"
            >
              Manage plan
            </button>
          </div>
        </div>
      </section>

      {/* 3. Workspace Settings Section */}
      <section
        id="workspace-settings"
        className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-6 flex flex-col gap-3 md:gap-5"
      >
        <header className="flex flex-col gap-0.5 pb-2.5 md:pb-3 border-b border-light-surface-container dark:border-dark-surface-container">
          <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
            Workspace settings
          </h2>
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Defaults applied across your course conversations and Practice Exams.
          </p>
        </header>

        <div className="flex flex-col divide-y divide-light-surface-container dark:divide-dark-surface-container">
          <div className="py-3 md:py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-2 md:gap-6">
            <div className="flex flex-col gap-0.5">
              <span className="font-label text-label-md md:text-label-lg text-light-on-surface dark:text-dark-on-surface">
                Default Practice Exam format
              </span>
              <span className="hidden md:inline font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Pre-selects Objective, Theory, or Mixed when setting up an exam.
              </span>
            </div>
            <select
              aria-label="Default Practice Exam format"
              value={user.settings.defaultExamFormat}
              onChange={(e) => updateSetting('defaultExamFormat', e.target.value as ExamFormat)}
              className="w-full md:w-auto rounded-DEFAULT border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface-container px-3 md:px-3.5 py-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:ring-light-primary"
            >
              <option value="mixed">Mixed (Objective + Theory)</option>
              <option value="theory">Theory only</option>
              <option value="objective">Objective only</option>
            </select>
          </div>

          <div className="py-3.5 flex items-center justify-between gap-6">
            <div className="flex flex-col gap-0.5">
              <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                Math symbol helper bar
              </span>
              <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Show quick-insert mathematical symbols in theory responses and chat.
              </span>
            </div>
            <label className="inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={user.settings.mathSymbolHelperBar}
                onChange={(e) => updateSetting('mathSymbolHelperBar', e.target.checked)}
                className="w-5 h-5 rounded-sm text-light-primary border-light-outline focus:ring-light-primary"
              />
              <span className="sr-only">Enable math symbol helper bar</span>
            </label>
          </div>

          <div className="py-3.5 flex items-center justify-between gap-6">
            <div className="flex flex-col gap-0.5">
              <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                Voice dictation in assessments
              </span>
              <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Allow spoken explanations to be transcribed into theory answers.
              </span>
            </div>
            <label className="inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={user.settings.voiceDictation}
                onChange={(e) => updateSetting('voiceDictation', e.target.checked)}
                className="w-5 h-5 rounded-sm text-light-primary border-light-outline focus:ring-light-primary"
              />
              <span className="sr-only">Enable voice dictation</span>
            </label>
          </div>

          <div className="py-3.5 flex items-center justify-between gap-6">
            <div className="flex flex-col gap-0.5">
              <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                Study reminders
              </span>
              <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Send gentle weekly revision prompts for unfinished topics.
              </span>
            </div>
            <label className="inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={user.settings.studyReminders}
                onChange={(e) => updateSetting('studyReminders', e.target.checked)}
                className="w-5 h-5 rounded-sm text-light-primary border-light-outline focus:ring-light-primary"
              />
              <span className="sr-only">Enable study reminders</span>
            </label>
          </div>

          <div className="py-3 md:py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-6">
            <div className="flex flex-col gap-0.5">
              <span className="font-label text-label-md md:text-label-lg text-light-on-surface dark:text-dark-on-surface">
                Appearance theme
              </span>
              <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Switch between Warm Ivory day mode and Forest Ink dark mode.
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => updateSetting('theme', 'light')}
                className={`rounded-full px-3.5 py-1.5 font-label text-label-md ${
                  user.settings.theme === 'light'
                    ? 'bg-light-primary text-light-on-primary'
                    : 'border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant'
                }`}
              >
                Light
              </button>
              <button
                type="button"
                onClick={() => updateSetting('theme', 'dark')}
                className={`rounded-full px-3.5 py-1.5 font-label text-label-md ${
                  user.settings.theme === 'dark'
                    ? 'bg-dark-primary text-dark-on-primary'
                    : 'border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant'
                }`}
              >
                Dark
              </button>
            </div>
          </div>
        </div>

        <div className="rounded-DEFAULT bg-light-surface-container-low dark:bg-dark-surface-container p-3.5 md:p-4 flex items-start gap-2.5">
          <span className="material-symbols-outlined text-[18px] text-light-primary dark:text-dark-primary mt-0.5 shrink-0" aria-hidden="true">
            lock
          </span>
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Uploaded lecture notes, handwritten work images, and Practice Exam attempts stay isolated to your
            account and are deleted immediately if you remove a workspace or delete your account.
          </p>
        </div>
      </section>

      {/* 4. Account Actions */}
      <section className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-4 md:p-6 flex flex-col md:flex-row md:items-center justify-between gap-3.5 md:gap-6">
        <div className="flex flex-col gap-0.5">
          <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
            Account
          </h2>
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Sign out of this device or permanently delete your ApexStudy account.
          </p>
        </div>

        <div className="grid grid-cols-2 md:flex md:items-center gap-2.5 md:gap-3 shrink-0 w-full md:w-auto">
          <button
            type="button"
            onClick={onSignOut}
            className="rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface px-3 md:px-4 py-2 font-label text-label-md md:text-label-lg hover:bg-light-surface-container-low text-center whitespace-nowrap"
          >
            Sign out
          </button>
          <button
            type="button"
            onClick={() => setModal('delete')}
            className="rounded-full bg-light-error-container text-light-on-error-container px-3 md:px-4 py-2 font-label text-label-md md:text-label-lg hover:opacity-90 text-center whitespace-nowrap"
          >
            Delete account
          </button>
        </div>
      </section>

      {/* Modals */}
      {modal === 'invoices' && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="max-w-md w-full rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-6 flex flex-col gap-4 shadow-lg">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                Billing history
              </h2>
              <button type="button" onClick={() => setModal('none')} className="p-1 text-light-on-surface-variant">
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
            <div className="divide-y divide-light-surface-container dark:divide-dark-surface-container font-body text-body-sm">
              <div className="py-3 flex items-center justify-between">
                <div>
                  <div className="font-medium text-light-on-surface dark:text-dark-on-surface">
                    ApexStudy Pro — Semester
                  </div>
                  <div className="text-light-on-surface-variant">Invoice #INV-2026-0918</div>
                </div>
                <span className="font-mono text-mono-sm text-light-primary">Paid · $24.00</span>
              </div>
              <div className="py-3 flex items-center justify-between">
                <div>
                  <div className="font-medium text-light-on-surface dark:text-dark-on-surface">
                    ApexStudy Pro — Semester
                  </div>
                  <div className="text-light-on-surface-variant">Invoice #INV-2026-0118</div>
                </div>
                <span className="font-mono text-mono-sm text-light-primary">Paid · $24.00</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setModal('none')}
              className="self-end rounded-full bg-light-primary text-light-on-primary px-5 py-2 font-label text-label-md"
            >
              Done
            </button>
          </div>
        </div>
      )}

      {modal === 'plan' && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="max-w-md w-full rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-6 flex flex-col gap-4 shadow-lg">
            <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
              Manage study plan
            </h2>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Switch between Semester Pro (unlimited workspaces and handwritten theory grading) and Standard Free.
            </p>
            <div className="flex flex-col gap-2.5">
              {(
                [
                  { name: 'ApexStudy Pro — Semester Plan', status: 'Pro · Active' },
                  { name: 'ApexStudy Standard — Free Tier', status: 'Free · Active' },
                ] as const
              ).map((tier) => (
                <button
                  key={tier.name}
                  type="button"
                  onClick={() => {
                    onUpdateUser({ ...user, planName: tier.name, planStatus: tier.status });
                    setModal('none');
                  }}
                  className={`rounded-DEFAULT border p-4 text-left flex items-center justify-between ${
                    user.planName === tier.name
                      ? 'border-2 border-light-primary bg-light-surface-container-low dark:bg-dark-surface-container'
                      : 'border-light-outline-variant dark:border-dark-outline-variant'
                  }`}
                >
                  <span className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                    {tier.name}
                  </span>
                  <span className="font-label text-label-md text-light-primary dark:text-dark-primary">
                    {user.planName === tier.name ? 'Current' : 'Select'}
                  </span>
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setModal('none')}
              className="self-end rounded-full border border-light-outline-variant px-4 py-1.5 font-label text-label-md text-light-on-surface dark:text-dark-on-surface"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {modal === 'delete' && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="max-w-md w-full rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-6 flex flex-col gap-4 shadow-lg">
            <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
              Delete account permanently?
            </h2>
            <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              This removes your profile, all personal workspaces, uploaded materials, and Practice Exam history from
              this device.
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setModal('none')}
                className="rounded-full border border-light-outline-variant px-4 py-2 font-label text-label-lg text-light-on-surface dark:text-dark-on-surface"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={onDeleteAccount}
                className="rounded-full bg-light-error text-light-on-error px-5 py-2 font-label text-label-lg"
              >
                Confirm delete
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
