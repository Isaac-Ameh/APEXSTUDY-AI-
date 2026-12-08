import { UserAccount, Workspace } from '../types';
import { createSeedWorkspaces } from '../data/preparedCourses';

const USERS_KEY = 'apexstudy_users_v1';
const SESSION_KEY = 'apexstudy_session_user_id_v1';
const WORKSPACES_PREFIX = 'apexstudy_workspaces_v1_';

export const DEFAULT_USER_ID = 'user-adaora';

export function computeInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'AS';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function getSeedUser(): UserAccount {
  return {
    id: DEFAULT_USER_ID,
    fullName: 'Adaora Okafor',
    email: 'adaora.okafor@unilag.edu.ng',
    institution: 'University of Lagos',
    studyLevel: '200 Level · Systems Engineering',
    initials: 'AO',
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
    createdAt: new Date(Date.now() - 14 * 86400 * 1000).toISOString(),
  };
}

export function loadAllUsers(): Record<string, UserAccount & { password?: string }> {
  try {
    const raw = localStorage.getItem(USERS_KEY);
    if (!raw) {
      const seed = getSeedUser();
      const initial = { [seed.id]: { ...seed, password: 'password123' } };
      localStorage.setItem(USERS_KEY, JSON.stringify(initial));
      return initial;
    }
    return JSON.parse(raw);
  } catch {
    const seed = getSeedUser();
    return { [seed.id]: { ...seed, password: 'password123' } };
  }
}

export function saveAllUsers(users: Record<string, UserAccount & { password?: string }>): void {
  try {
    localStorage.setItem(USERS_KEY, JSON.stringify(users));
  } catch {
    // Ignore quota errors in local storage
  }
}

export function getActiveUser(): UserAccount | null {
  try {
    const users = loadAllUsers();
    const sessionId = localStorage.getItem(SESSION_KEY);
    if (sessionId === 'SIGNED_OUT') return null;
    if (!sessionId) {
      localStorage.setItem(SESSION_KEY, DEFAULT_USER_ID);
      return users[DEFAULT_USER_ID] || getSeedUser();
    }
    return users[sessionId] || null;
  } catch {
    return getSeedUser();
  }
}

export function setActiveSessionUserId(userId: string | null): void {
  try {
    if (userId === null) {
      localStorage.setItem(SESSION_KEY, 'SIGNED_OUT');
    } else {
      localStorage.setItem(SESSION_KEY, userId);
    }
  } catch {
    // Ignore storage error
  }
}

export function updateStoredUser(updated: UserAccount): void {
  const users = loadAllUsers();
  const prev = users[updated.id] || {};
  users[updated.id] = { ...prev, ...updated, initials: computeInitials(updated.fullName) };
  saveAllUsers(users);
}

export function deleteStoredUser(userId: string): void {
  const users = loadAllUsers();
  delete users[userId];
  saveAllUsers(users);
  try {
    localStorage.removeItem(WORKSPACES_PREFIX + userId);
  } catch {
    // Ignore
  }
  setActiveSessionUserId(null);
}

export function loadUserWorkspaces(userId: string): Workspace[] {
  try {
    const raw = localStorage.getItem(WORKSPACES_PREFIX + userId);
    if (!raw) {
      if (userId === DEFAULT_USER_ID) {
        const seeded = createSeedWorkspaces(userId);
        localStorage.setItem(WORKSPACES_PREFIX + userId, JSON.stringify(seeded));
        return seeded;
      }
      return [];
    }
    const parsed = JSON.parse(raw) as Workspace[];
    return parsed.filter((w) => w.ownerId === userId);
  } catch {
    return userId === DEFAULT_USER_ID ? createSeedWorkspaces(userId) : [];
  }
}

export function saveUserWorkspaces(userId: string, workspaces: Workspace[]): void {
  try {
    const ownedOnly = workspaces.filter((w) => w.ownerId === userId);
    localStorage.setItem(WORKSPACES_PREFIX + userId, JSON.stringify(ownedOnly));
  } catch {
    // Ignore storage quota issues
  }
}
