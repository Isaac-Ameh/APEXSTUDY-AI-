export type AuthEntryStage = 'welcome' | 'sign-up' | 'sign-in' | 'sso-callback';

const CLERK_CALLBACK_QUERY_KEYS = [
  '__clerk_status',
  '__clerk_handshake',
  '__clerk_ticket',
  '__clerk_db_jwt',
  '__clerk_created_session',
  '__clerk_synced',
];

/**
 * Returns true specifically when the URL is an active SSO / OAuth callback route
 * (e.g. /sign-in/sso-callback, /sign-up/sso-callback, /sso-callback, #/sso-callback).
 */
export function isSsoCallbackUrl(loc: Location = window.location): boolean {
  const path = loc.pathname.toLowerCase();
  const hash = loc.hash.toLowerCase();
  return path.includes('/sso-callback') || hash.includes('sso-callback');
}

/**
 * Returns true when the current URL is returning from an OAuth / SSO provider
 * (such as Google via Clerk) or is mid-way through a multi-step Clerk auth flow.
 */
export function isClerkCallbackUrl(loc: Location = window.location): boolean {
  if (isSsoCallbackUrl(loc)) return true;

  const path = loc.pathname.toLowerCase();
  const hash = loc.hash.toLowerCase();
  const params = new URLSearchParams(loc.search);

  if (
    path.startsWith('/sign-in/') ||
    path.startsWith('/sign-up/') ||
    hash.includes('/verify') ||
    hash.includes('/continue') ||
    hash.includes('/factor-')
  ) {
    return true;
  }

  return CLERK_CALLBACK_QUERY_KEYS.some((key) => params.has(key));
}

/**
 * Resolves which authentication screen should be mounted for the current URL.
 * Ensures Clerk's <SignIn />, <SignUp />, or <AuthenticateWithRedirectCallback />
 * stays mounted across OAuth redirects instead of resetting to the welcome hero.
 */
export function resolveAuthStageFromLocation(loc: Location = window.location): AuthEntryStage {
  const path = loc.pathname.toLowerCase();
  const hash = loc.hash.toLowerCase();

  if (path === '/sso-callback' || path.startsWith('/sso-callback/')) {
    return 'sso-callback';
  }
  if (path === '/sign-up' || path.startsWith('/sign-up/')) {
    return 'sign-up';
  }
  if (path === '/sign-in' || path.startsWith('/sign-in/')) {
    return 'sign-in';
  }

  // Legacy hash-routing fallback safety net (e.g. #/sso-callback or #/sign-in/sso-callback)
  if (hash.includes('sso-callback')) {
    return 'sso-callback';
  }
  if (hash.includes('/sign-up')) {
    return 'sign-up';
  }
  if (hash.includes('/sign-in')) {
    return 'sign-in';
  }

  return 'welcome';
}

export function isAuthRoutePath(loc: Location = window.location): boolean {
  const path = loc.pathname.toLowerCase();
  const hash = loc.hash.toLowerCase();
  return (
    path === '/sign-in' ||
    path.startsWith('/sign-in/') ||
    path === '/sign-up' ||
    path.startsWith('/sign-up/') ||
    path === '/sso-callback' ||
    path.startsWith('/sso-callback/') ||
    hash.includes('sso-callback')
  );
}

/**
 * SPA-safe navigation helper used by both ClerkProvider (routerPush / routerReplace)
 * and WelcomeAuthView so Clerk redirects and link clicks stay synchronized without
 * losing auth state or triggering broken reloads.
 */
export function navigateAuthUrl(to: string, replace = false): void {
  try {
    const parsed = new URL(to, window.location.origin);
    if (parsed.origin !== window.location.origin) {
      if (replace) {
        window.location.replace(parsed.href);
      } else {
        window.location.assign(parsed.href);
      }
      return;
    }

    const nextRelative = `${parsed.pathname}${parsed.search}${parsed.hash}` || '/';
    const currentRelative = `${window.location.pathname}${window.location.search}${window.location.hash}`;

    if (nextRelative !== currentRelative) {
      if (replace) {
        window.history.replaceState({}, '', nextRelative);
      } else {
        window.history.pushState({}, '', nextRelative);
      }
    }
    window.dispatchEvent(new PopStateEvent('popstate'));
  } catch {
    if (replace) {
      window.location.replace(to);
    } else {
      window.location.assign(to);
    }
  }
}
