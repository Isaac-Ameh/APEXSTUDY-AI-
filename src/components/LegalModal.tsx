import React, { useEffect, useState } from 'react';

export type LegalDocTab = 'terms' | 'privacy';

interface LegalModalProps {
  open: boolean;
  initialTab?: LegalDocTab;
  onClose: () => void;
}

export const LegalModal: React.FC<LegalModalProps> = ({
  open,
  initialTab = 'terms',
  onClose,
}) => {
  const [tab, setTab] = useState<LegalDocTab>(initialTab);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label={tab === 'terms' ? 'Terms of Service' : 'Privacy Policy'}
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl bg-[#FAF9F5] border border-[#E6E3DB] shadow-2xl overflow-hidden text-[#1A2E25]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[#E6E3DB] bg-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="material-symbols-outlined text-[20px] text-[#2E5C45]">
              {tab === 'terms' ? 'gavel' : 'shield_lock'}
            </span>
            <div className="min-w-0">
              <h2 className="text-[16px] font-semibold tracking-tight text-[#1A2E25] truncate">
                ApexStudy AI Legal &amp; Policies
              </h2>
              <p className="text-[11px] text-[#5C6B63]">
                Plain-English terms designed for Nigerian university students
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close legal policy modal"
            className="p-1.5 rounded-lg text-[#5C6B63] hover:text-[#1A2E25] hover:bg-[#F2F0E9] transition-colors shrink-0"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        {/* Tab switcher */}
        <div className="flex items-center gap-2 px-5 py-2.5 border-b border-[#E6E3DB] bg-[#FAF9F5]">
          <button
            type="button"
            onClick={() => setTab('terms')}
            className={`px-3.5 py-1.5 rounded-lg text-[13px] font-medium transition-colors ${
              tab === 'terms'
                ? 'bg-[#1A2E25] text-white'
                : 'text-[#4B5A52] hover:bg-[#ECEAE2]'
            }`}
          >
            Terms of Service
          </button>
          <button
            type="button"
            onClick={() => setTab('privacy')}
            className={`px-3.5 py-1.5 rounded-lg text-[13px] font-medium transition-colors ${
              tab === 'privacy'
                ? 'bg-[#1A2E25] text-white'
                : 'text-[#4B5A52] hover:bg-[#ECEAE2]'
            }`}
          >
            Privacy Policy
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5 text-[13.5px] leading-relaxed text-[#33443C]">
          {tab === 'terms' ? (
            <>
              <div className="rounded-xl bg-[#EEF4F0] border border-[#D4E3DA] px-4 py-3 text-[13px] text-[#1A2E25]">
                <strong>The short version:</strong> You pay only when you choose to upgrade—no
                surprise automatic card or OPay debits. Completed payments are non-refundable once
                your upgraded access unlocks, and your Study Spaces stay safe even if you return to
                the Free plan.
              </div>

              <section className="space-y-1.5">
                <h3 className="text-[14px] font-semibold text-[#1A2E25]">
                  1. Using ApexStudy AI
                </h3>
                <p>
                  By creating an account or using ApexStudy AI (apexstudyai.com.ng), you agree to
                  these Terms of Service. Your account is personal to you—please keep your login
                  details private and do not share or resell access to your account.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-[14px] font-semibold text-[#1A2E25]">
                  2. Pay-As-You-Go Plans &amp; Zero Surprise Auto-Debits
                </h3>
                <p>
                  ApexStudy AI offers a Free tier alongside optional paid Pro and Plus plans
                  (Monthly or Semester). Paid plans are strictly <strong>pay-as-you-go</strong>: we
                  do <strong>not</strong> store your card details to trigger surprise automatic
                  renewals. Instead, we send a friendly email reminder 3 days before your plan ends
                  so you can renew only if you want to. If you choose not to renew, your account
                  automatically returns to the Free plan and all your saved Study Spaces and notes
                  remain intact.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-[14px] font-semibold text-[#1A2E25]">
                  3. Non-Refundable Completed Payments
                </h3>
                <p>
                  Because AI study credits, higher model capacity, and plan quotas are provisioned
                  immediately upon successful checkout, <strong>all completed payments are
                  non-refundable</strong> once your plan access is unlocked.
                </p>
                <p>
                  <strong>Fair exception:</strong> If you experience a verified duplicate charge or
                  your bank/OPay account was debited without your plan activating, email{' '}
                  <a
                    href="mailto:hello@apexstudyai.com.ng"
                    className="font-medium text-[#2E5C45] underline underline-offset-2"
                  >
                    hello@apexstudyai.com.ng
                  </a>{' '}
                  within 7 days with your Paystack payment reference so we can fix or refund the
                  duplicate transaction promptly.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-[14px] font-semibold text-[#1A2E25]">
                  4. Campus Ambassador &amp; Referral Discounts
                </h3>
                <p>
                  Students who sign up through an active Campus Ambassador or Tutorial Partner link
                  receive <strong>10% off their first paid upgrade</strong>. The discount applies
                  once per new student account on its first paid transaction only. Subsequent
                  renewals are billed at standard plan prices. Self-referrals, duplicate accounts,
                  or referral abuse may result in discount or commission cancellation.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-[14px] font-semibold text-[#1A2E25]">
                  5. Academic Integrity &amp; AI Accuracy
                </h3>
                <p>
                  ApexStudy AI is built to help you understand your lecture notes, practise past
                  questions, and prepare for exams. AI responses can occasionally make mistakes—always
                  verify critical formulas, dates, medical/legal facts, and lecturer-specific
                  definitions against your official course handouts. Do not use the platform to
                  cheat during supervised examinations.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-[14px] font-semibold text-[#1A2E25]">
                  6. Service Updates &amp; Support
                </h3>
                <p>
                  We may update plan features, pricing for future cycles, or these terms as
                  ApexStudy AI improves. Changes will never retroactively alter an already-paid
                  billing period. Questions? Reach us anytime at{' '}
                  <a
                    href="mailto:hello@apexstudyai.com.ng"
                    className="font-medium text-[#2E5C45] underline underline-offset-2"
                  >
                    hello@apexstudyai.com.ng
                  </a>
                  .
                </p>
              </section>
            </>
          ) : (
            <>
              <div className="rounded-xl bg-[#EEF4F0] border border-[#D4E3DA] px-4 py-3 text-[13px] text-[#1A2E25]">
                <strong>Our privacy promise:</strong> Your lecture notes, study chats, and personal
                details belong to you. We never sell student data or spam your inbox.
              </div>

              <section className="space-y-1.5">
                <h3 className="text-[14px] font-semibold text-[#1A2E25]">
                  1. Information We Collect
                </h3>
                <ul className="list-disc pl-5 space-y-1">
                  <li>
                    <strong>Account details:</strong> Your name and email address (handled securely
                    via Clerk authentication).
                  </li>
                  <li>
                    <strong>Academic profile:</strong> University, faculty, department, study
                    level, and optional WhatsApp number you choose to provide during onboarding or
                    in Settings.
                  </li>
                  <li>
                    <strong>Study content:</strong> Uploaded PDFs, lecture handouts, generated
                    notes, flashcards, quiz attempts, and AI study conversations stored in your
                    private Study Spaces.
                  </li>
                  <li>
                    <strong>Reminder &amp; billing records:</strong> Your optional daily study
                    reminder time/timezone and Paystack transaction references for paid plans.
                  </li>
                </ul>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-[14px] font-semibold text-[#1A2E25]">
                  2. How We Use Your Data
                </h3>
                <p>
                  We use your information strictly to run ApexStudy AI: syncing your Study Spaces
                  across devices, personalizing study explanations to your faculty and level,
                  enforcing plan quotas, and sending essential emails (welcome email, daily study
                  reminders if you opt in, and 3-day plan expiry reminders before a paid cycle
                  ends).
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-[14px] font-semibold text-[#1A2E25]">
                  3. Trusted Infrastructure Partners
                </h3>
                <p>
                  We rely on industry-standard providers to keep the platform fast and secure:
                </p>
                <ul className="list-disc pl-5 space-y-1">
                  <li>
                    <strong>Clerk:</strong> Secure sign-in and session protection.
                  </li>
                  <li>
                    <strong>Supabase:</strong> Cloud database storage for your profile and Study
                    Spaces.
                  </li>
                  <li>
                    <strong>Paystack:</strong> PCI-DSS compliant Nigerian payment processing.
                    ApexStudy AI never sees or stores your card number, CVV, bank login, or OPay
                    PIN.
                  </li>
                  <li>
                    <strong>Resend &amp; AI Inference Providers:</strong> Delivering emails and
                    generating your requested study summaries, quizzes, and exam simulations.
                  </li>
                </ul>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-[14px] font-semibold text-[#1A2E25]">
                  4. Privacy of Uploaded Notes &amp; Control Over Your Data
                </h3>
                <p>
                  Your uploaded lecture materials and study chats are scoped to your account—other
                  students cannot browse or view them. You can edit your profile, turn off daily
                  study reminders at any time in Settings, or delete individual Study Spaces
                  whenever you wish.
                </p>
                <p>
                  To request full deletion of your account and associated cloud records, email{' '}
                  <a
                    href="mailto:hello@apexstudyai.com.ng"
                    className="font-medium text-[#2E5C45] underline underline-offset-2"
                  >
                    hello@apexstudyai.com.ng
                  </a>{' '}
                  from your registered email address and we will process it within 7 business days.
                </p>
              </section>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-t border-[#E6E3DB] bg-white">
          <span className="text-[11.5px] text-[#6B7A72]">
            Effective 2026 · ApexStudy AI (Nigeria)
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-[#1A2E25] text-white text-[13px] font-medium hover:bg-[#243E32] transition-colors"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
};
