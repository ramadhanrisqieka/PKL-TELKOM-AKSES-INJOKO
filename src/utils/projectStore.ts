/**
 * Data proyek (Proyek, Kontrak, Surat Pesanan, District, Lokasi, Pelaksana)
 * yang DIPAKAI BERSAMA oleh semua bagian: Cover sampai Lampiran KML.
 *
 * KENAPA: dulu tiap form menyimpan isian ini di state-nya sendiri, jadi hilang
 * setiap pindah menu dan harus diketik ulang. Sekarang cukup diisi sekali
 * (mis. di Cover); bagian lain otomatis terisi, dan kalau diubah di salah satu
 * bagian, semua bagian ikut berubah.
 *
 * Data LACT dan BAUT dipisah (sama seperti Paket PDF), dibedakan dari alamat
 * halaman (/lact atau /baut). Disimpan otomatis di IndexedDB browser (idb-keyval)
 * agar tidak hilang saat halaman di-refresh atau ditutup.
 *
 * Cara pakai di form (pengganti useState):
 *   const [project, setProject] = useSharedProject(emptyProject);
 * Bentuknya sama persis dengan useState, termasuk setProject((prev) => ...).
 */
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { useLocation } from 'react-router-dom';
import { del, get, set } from 'idb-keyval';
import type { ProjectData } from '../types/evidence';

type BuilderKey = 'lact' | 'baut';

interface StoredProjectDraft {
  version: number;
  updatedAt: number;
  data: ProjectData;
}

const DRAFT_VERSION = 1;
const SAVE_DEBOUNCE_MS = 500;

const EMPTY: ProjectData = {
  proyek: '',
  kontrak: '',
  suratPesanan: '',
  district: '',
  lokasi: '',
  pelaksana: '',
};

type Updater = ProjectData | ((prev: ProjectData) => ProjectData);

const store = new Map<BuilderKey, ProjectData>();
const listeners = new Set<() => void>();
const hydrating = new Map<BuilderKey, Promise<void>>();
const hydrated = new Set<BuilderKey>();
const dirtyBeforeHydrate = new Set<BuilderKey>();
const saveTimers = new Map<BuilderKey, ReturnType<typeof setTimeout>>();

const dbKey = (key: BuilderKey) => `draft:${key}:project`;

const notify = () => {
  listeners.forEach((l) => l());
};

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

const keyFromPath = (pathname: string): BuilderKey => (pathname.startsWith('/baut') ? 'baut' : 'lact');

function isValidProjectData(value: unknown): value is ProjectData {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.proyek === 'string' &&
    typeof v.kontrak === 'string' &&
    typeof v.suratPesanan === 'string' &&
    typeof v.district === 'string' &&
    typeof v.lokasi === 'string' &&
    typeof v.pelaksana === 'string'
  );
}

function hydrateKey(key: BuilderKey): Promise<void> {
  if (hydrated.has(key)) return Promise.resolve();
  const existing = hydrating.get(key);
  if (existing) return existing;

  const task = (async () => {
    try {
      const raw = await get<StoredProjectDraft | ProjectData>(dbKey(key));
      if (dirtyBeforeHydrate.has(key)) return;

      let loaded: ProjectData | null = null;
      if (raw && typeof raw === 'object' && 'data' in raw && raw.version === DRAFT_VERSION) {
        if (isValidProjectData(raw.data)) loaded = raw.data;
      } else if (isValidProjectData(raw)) {
        loaded = raw;
      }

      if (loaded) {
        store.set(key, loaded);
        notify();
      }
    } catch (err) {
      console.warn(`[projectStore] Gagal memuat draft ${key} dari IndexedDB:`, err);
    } finally {
      hydrated.add(key);
      hydrating.delete(key);
    }
  })();

  hydrating.set(key, task);
  return task;
}

function writeDraft(key: BuilderKey, data: ProjectData) {
  const payload: StoredProjectDraft = {
    version: DRAFT_VERSION,
    updatedAt: Date.now(),
    data,
  };
  set(dbKey(key), payload).catch((err) => {
    console.warn(`[projectStore] Gagal menyimpan draft ${key} ke IndexedDB:`, err);
  });
}

function scheduleSave(key: BuilderKey, data: ProjectData) {
  const prevTimer = saveTimers.get(key);
  if (prevTimer) clearTimeout(prevTimer);

  const timer = setTimeout(() => {
    saveTimers.delete(key);
    writeDraft(key, data);
  }, SAVE_DEBOUNCE_MS);

  saveTimers.set(key, timer);
}

function flushPendingSaves() {
  for (const [key, timer] of saveTimers.entries()) {
    clearTimeout(timer);
    saveTimers.delete(key);
    const data = store.get(key);
    if (data) writeDraft(key, data);
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushPendingSaves);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushPendingSaves();
  });
}

function cancelSave(key: BuilderKey) {
  const timer = saveTimers.get(key);
  if (timer) {
    clearTimeout(timer);
    saveTimers.delete(key);
  }
}

/** Hapus data proyek (mis. untuk memulai proyek baru). */
export function clearSharedProject(builder?: BuilderKey) {
  const keys: BuilderKey[] = builder ? [builder] : ['lact', 'baut'];
  for (const key of keys) {
    dirtyBeforeHydrate.add(key);
    cancelSave(key);
    store.delete(key);
    del(dbKey(key)).catch((err) => {
      console.warn(`[projectStore] Gagal menghapus draft ${key} dari IndexedDB:`, err);
    });
  }
  notify();
}

// `_initial` hanya menjaga bentuk pemanggilan sama dengan useState(emptyProject).
export function useSharedProject(_initial?: ProjectData): [ProjectData, (u: Updater) => void] {
  const { pathname } = useLocation();
  const key = keyFromPath(pathname);

  useEffect(() => {
    void hydrateKey(key);
  }, [key]);

  const project = useSyncExternalStore(subscribe, () => store.get(key) ?? EMPTY);

  const setProject = useCallback(
    (u: Updater) => {
      dirtyBeforeHydrate.add(key);
      const prev = store.get(key) ?? EMPTY;
      const next = typeof u === 'function' ? u(prev) : u;
      store.set(key, next);
      notify();
      scheduleSave(key, next);
    },
    [key]
  );

  return [project, setProject];
}