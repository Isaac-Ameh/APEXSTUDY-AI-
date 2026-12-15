import { UserAccount, Workspace } from '../types';

const USERS_KEY = 'apexstudy_users_v2';
const SESSION_KEY = 'apexstudy_session_user_id_v2';
const WORKSPACES_PREFIX = 'apexstudy_workspaces_v2_';

export function computeInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'AS';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function loadAllUsers(): Record<string, UserAccount & { password?: string }> {
  try {
    const raw = localStorage.getItem(USERS_KEY);
    if (!raw) {
      return {};
    }
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

export function saveAllUsers(users: Record<string, UserAccount & { password?: string }>): void {
  try {
    localStorage.setItem(USERS_KEY, JSON.stringify(users));
  } catch {
    // Ignore quota errors
  }
}

export function getActiveUser(): UserAccount | null {
  try {
    const users = loadAllUsers();
    const sessionId = localStorage.getItem(SESSION_KEY);
    if (!sessionId || sessionId === 'SIGNED_OUT') return null;
    return users[sessionId] || null;
  } catch {
    return null;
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
      return [];
    }
    const parsed = JSON.parse(raw) as Workspace[];
    return parsed.filter((w) => w.ownerId === userId);
  } catch {
    return [];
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
