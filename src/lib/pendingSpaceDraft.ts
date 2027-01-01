import { AssessmentPreference } from '../types';

export interface PendingLandingSpaceDraft {
  title: string;
  courseCode: string;
  examStyle: AssessmentPreference;
  customInstructions: string;
  institutionContext: string;
  contentMode: 'upload' | 'paste';
  pastedContent: string;
  fileNames: string[];
  createdAt: number;
}

const DRAFT_STORAGE_KEY = 'apex_pending_landing_space_v1';
const DRAFT_TTL_MS = 24 * 60 * 60 * 1000;
const IDB_NAME = 'apex_landing_draft_db';
const IDB_STORE = 'files';

interface StoredFileRecord {
  id: string;
  name: string;
  type: string;
  lastModified: number;
  blob: Blob;
}

function openDraftDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(IDB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'id' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function saveDraftFilesToIdb(files: File[]): Promise<void> {
  const db = await openDraftDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.clear();
      files.slice(0, 6).forEach((file, idx) => {
        const record: StoredFileRecord = {
          id: `file-${idx}`,
          name: file.name,
          type: file.type || 'application/octet-stream',
          lastModified: file.lastModified || Date.now(),
          blob: file,
        };
        store.put(record);
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } finally {
    db.close();
  }
}

async function loadDraftFilesFromIdb(): Promise<File[]> {
  const db = await openDraftDb();
  if (!db) return [];
  try {
    return await new Promise<File[]>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = (req.result || []) as StoredFileRecord[];
        const restored = rows.map(
          (row) =>
            new File([row.blob], row.name, {
              type: row.type,
              lastModified: row.lastModified,
            })
        );
        resolve(restored);
      };
      req.onerror = () => resolve([]);
    });
  } finally {
    db.close();
  }
}

async function clearDraftFilesInIdb(): Promise<void> {
  const db = await openDraftDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } finally {
    db.close();
  }
}

export async function savePendingLandingDraft(
  draft: Omit<PendingLandingSpaceDraft, 'fileNames' | 'createdAt'>,
  files: File[] = []
): Promise<PendingLandingSpaceDraft> {
  const payload: PendingLandingSpaceDraft = {
    ...draft,
    title: draft.title.trim(),
    courseCode: draft.courseCode.trim(),
    customInstructions: draft.customInstructions.trim(),
    institutionContext: draft.institutionContext.trim(),
    pastedContent: draft.pastedContent.trim(),
    fileNames: files.slice(0, 6).map((f) => f.name),
    createdAt: Date.now(),
  };

  try {
    window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }

  await saveDraftFilesToIdb(files);
  return payload;
}

export function loadPendingLandingDraftMetadata(): PendingLandingSpaceDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingLandingSpaceDraft;
    if (!parsed || typeof parsed.title !== 'string' || !parsed.title.trim()) {
      return null;
    }
    if (!parsed.createdAt || Date.now() - parsed.createdAt > DRAFT_TTL_MS) {
      void clearPendingLandingDraft();
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function loadPendingLandingDraftWithFiles(): Promise<{
  draft: PendingLandingSpaceDraft;
  files: File[];
} | null> {
  const draft = loadPendingLandingDraftMetadata();
  if (!draft) return null;
  const files = await loadDraftFilesFromIdb();
  return { draft, files };
}

export async function clearPendingLandingDraft(): Promise<void> {
  try {
    window.localStorage.removeItem(DRAFT_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
  await clearDraftFilesInIdb();
}
