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
import {
  builderFromPath,
  getActiveDraftId,
  makeDraftKey,
  useActiveDraftId,
  type BuilderKey,
} from './draftStore';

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

const store = new Map<string, ProjectData>();
const listeners = new Set<() => void>();
const hydrating = new Map<string, Promise<void>>();
const hydrated = new Set<string>();
const dirtyBeforeHydrate = new Set<string>();
const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();

const notify = () => {
  listeners.forEach((l) => l());
};

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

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

function hydrateKey(fullKey: string): Promise<void> {
  if (hydrated.has(fullKey)) return Promise.resolve();
  const existing = hydrating.get(fullKey);
  if (existing) return existing;

  const task = (async () => {
    try {
      const raw = await get<StoredProjectDraft | ProjectData>(fullKey);
      if (dirtyBeforeHydrate.has(fullKey)) return;

      let loaded: ProjectData | null = null;
      if (raw && typeof raw === 'object' && 'data' in raw && raw.version === DRAFT_VERSION) {
        if (isValidProjectData(raw.data)) loaded = raw.data;
      } else if (isValidProjectData(raw)) {
        loaded = raw;
      }

      if (loaded) {
        store.set(fullKey, loaded);
        notify();
      }
    } catch (err) {
      console.warn(`[projectStore] Gagal memuat draft ${fullKey} dari IndexedDB:`, err);
    } finally {
      hydrated.add(fullKey);
      hydrating.delete(fullKey);
    }
  })();

  hydrating.set(fullKey, task);
  return task;
}

function writeDraft(fullKey: string, data: ProjectData) {
  const payload: StoredProjectDraft = {
    version: DRAFT_VERSION,
    updatedAt: Date.now(),
    data,
  };
  set(fullKey, payload).catch((err) => {
    console.warn(`[projectStore] Gagal menyimpan draft ${fullKey} ke IndexedDB:`, err);
  });
}

function scheduleSave(fullKey: string, data: ProjectData) {
  const prevTimer = saveTimers.get(fullKey);
  if (prevTimer) clearTimeout(prevTimer);

  const timer = setTimeout(() => {
    saveTimers.delete(fullKey);
    writeDraft(fullKey, data);
  }, SAVE_DEBOUNCE_MS);

  saveTimers.set(fullKey, timer);
}

function flushPendingSaves() {
  for (const [fullKey, timer] of saveTimers.entries()) {
    clearTimeout(timer);
    saveTimers.delete(fullKey);
    const data = store.get(fullKey);
    if (data) writeDraft(fullKey, data);
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushPendingSaves);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushPendingSaves();
  });
}

function cancelSave(fullKey: string) {
  const timer = saveTimers.get(fullKey);
  if (timer) {
    clearTimeout(timer);
    saveTimers.delete(fullKey);
  }
}

/** Hapus data proyek (mis. untuk memulai proyek baru). */
export function clearSharedProject(builder?: BuilderKey, draftId?: string) {
  const keys: BuilderKey[] = builder ? [builder] : ['lact', 'baut'];
  for (const b of keys) {
    const fullKey = makeDraftKey(b, 'project', draftId ?? getActiveDraftId(b));
    dirtyBeforeHydrate.add(fullKey);
    cancelSave(fullKey);
    store.delete(fullKey);
    del(fullKey).catch((err) => {
      console.warn(`[projectStore] Gagal menghapus draft ${fullKey} dari IndexedDB:`, err);
    });
  }
  notify();
}

// `_initial` hanya menjaga bentuk pemanggilan sama dengan useState(emptyProject).
export function useSharedProject(_initial?: ProjectData): [ProjectData, (u: Updater) => void] {
  const { pathname } = useLocation();
  const builder = builderFromPath(pathname);
  const draftId = useActiveDraftId(builder);
  const fullKey = makeDraftKey(builder, 'project', draftId);

  useEffect(() => {
    void hydrateKey(fullKey);
  }, [fullKey]);

  const project = useSyncExternalStore(subscribe, () => store.get(fullKey) ?? EMPTY);

  const setProject = useCallback(
    (u: Updater) => {
      dirtyBeforeHydrate.add(fullKey);
      const prev = store.get(fullKey) ?? EMPTY;
      const next = typeof u === 'function' ? u(prev) : u;
      store.set(fullKey, next);
      notify();
      scheduleSave(fullKey, next);
    },
    [fullKey]
  );

  return [project, setProject];
}