import { useCallback, useEffect, useState } from 'react';

export type ThemeMode = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'apex_theme';
const THEME_CHANGE_EVENT = 'apex-theme-change';

export function getStoredThemePreference(): ThemeMode | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === 'dark' || raw === 'light') return raw;
  } catch {
    // Ignore storage access failures in private browsing
  }
  return null;
}

export function getSystemTheme(): ThemeMode {
  if (typeof window === 'undefined' || !window.matchMedia) return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function resolveActiveTheme(): ThemeMode {
  return getStoredThemePreference() ?? getSystemTheme();
}

export function applyThemeToDom(theme: ThemeMode): void {
  if (typeof document === 'undefined') return;
  const isDark = theme === 'dark';
  const root = document.documentElement;
  root.classList.toggle('dark', isDark);
  root.style.colorScheme = isDark ? 'dark' : 'light';

  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.setAttribute('content', isDark ? '#000000' : '#FFFFFF');
  }
}

export function setUserThemePreference(theme: ThemeMode): void {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage access failures
    }
  }
  applyThemeToDom(theme);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<ThemeMode>(THEME_CHANGE_EVENT, { detail: theme }));
  }
}

export function clearUserThemePreference(): ThemeMode {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(THEME_STORAGE_KEY);
    } catch {
      // Ignore storage access failures
    }
  }
  const system = getSystemTheme();
  applyThemeToDom(system);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<ThemeMode>(THEME_CHANGE_EVENT, { detail: system }));
  }
  return system;
}

export function useThemeSync() {
  const [theme, setThemeState] = useState<ThemeMode>(() => resolveActiveTheme());

  useEffect(() => {
    const resolved = resolveActiveTheme();
    applyThemeToDom(resolved);
    setThemeState(resolved);

    const handleCustomEvent = (e: Event) => {
      const next = (e as CustomEvent<ThemeMode>).detail;
      if (next === 'dark' || next === 'light') {
        applyThemeToDom(next);
        setThemeState(next);
      }
    };

    const handleStorage = (e: StorageEvent) => {
      if (e.key !== THEME_STORAGE_KEY) return;
      const next = resolveActiveTheme();
      applyThemeToDom(next);
      setThemeState(next);
    };

    const mediaQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
    const handleMediaChange = (e: MediaQueryListEvent) => {
      // Only auto-follow OS theme changes if the user has not explicitly picked a mode
      if (getStoredThemePreference() !== null) return;
      const next: ThemeMode = e.matches ? 'dark' : 'light';
      applyThemeToDom(next);
      setThemeState(next);
    };

    window.addEventListener(THEME_CHANGE_EVENT, handleCustomEvent);
    window.addEventListener('storage', handleStorage);
    mediaQuery?.addEventListener('change', handleMediaChange);

    return () => {
      window.removeEventListener(THEME_CHANGE_EVENT, handleCustomEvent);
      window.removeEventListener('storage', handleStorage);
      mediaQuery?.removeEventListener('change', handleMediaChange);
    };
  }, []);

  const setTheme = useCallback((next: ThemeMode) => {
    setUserThemePreference(next);
    setThemeState(next);
  }, []);

  const toggleTheme = useCallback(() => {
    const next: ThemeMode = resolveActiveTheme() === 'dark' ? 'light' : 'dark';
    setUserThemePreference(next);
    setThemeState(next);
  }, []);

  return {
    theme,
    isDark: theme === 'dark',
    setTheme,
    toggleTheme,
  };
}
