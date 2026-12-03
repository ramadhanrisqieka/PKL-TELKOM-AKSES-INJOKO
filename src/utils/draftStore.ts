/**
 * Helper autosave client-side berbasis IndexedDB (idb-keyval) untuk state per-form.
 *
 * Menggabungkan cache in-memory (useSyncExternalStore) + persistensi IndexedDB:
 * - Pindah antar menu (Cover -> Daftar Isi -> Cover) terasa instan tanpa flicker.
 * - Refresh / tutup browser tetap memulihkan isian terakhir dari IndexedDB.
 * - Data LACT dan BAUT dipisah otomatis berdasarkan URL (/lact vs /baut).
 */
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { useLocation } from 'react-router-dom';
import { del, get, keys, set } from 'idb-keyval';

export type BuilderKey = 'lact' | 'baut';

interface StoredDraft {
  version: number;
  updatedAt: number;
  data: unknown;
}

export interface DraftOptions<T> {
  /** Versi skema data. Naikkan jika struktur state berubah agar draft lama diabaikan. */
  version?: number;
  /** Jeda debounce sebelum menulis ke IndexedDB (default 500 ms). */
  debounceMs?: number;
  /** Validator opsional untuk memastikan data dari IndexedDB masih valid. */
  validate?: (value: unknown) => value is T;
  /** Transformasi opsional sebelum disimpan ke IndexedDB. */
  serialize?: (value: T) => unknown;
  /** Transformasi opsional setelah dimuat dari IndexedDB. */
  deserialize?: (raw: unknown) => T;
}

type Updater<T> = T | ((prev: T) => T);

const DEFAULT_VERSION = 1;
const DEFAULT_DEBOUNCE_MS = 500;

const store = new Map<string, unknown>();
const listeners = new Set<() => void>();
const hydrating = new Map<string, Promise<void>>();
const hydrated = new Set<string>();
const dirtyBeforeHydrate = new Set<string>();
const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
const pendingPayloads = new Map<string, { version: number; serialize?: (v: unknown) => unknown }>();

export const builderFromPath = (pathname: string): BuilderKey =>
  pathname.startsWith('/baut') ? 'baut' : 'lact';

export const makeDraftKey = (builder: BuilderKey, name: string) => `draft:${builder}:${name}`;

const notify = () => {
  listeners.forEach((l) => l());
};

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

function writeDraft(fullKey: string, value: unknown, version: number, serialize?: (v: unknown) => unknown) {
  const data = serialize ? serialize(value) : value;
  const payload: StoredDraft = {
    version,
    updatedAt: Date.now(),
    data,
  };
  set(fullKey, payload).catch((err) => {
    console.warn(`[draftStore] Gagal menyimpan ${fullKey} ke IndexedDB:`, err);
  });
}

function scheduleSave(
  fullKey: string,
  value: unknown,
  version: number,
  debounceMs: number,
  serialize?: (v: unknown) => unknown
) {
  const prevTimer = saveTimers.get(fullKey);
  if (prevTimer) clearTimeout(prevTimer);

  pendingPayloads.set(fullKey, { version, serialize });

  const timer = setTimeout(() => {
    saveTimers.delete(fullKey);
    pendingPayloads.delete(fullKey);
    writeDraft(fullKey, value, version, serialize);
  }, debounceMs);

  saveTimers.set(fullKey, timer);
}

function cancelSave(fullKey: string) {
  const timer = saveTimers.get(fullKey);
  if (timer) {
    clearTimeout(timer);
    saveTimers.delete(fullKey);
  }
  pendingPayloads.delete(fullKey);
}

function flushPendingSaves() {
  for (const [fullKey, timer] of saveTimers.entries()) {
    clearTimeout(timer);
    saveTimers.delete(fullKey);
    const meta = pendingPayloads.get(fullKey);
    pendingPayloads.delete(fullKey);
    if (store.has(fullKey) && meta) {
      writeDraft(fullKey, store.get(fullKey), meta.version, meta.serialize);
    }
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushPendingSaves);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushPendingSaves();
  });
}

function hydrateKey<T>(fullKey: string, options: DraftOptions<T>): Promise<void> {
  if (hydrated.has(fullKey)) return Promise.resolve();
  const existing = hydrating.get(fullKey);
  if (existing) return existing;

  const expectedVersion = options.version ?? DEFAULT_VERSION;

  const task = (async () => {
    try {
      const raw = await get<StoredDraft>(fullKey);
      if (dirtyBeforeHydrate.has(fullKey)) return;
      if (!raw || typeof raw !== 'object' || !('data' in raw) || raw.version !== expectedVersion) {
        return;
      }

      const candidate = options.deserialize ? options.deserialize(raw.data) : raw.data;
      if (options.validate && !options.validate(candidate)) {
        return;
      }

      store.set(fullKey, candidate);
      notify();
    } catch (err) {
      console.warn(`[draftStore] Gagal memuat ${fullKey} dari IndexedDB:`, err);
    } finally {
      hydrated.add(fullKey);
      hydrating.delete(fullKey);
    }
  })();

  hydrating.set(fullKey, task);
  return task;
}

export interface BuilderDraftSummary {
  builder: BuilderKey;
  hasDraft: boolean;
  projectName: string;
  lokasi: string;
  district: string;
  updatedAt: number;
  savedParts: number;
}

