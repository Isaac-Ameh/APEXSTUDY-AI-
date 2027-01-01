import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ClerkProvider } from '@clerk/react';
import 'katex/dist/katex.min.css';
import App from './App.tsx';
import { LoadingScreen } from './components/LoadingScreen';
import { PWAStatusBanners } from './components/PWAStatusBanners';
import { navigateAuthUrl } from './lib/authRouting';
import './index.css';

function sanitizePublishableKey(raw: string | undefined | null): string | null {
  if (!raw) return null;
  let value = raw.trim().replace(/^["']+|["']+$/g, '').trim();
  const eqIndex = value.indexOf('=');
  if (eqIndex > 0) {
    const prefixName = value.slice(0, eqIndex).trim();
    if (/^(VITE_)?CLERK_[A-Z_]+$/.test(prefixName)) {
      value = value.slice(eqIndex + 1).trim().replace(/^["']+|["']+$/g, '').trim();
    }
  }
  if (!value || value.startsWith('MY_')) return null;
  if (!value.startsWith('pk_test_') && !value.startsWith('pk_live_')) return null;
  if (value.length < 20) return null;
  return value;
}

function ClerkSetupNotice() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-6 bg-light-surface dark:bg-dark-surface text-center">
      <div className="w-full max-w-md rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-6 flex flex-col items-center gap-4">
        <span className="inline-flex items-center justify-center w-11 h-11 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary">
          <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
            vpn_key
          </span>
        </span>
        <div className="flex flex-col gap-1.5">
          <h1 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
            Clerk Authentication Setup Required
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Add your valid{' '}
            <code className="font-mono text-xs bg-light-surface-container dark:bg-dark-surface-container px-1.5 py-0.5 rounded">
              VITE_CLERK_PUBLISHABLE_KEY
            </code>{' '}
            and{' '}
            <code className="font-mono text-xs bg-light-surface-container dark:bg-dark-surface-container px-1.5 py-0.5 rounded">
              CLERK_SECRET_KEY
            </code>{' '}
            in AI Studio Secrets (Settings &gt; Secrets), then refresh.
          </p>
        </div>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-5 py-2 font-label text-label-lg hover:bg-light-primary-container transition-colors"
        >
          Refresh app
        </button>
      </div>
    </div>
  );
}

function BootstrapRoot() {
  const initialKey = sanitizePublishableKey(import.meta.env.VITE_CLERK_PUBLISHABLE_KEY);
  const [publishableKey, setPublishableKey] = useState<string | null>(initialKey);
  const [resolving, setResolving] = useState<boolean>(!initialKey);

  useEffect(() => {
    if (publishableKey) return;
    let active = true;

    fetch('/api/auth/config')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { publishableKey?: string | null } | null) => {
        if (!active) return;
        const resolved = sanitizePublishableKey(data?.publishableKey);
        if (resolved) {
          setPublishableKey(resolved);
        }
      })
      .catch(() => {
        // Ignore network errors; setup screen will guide configuration
      })
      .finally(() => {
        if (active) setResolving(false);
      });

    return () => {
      active = false;
    };
  }, [publishableKey]);

  if (resolving) {
    return <LoadingScreen />;
  }

  if (!publishableKey) {
    return <ClerkSetupNotice />;
  }

  return (
    <ClerkProvider
      publishableKey={publishableKey}
      signInUrl="/sign-in"
      signUpUrl="/sign-up"
      signInFallbackRedirectUrl="/"
      signUpFallbackRedirectUrl="/"
      afterSignOutUrl="/"
      routerPush={(to) => navigateAuthUrl(to, false)}
      routerReplace={(to) => navigateAuthUrl(to, true)}
    >
      <App />
      <PWAStatusBanners />
    </ClerkProvider>
  );
}

const rootElement = document.getElementById('root')!;
const root = createRoot(rootElement);

root.render(<BootstrapRoot />);
