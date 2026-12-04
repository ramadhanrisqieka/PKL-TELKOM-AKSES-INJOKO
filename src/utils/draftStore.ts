import { triggerAutoServerSync } from './serverSync';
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

export const DEFAULT_DRAFT_ID = 'default';
const ACTIVE_DRAFT_STORAGE_PREFIX = 'verita-active-draft:';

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

const activeDraftIds = new Map<BuilderKey, string>();
const activeDraftListeners = new Set<() => void>();

function readActiveDraftId(builder: BuilderKey): string {
  const cached = activeDraftIds.get(builder);
  if (cached) return cached;
  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(`${ACTIVE_DRAFT_STORAGE_PREFIX}${builder}`);
      if (saved && saved.trim()) {
        activeDraftIds.set(builder, saved);
        return saved;
      }
    } catch {
      // Abaikan jika localStorage tidak tersedia
    }
  }
  return DEFAULT_DRAFT_ID;
}

export function getActiveDraftId(builder: BuilderKey): string {
  return readActiveDraftId(builder);
}

export function setActiveDraftId(builder: BuilderKey, draftId: string) {
  const clean = draftId.trim() || DEFAULT_DRAFT_ID;
  activeDraftIds.set(builder, clean);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(`${ACTIVE_DRAFT_STORAGE_PREFIX}${builder}`, clean);
    } catch {
      // Abaikan jika localStorage penuh/diblokir
    }
  }
  activeDraftListeners.forEach((l) => l());
}