/** Ringkasan draft LACT & BAUT di IndexedDB untuk ditampilkan di halaman Welcome. */
export async function getBuilderDraftSummaries(): Promise<BuilderDraftSummary[]> {
  const allKeys = await keys();
  const builders: BuilderKey[] = ['lact', 'baut'];

  return Promise.all(
    builders.map(async (builder) => {
      const prefix = `draft:${builder}:`;
      const bundleKey = `draft:bundle:${builder}-builder`;
      const matching = allKeys.filter(
        (k): k is string => typeof k === 'string' && (k.startsWith(prefix) || k === bundleKey)
      );

      let updatedAt = 0;
      let projectName = '';
      let lokasi = '';
      let district = '';
      let savedParts = 0;

      await Promise.all(
        matching.map(async (fullKey) => {
          const raw = await get<Record<string, unknown>>(fullKey);
          if (!raw || typeof raw !== 'object') return;

          const ts = typeof raw.updatedAt === 'number' ? raw.updatedAt : 0;
          if (ts > updatedAt) updatedAt = ts;

          if (fullKey === `${prefix}project` && raw.data && typeof raw.data === 'object') {
            const d = raw.data as Record<string, unknown>;
            const p = typeof d.proyek === 'string' ? d.proyek.trim() : '';
            const l = typeof d.lokasi === 'string' ? d.lokasi.trim() : '';
            const dist = typeof d.district === 'string' ? d.district.trim() : '';
            const k = typeof d.kontrak === 'string' ? d.kontrak.trim() : '';
            const sp = typeof d.suratPesanan === 'string' ? d.suratPesanan.trim() : '';
            const pel = typeof d.pelaksana === 'string' ? d.pelaksana.trim() : '';
            projectName = p;
            lokasi = l;
            district = dist;
            if (p || l || dist || k || sp || pel) savedParts += 1;
          } else {
            savedParts += 1;
          }
        })
      );

      return {
        builder,
        hasDraft: savedParts > 0,
        projectName,
        lokasi,
        district,
        updatedAt,
        savedParts,
      };
    })
  );
}

/** Hapus satu draft tertentu dari memori dan IndexedDB. */
export function clearDraft(name: string, builder?: BuilderKey) {
  const targets: BuilderKey[] = builder ? [builder] : ['lact', 'baut'];
  for (const b of targets) {
    const fullKey = makeDraftKey(b, name);
    dirtyBeforeHydrate.add(fullKey);
    cancelSave(fullKey);
    store.delete(fullKey);
    del(fullKey).catch((err) => {
      console.warn(`[draftStore] Gagal menghapus ${fullKey} dari IndexedDB:`, err);
    });
  }
  notify();
}

/** Hapus semua draft milik builder tertentu (mis. saat Reset / Mulai Proyek Baru). */
export async function clearBuilderDrafts(builder: BuilderKey): Promise<void> {
  const prefix = `draft:${builder}:`;
  for (const fullKey of Array.from(store.keys())) {
    if (fullKey.startsWith(prefix)) {
      dirtyBeforeHydrate.add(fullKey);
      cancelSave(fullKey);
      store.delete(fullKey);
    }
  }
  notify();

  try {
    const allKeys = await keys();
    await Promise.all(
      allKeys
        .filter((k): k is string => typeof k === 'string' && k.startsWith(prefix))
        .map((k) => {
          dirtyBeforeHydrate.add(k);
          cancelSave(k);
          return del(k);
        })
    );
  } catch (err) {
    console.warn(`[draftStore] Gagal membersihkan draft ${builder} di IndexedDB:`, err);
  }
}

/**
 * Pengganti useState dengan autosave otomatis ke IndexedDB per builder (/lact atau /baut).
 */
export function useDraftState<T>(
  name: string,
  initialValue: T | (() => T),
  options: DraftOptions<T> = {}
): [T, (u: Updater<T>) => void] {
  const { pathname } = useLocation();
  const builder = builderFromPath(pathname);
  const fullKey = makeDraftKey(builder, name);

  const initialRef = useRef<T | undefined>(undefined);
  if (initialRef.current === undefined) {
    initialRef.current = typeof initialValue === 'function' ? (initialValue as () => T)() : initialValue;
  }

  const optionsRef = useRef(options);
  optionsRef.current = options;

  useEffect(() => {
    void hydrateKey(fullKey, optionsRef.current);
  }, [fullKey]);

  const value = useSyncExternalStore(
    subscribe,
    () => (store.has(fullKey) ? (store.get(fullKey) as T) : (initialRef.current as T))
  );

  const setValue = useCallback(
    (u: Updater<T>) => {
      dirtyBeforeHydrate.add(fullKey);
      const prev = store.has(fullKey) ? (store.get(fullKey) as T) : (initialRef.current as T);
      const next = typeof u === 'function' ? (u as (p: T) => T)(prev) : u;
      store.set(fullKey, next);
      notify();

      const opts = optionsRef.current;
      scheduleSave(
        fullKey,
        next,
        opts.version ?? DEFAULT_VERSION,
        opts.debounceMs ?? DEFAULT_DEBOUNCE_MS,
        opts.serialize as ((v: unknown) => unknown) | undefined
      );
    },
    [fullKey]
  );

  return [value, setValue];
}