export function createNewDraftId(): string {
  return `d-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

const subscribeActiveDraft = (l: () => void) => {
  activeDraftListeners.add(l);
  return () => {
    activeDraftListeners.delete(l);
  };
};

export function useActiveDraftId(builder: BuilderKey): string {
  return useSyncExternalStore(subscribeActiveDraft, () => getActiveDraftId(builder));
}

export const makeDraftKey = (
  builder: BuilderKey,
  name: string,
  draftId: string = getActiveDraftId(builder)
) =>
  draftId === DEFAULT_DRAFT_ID
    ? `draft:${builder}:${name}`
    : `draft:${builder}:slot:${draftId}:${name}`;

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
  set(fullKey, payload).then(() => triggerAutoServerSync(fullKey)).catch((err) => {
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
  draftId: string;
  isActive: boolean;
  hasDraft: boolean;
  projectName: string;
  lokasi: string;
  district: string;
  updatedAt: number;
  savedParts: number;
}

function parseIndexedKey(
  fullKey: string
): { builder: BuilderKey; draftId: string; kind: 'project' | 'bundle' | 'form' } | null {
  // Format bundle: draft:bundle:lact-builder  atau  draft:bundle:lact-builder::<draftId>
  if (fullKey.startsWith('draft:bundle:')) {
    const rest = fullKey.slice('draft:bundle:'.length);
    const [builderId, slot] = rest.split('::');
    const builder: BuilderKey | null =
      builderId === 'lact-builder' ? 'lact' : builderId === 'baut-builder' ? 'baut' : null;
    if (!builder) return null;
    return { builder, draftId: slot || DEFAULT_DRAFT_ID, kind: 'bundle' };
  }

  // Format form/project: draft:<builder>:slot:<draftId>:<name> atau draft:<builder>:<name>
  for (const builder of ['lact', 'baut'] as const) {
    const slotPrefix = `draft:${builder}:slot:`;
    if (fullKey.startsWith(slotPrefix)) {
      const rest = fullKey.slice(slotPrefix.length);
      const sep = rest.indexOf(':');
      if (sep <= 0) return null;
      const draftId = rest.slice(0, sep);
      const name = rest.slice(sep + 1);
      return { builder, draftId, kind: name === 'project' ? 'project' : 'form' };
    }

    const defaultPrefix = `draft:${builder}:`;
    if (fullKey.startsWith(defaultPrefix)) {
      const name = fullKey.slice(defaultPrefix.length);
      return {
        builder,
        draftId: DEFAULT_DRAFT_ID,
        kind: name === 'project' ? 'project' : 'form',
      };
    }
  }
  return null;
}

/** Ringkasan semua draft LACT & BAUT di IndexedDB untuk ditampilkan di halaman Welcome. */
export async function getBuilderDraftSummaries(): Promise<BuilderDraftSummary[]> {
  const allKeys = await keys();
  const grouped = new Map<
    string,
    { builder: BuilderKey; draftId: string; keys: { fullKey: string; kind: 'project' | 'bundle' | 'form' }[] }
  >();

  for (const k of allKeys) {
    if (typeof k !== 'string') continue;
    const parsed = parseIndexedKey(k);
    if (!parsed) continue;
    const groupId = `${parsed.builder}::${parsed.draftId}`;
    let entry = grouped.get(groupId);
    if (!entry) {
      entry = { builder: parsed.builder, draftId: parsed.draftId, keys: [] };
      grouped.set(groupId, entry);
    }
    entry.keys.push({ fullKey: k, kind: parsed.kind });
  }

  const summaries = await Promise.all(
    Array.from(grouped.values()).map(async (group) => {
      let updatedAt = 0;
      let projectName = '';
      let lokasi = '';
      let district = '';
      let savedParts = 0;

      await Promise.all(
        group.keys.map(async ({ fullKey, kind }) => {
          const raw = await get<Record<string, unknown>>(fullKey);
          if (!raw || typeof raw !== 'object') return;

          const ts = typeof raw.updatedAt === 'number' ? raw.updatedAt : 0;
          if (ts > updatedAt) updatedAt = ts;

          if (kind === 'project' && raw.data && typeof raw.data === 'object') {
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
        builder: group.builder,
        draftId: group.draftId,
        isActive: getActiveDraftId(group.builder) === group.draftId,
        hasDraft: savedParts > 0,
        projectName,
        lokasi,
        district,
        updatedAt,
        savedParts,
      };
    })
  );

  return summaries
    .filter((s) => s.hasDraft)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Hapus satu draft tertentu dari memori dan IndexedDB. */
export function clearDraft(name: string, builder?: BuilderKey, draftId?: string) {
  const targets: BuilderKey[] = builder ? [builder] : ['lact', 'baut'];
  for (const b of targets) {
    const fullKey = makeDraftKey(b, name, draftId ?? getActiveDraftId(b));
    dirtyBeforeHydrate.add(fullKey);
    cancelSave(fullKey);
    store.delete(fullKey);
    del(fullKey).catch((err) => {
      console.warn(`[draftStore] Gagal menghapus ${fullKey} dari IndexedDB:`, err);
    });
  }
  notify();
}

/** Hapus semua key form untuk satu draftId tertentu pada builder tertentu. */
export async function clearBuilderDraft(builder: BuilderKey, draftId: string): Promise<void> {
  const matchesKey = (fullKey: string) => {
    const parsed = parseIndexedKey(fullKey);
    return parsed !== null && parsed.builder === builder && parsed.draftId === draftId && parsed.kind !== 'bundle';
  };

  for (const fullKey of Array.from(store.keys())) {
    if (matchesKey(fullKey)) {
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
        .filter((k): k is string => typeof k === 'string' && matchesKey(k))
        .map((k) => {
          dirtyBeforeHydrate.add(k);
          cancelSave(k);
          return del(k);
        })
    );
  } catch (err) {
    console.warn(`[draftStore] Gagal membersihkan draft ${builder}:${draftId} di IndexedDB:`, err);
  }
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
 * Pengganti useState dengan autosave otomatis ke IndexedDB per builder (/lact atau /baut)
 * dan per draftId aktif.
 */
export function useDraftState<T>(
  name: string,
  initialValue: T | (() => T),
  options: DraftOptions<T> = {}
): [T, (u: Updater<T>) => void] {
  const { pathname } = useLocation();
  const builder = builderFromPath(pathname);
  const draftId = useActiveDraftId(builder);
  const fullKey = makeDraftKey(builder, name, draftId);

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
