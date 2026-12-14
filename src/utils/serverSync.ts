import { clearSharedProject } from './projectStore';
import { clearBundle } from './pdfBundle';
import { get, keys, set } from 'idb-keyval';
import {
  BuilderKey,
  makeDraftKey,
  clearBuilderDraft,
  createNewDraftId,
  setActiveDraftId,
} from './draftStore';
import {
  fetchProtectedFileBlob,
  getProjectDetail,
  ProjectSummary,
  saveProjectIdentity,
  saveProjectSection,
  uploadSlotFiles,
} from './apiClient';
import { compressImage } from './imageCompress';
import { renderPdfToImages } from './pdfImport';

export interface ServerProjectMeta {
  projectId: number;
  proyek: string;
  version: number;
  updated_by: string;
  updated_at: string;
}

export type AutoSyncState = 'idle' | 'pending' | 'saving' | 'saved' | 'error';

export interface AutoSyncStatus {
  state: AutoSyncState;
  errorMessage?: string;
}

const ACTIVE_SERVER_PROJECT_PREFIX = 'verita_server_project:';

let autoSyncStatus: AutoSyncStatus = { state: 'idle' };
const autoSyncListeners = new Set<() => void>();
const autoSaveTimers = new Map<BuilderKey, ReturnType<typeof setTimeout>>();
const inFlightBuilders = new Set<BuilderKey>();
const queuedBuilders = new Set<BuilderKey>();
let isHydratingFromServer = false;

function notifyAutoSync(next: AutoSyncStatus) {
  autoSyncStatus = next;
  autoSyncListeners.forEach((l) => l());
}

export function getAutoSyncStatus(): AutoSyncStatus {
  return autoSyncStatus;
}

export function subscribeAutoSync(listener: () => void): () => void {
  autoSyncListeners.add(listener);
  return () => {
    autoSyncListeners.delete(listener);
  };
}

export function getActiveServerMeta(builder: BuilderKey): ServerProjectMeta | null {
  const raw = localStorage.getItem(ACTIVE_SERVER_PROJECT_PREFIX + builder);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as ServerProjectMeta;
  } catch {
    return null;
  }
}

export function setActiveServerMeta(builder: BuilderKey, meta: ServerProjectMeta | null): void {
  if (!meta) {
    localStorage.removeItem(ACTIVE_SERVER_PROJECT_PREFIX + builder);
    return;
  }
  localStorage.setItem(ACTIVE_SERVER_PROJECT_PREFIX + builder, JSON.stringify(meta));
}

function wrapDraft(data: unknown) {
  return {
    version: 1,
    updatedAt: Date.now(),
    data: data,
  };
}

async function dataUrlToFile(dataUrl: string, fileName: string): Promise<File> {
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  return new File([blob], fileName, { type: blob.type ? blob.type : 'image/jpeg' });
}

async function downloadAsFile(attachmentId: number, fileName: string, mimeType?: string): Promise<File> {
  const blob = await fetchProtectedFileBlob(attachmentId);
  const type = mimeType ? mimeType : blob.type;
  return new File([blob], fileName, { type: type });
}

export async function pullProjectFromServer(
  builder: BuilderKey,
  projectId: number
): Promise<ServerProjectMeta> {
  isHydratingFromServer = true;
  try {
    const detail = await getProjectDetail(projectId);
    const p = detail.project;
    const draftId = 'server-' + p.id;
    const fileNameMap = new Map<number, { name: string; mime: string }>();
    for (let i = 0; i < detail.attachments.length; i++) {
      const att = detail.attachments[i];
      fileNameMap.set(att.id, { name: att.original_name, mime: att.mime_type });
    }

    await set(
      makeDraftKey(builder, 'project', draftId),
      wrapDraft({
        proyek: p.proyek ? p.proyek : '',
        kontrak: p.kontrak ? p.kontrak : '',
        suratPesanan: p.surat_pesanan ? p.surat_pesanan : '',
        district: p.district ? p.district : '',
        lokasi: p.lokasi ? p.lokasi : '',
        pelaksana: p.pelaksana ? p.pelaksana : '',
      })
    );

    if (p.cover && Object.keys(p.cover).length > 0) {
      await set(makeDraftKey(builder, 'cover', draftId), wrapDraft(p.cover));
    }
    if (p.daftar_isi && Object.keys(p.daftar_isi).length > 0) {
      await set(makeDraftKey(builder, 'daftar-isi', draftId), wrapDraft(p.daftar_isi));
    }
    if (p.berita_acara && Object.keys(p.berita_acara).length > 0) {
      await set(makeDraftKey(builder, 'berita-acara', draftId), wrapDraft(p.berita_acara));
    }
    if (p.excel_docs && typeof p.excel_docs === 'object') {
      const docs = p.excel_docs as Record<string, unknown>;
      const kinds = Object.keys(docs);
      for (let i = 0; i < kinds.length; i++) {
        const k = kinds[i];
        if (docs[k]) {
          const rec = docs[k] as Record<string, unknown>;
          const normalized =
            rec.selected instanceof Set
              ? rec
              : {
                  ...rec,
                  selected: new Set(
                    Array.isArray(rec.selected)
                      ? rec.selected.filter((x): x is string => typeof x === 'string')
                      : []
                  ),
                };
          await set(makeDraftKey(builder, 'excel-' + k, draftId), wrapDraft(normalized));
        }
      }
    }

    const attMeta = (p.attachments_meta ? p.attachments_meta : {}) as Record<string, unknown>;

    if (attMeta.evidence && typeof attMeta.evidence === 'object') {
      const ev = attMeta.evidence as {
        docHeadingByMode?: Record<string, string>;
        itemsByMode?: Record<string, Array<{ id: string; label: string; attachmentId?: number; fileName?: string; wasCompressed?: boolean }>>;
      };
      const restoredByMode: Record<string, unknown[]> = {};
      const modes = ev.itemsByMode ? Object.keys(ev.itemsByMode) : [];
      for (let m = 0; m < modes.length; m++) {
        const slot = modes[m];
        const list = ev.itemsByMode ? ev.itemsByMode[slot] : [];
        const restoredList: unknown[] = [];
        for (let j = 0; j < list.length; j++) {
          const it = list[j];
          if (it.attachmentId) {
            const info = fileNameMap.get(it.attachmentId);
            const fname = it.fileName ? it.fileName : (info ? info.name : 'evidence.jpg');
            const fileObj = await downloadAsFile(it.attachmentId, fname, info ? info.mime : 'image/jpeg');
            const previewUrl = await compressImage(fileObj);
            restoredList.push({
              id: it.id,
              label: it.label,
              dataUrl: previewUrl,
              file: fileObj,
              wasCompressed: Boolean(it.wasCompressed),
              serverAttachmentId: it.attachmentId,
            });
          }
        }
        restoredByMode[slot] = restoredList;
      }
      await set(
        makeDraftKey(builder, 'evidence', draftId),
        wrapDraft({
          docHeadingByMode: ev.docHeadingByMode ? ev.docHeadingByMode : {},
          evidenceItemsByMode: restoredByMode,
        })
      );
    }

    if (attMeta.otdr && typeof attMeta.otdr === 'object') {
      const otdr = attMeta.otdr as {
        titleLine1?: string;
        items?: Array<{ id: string; name: string; attachmentId?: number }>;
      };
      const restoredOtdr: unknown[] = [];
      const oItems = otdr.items ? otdr.items : [];
      for (let i = 0; i < oItems.length; i++) {
        const it = oItems[i];
        if (it.attachmentId) {
          const info = fileNameMap.get(it.attachmentId);
          const fileObj = await downloadAsFile(it.attachmentId, it.name, info ? info.mime : 'image/png');
          const previewUrl = await compressImage(fileObj);
          restoredOtdr.push({
            id: it.id,
            name: it.name,
            preview: previewUrl,
            file: fileObj,
            serverAttachmentId: it.attachmentId,
          });
        }
      }
      await set(
        makeDraftKey(builder, 'otdr', draftId),
        wrapDraft({
          titleLine1: otdr.titleLine1 ? otdr.titleLine1 : 'LAMPIRAN HASIL UKUR OTDR',
          items: restoredOtdr,
        })
      );
    }

    if (attMeta.kml && typeof attMeta.kml === 'object') {
      const kml = attMeta.kml as {
        docHeading?: string;
        attachmentId?: number;
        fileName?: string;
      };
      let kmlFile: File | null = null;
      let kmlPreview: string | null = null;
      if (kml.attachmentId) {
        const info = fileNameMap.get(kml.attachmentId);
        const fname = kml.fileName ? kml.fileName : (info ? info.name : 'kml.jpg');
        kmlFile = await downloadAsFile(kml.attachmentId, fname, info ? info.mime : 'image/jpeg');
        kmlPreview = await compressImage(kmlFile);
      }
      await set(
        makeDraftKey(builder, 'kml', draftId),
        wrapDraft({
          docHeading: kml.docHeading ? kml.docHeading : 'LAMPIRAN KML',
          kmlImageFile: kmlFile,
          kmlImagePreview: kmlPreview,
          serverAttachmentId: kml.attachmentId,
        })
      );
    }

    if (attMeta.pdf_imports && typeof attMeta.pdf_imports === 'object') {
      const pdfMap = attMeta.pdf_imports as Record<
        string,
        {
          fileName?: string;
          items?: Array<{ id: string; name: string; source: string; attachmentId: number; pageIndex: number }>;
        }
      >;
      const draftKeys = Object.keys(pdfMap);
      for (let k = 0; k < draftKeys.length; k++) {
        const dKey = draftKeys[k];
        const entry = pdfMap[dKey];
        const pItems = entry && entry.items ? entry.items : [];
        const pdfCache = new Map<number, { bytes: Uint8Array; previews: string[] }>();
        const restoredPages: unknown[] = [];

        for (let j = 0; j < pItems.length; j++) {
          const pg = pItems[j];
          let cached = pdfCache.get(pg.attachmentId);
          if (!cached) {
            const pdfFile = await downloadAsFile(pg.attachmentId, pg.source + '.pdf', 'application/pdf');
            const buf = await pdfFile.arrayBuffer();
            const previews = await renderPdfToImages(pdfFile, undefined, {
              trim: false,
              scale: 2,
              format: 'jpeg',
              jpegQuality: 0.88,
              maxSide: 2200,
            });
            cached = { bytes: new Uint8Array(buf), previews: previews };
            pdfCache.set(pg.attachmentId, cached);
          }
          restoredPages.push({
            id: pg.id,
            name: pg.name,
            source: pg.source,
            preview: cached.previews[pg.pageIndex] ? cached.previews[pg.pageIndex] : '',
            bytes: cached.bytes,
            pageIndex: pg.pageIndex,
            serverAttachmentId: pg.attachmentId,
          });
        }

        await set(
          makeDraftKey(builder, dKey, draftId),
          wrapDraft({
            items: restoredPages,
            fileName: entry && entry.fileName ? entry.fileName : '',
          })
        );
      }
    }

    const meta: ServerProjectMeta = {
      projectId: p.id,
      proyek: p.proyek,
      version: p.version,
      updated_by: p.updated_by,
      updated_at: p.updated_at,
    };
    setActiveDraftId(builder, draftId);
    setActiveServerMeta(builder, meta);
    notifyAutoSync({ state: 'saved' });
    return meta;
  } finally {
    isHydratingFromServer = false;
  }
}

async function readDraftData(fullKey: string): Promise<Record<string, unknown> | null> {
  const raw = await get<{ data?: Record<string, unknown> }>(fullKey);
  if (raw && typeof raw === 'object' && raw.data && typeof raw.data === 'object') {
    return raw.data;
  }
  return null;
}

export async function pushProjectToServer(
  builder: BuilderKey,
  currentMeta: ServerProjectMeta
): Promise<ServerProjectMeta> {
  const draftId = 'server-' + currentMeta.projectId;
  let version = currentMeta.version;
  let updatedBy = currentMeta.updated_by;

  const projData = await readDraftData(makeDraftKey(builder, 'project', draftId));
  if (projData) {
    const identityPayload: Partial<ProjectSummary> = {
      proyek: typeof projData.proyek === 'string' && projData.proyek.trim() ? projData.proyek : currentMeta.proyek,
      kontrak: typeof projData.kontrak === 'string' ? projData.kontrak : '',
      surat_pesanan: typeof projData.suratPesanan === 'string' ? projData.suratPesanan : '',
      district: typeof projData.district === 'string' ? projData.district : '',
      lokasi: typeof projData.lokasi === 'string' ? projData.lokasi : '',
      pelaksana: typeof projData.pelaksana === 'string' ? projData.pelaksana : '',
    };
    const resId = await saveProjectIdentity(currentMeta.projectId, version, identityPayload);
    version = resId.version;
    updatedBy = resId.updated_by;
  }

  const coverData = await readDraftData(makeDraftKey(builder, 'cover', draftId));
  if (coverData) {
    const resCov = await saveProjectSection(currentMeta.projectId, 'cover', version, coverData);
    version = resCov.version;
    updatedBy = resCov.updated_by;
  }

  const daftarIsiData = await readDraftData(makeDraftKey(builder, 'daftar-isi', draftId));
  if (daftarIsiData) {
    const resDi = await saveProjectSection(currentMeta.projectId, 'daftar_isi', version, daftarIsiData);
    version = resDi.version;
    updatedBy = resDi.updated_by;
  }

  const baData = await readDraftData(makeDraftKey(builder, 'berita-acara', draftId));
  if (baData) {
    const resBa = await saveProjectSection(currentMeta.projectId, 'berita_acara', version, baData);
    version = resBa.version;
    updatedBy = resBa.updated_by;
  }

  const excelKinds = ['boq', 'opm', 'mancore'];
  const excelBundle: Record<string, unknown> = {};
  let hasExcel = false;
  for (let i = 0; i < excelKinds.length; i++) {
    const k = excelKinds[i];
    const exData = await readDraftData(makeDraftKey(builder, 'excel-' + k, draftId));
    if (exData) {
      const rec = exData as Record<string, unknown>;
      excelBundle[k] =
        rec.selected instanceof Set ? { ...rec, selected: Array.from(rec.selected) } : rec;
      hasExcel = true;
    }
  }
  if (hasExcel) {
    const resEx = await saveProjectSection(currentMeta.projectId, 'excel_docs', version, excelBundle);
    version = resEx.version;
    updatedBy = resEx.updated_by;
  }

  const attachmentsManifest: Record<string, unknown> = {};
  let hasAttachments = false;

  const evKey = makeDraftKey(builder, 'evidence', draftId);
  const evData = await readDraftData(evKey);
  if (evData && evData.evidenceItemsByMode && typeof evData.evidenceItemsByMode === 'object') {
    const byMode = evData.evidenceItemsByMode as Record<string, Array<Record<string, unknown>>>;
    const manifestByMode: Record<string, unknown[]> = {};
    const modes = Object.keys(byMode);
    for (let m = 0; m < modes.length; m++) {
      const slot = modes[m];
      const items = Array.isArray(byMode[slot]) ? byMode[slot] : [];
      const manifestItems: unknown[] = [];
      for (let j = 0; j < items.length; j++) {
        const it = items[j];
        let attId = typeof it.serverAttachmentId === 'number' ? it.serverAttachmentId : 0;
        let fName = it.file instanceof File ? it.file.name : (String(it.id) + '.jpg');
        if (!attId) {
          let uploadFile: File | null = null;
          if (it.file instanceof File) {
            uploadFile = it.file;
          } else if (typeof it.dataUrl === 'string' && it.dataUrl.startsWith('data:')) {
            uploadFile = await dataUrlToFile(it.dataUrl, fName);
          }
          if (uploadFile) {
            const uploaded = await uploadSlotFiles(currentMeta.projectId, slot, [uploadFile]);
            if (uploaded.length > 0) {
              attId = uploaded[0].id;
              fName = uploaded[0].original_name;
              it.serverAttachmentId = attId;
            }
          }
        }
        if (attId) {
          manifestItems.push({
            id: it.id,
            label: it.label,
            attachmentId: attId,
            fileName: fName,
            wasCompressed: Boolean(it.wasCompressed),
          });
        }
      }
      manifestByMode[slot] = manifestItems;
    }
    await set(evKey, wrapDraft(evData));
    attachmentsManifest.evidence = {
      docHeadingByMode: evData.docHeadingByMode ? evData.docHeadingByMode : {},
      itemsByMode: manifestByMode,
    };
    hasAttachments = true;
  }

  const otdrKey = makeDraftKey(builder, 'otdr', draftId);
  const otdrData = await readDraftData(otdrKey);
  if (otdrData && Array.isArray(otdrData.items)) {
    const oItems = otdrData.items as Array<Record<string, unknown>>;
    const manifestOtdr: unknown[] = [];
    for (let i = 0; i < oItems.length; i++) {
      const it = oItems[i];
      let attId = typeof it.serverAttachmentId === 'number' ? it.serverAttachmentId : 0;
      const fName = typeof it.name === 'string' && it.name ? it.name : ('otdr-' + i + '.png');
      if (!attId) {
        let uploadFile: File | null = null;
        if (it.file instanceof File) {
          uploadFile = it.file;
        } else if (typeof it.preview === 'string' && it.preview.startsWith('data:')) {
          uploadFile = await dataUrlToFile(it.preview, fName);
        }
        if (uploadFile) {
          const uploaded = await uploadSlotFiles(currentMeta.projectId, 'otdr', [uploadFile]);
          if (uploaded.length > 0) {
            attId = uploaded[0].id;
            it.serverAttachmentId = attId;
          }
        }
      }
      if (attId) {
        manifestOtdr.push({ id: it.id, name: fName, attachmentId: attId });
      }
    }
    await set(otdrKey, wrapDraft(otdrData));
    attachmentsManifest.otdr = {
      titleLine1: otdrData.titleLine1 ? otdrData.titleLine1 : 'LAMPIRAN HASIL UKUR OTDR',
      items: manifestOtdr,
    };
    hasAttachments = true;
  }

  const kmlKey = makeDraftKey(builder, 'kml', draftId);
  const kmlData = await readDraftData(kmlKey);
  if (kmlData) {
    let attId = typeof kmlData.serverAttachmentId === 'number' ? kmlData.serverAttachmentId : 0;
    let fName = kmlData.kmlImageFile instanceof File ? kmlData.kmlImageFile.name : 'kml.jpg';
    if (!attId) {
      let uploadFile: File | null = null;
      if (kmlData.kmlImageFile instanceof File) {
        uploadFile = kmlData.kmlImageFile;
      } else if (typeof kmlData.kmlImagePreview === 'string' && kmlData.kmlImagePreview.startsWith('data:')) {
        uploadFile = await dataUrlToFile(kmlData.kmlImagePreview, fName);
      }
      if (uploadFile) {
        const uploaded = await uploadSlotFiles(currentMeta.projectId, 'kml', [uploadFile]);
        if (uploaded.length > 0) {
          attId = uploaded[0].id;
          fName = uploaded[0].original_name;
          kmlData.serverAttachmentId = attId;
          await set(kmlKey, wrapDraft(kmlData));
        }
      }
    }
    if (attId) {
      attachmentsManifest.kml = {
        docHeading: kmlData.docHeading ? kmlData.docHeading : 'LAMPIRAN KML',
        attachmentId: attId,
        fileName: fName,
      };
      hasAttachments = true;
    }
  }

  const allIdbKeys = await keys();
  const prefix = 'draft:' + builder + ':slot:' + draftId + ':pdf-import-';
  const pdfImportsManifest: Record<string, unknown> = {};
  let hasPdfImports = false;

  for (let k = 0; k < allIdbKeys.length; k++) {
    const fullKey = allIdbKeys[k];
    if (typeof fullKey !== 'string') continue;
    if (!fullKey.startsWith(prefix)) continue;

    const shortKey = fullKey.slice(('draft:' + builder + ':slot:' + draftId + ':').length);
    const pdfData = await readDraftData(fullKey);
    if (!pdfData) continue;
    if (!Array.isArray(pdfData.items)) continue;

    const pages = pdfData.items as Array<Record<string, unknown>>;
    const uploadedBySource = new Map<string, number>();
    const manifestPages: unknown[] = [];

    for (let j = 0; j < pages.length; j++) {
      const pg = pages[j];
      const srcName = typeof pg.source === 'string' ? pg.source : 'dokumen';
      let attId = typeof pg.serverAttachmentId === 'number' ? pg.serverAttachmentId : 0;

      if (!attId && uploadedBySource.has(srcName)) {
        attId = uploadedBySource.get(srcName) as number;
        pg.serverAttachmentId = attId;
      }

      if (!attId && pg.bytes instanceof Uint8Array) {
        const pdfBlob = new Blob([pg.bytes as BlobPart], { type: 'application/pdf' });
        const pdfFile = new File([pdfBlob], srcName + '.pdf', { type: 'application/pdf' });
        const uploaded = await uploadSlotFiles(currentMeta.projectId, shortKey, [pdfFile]);
        if (uploaded.length > 0) {
          attId = uploaded[0].id;
          uploadedBySource.set(srcName, attId);
          pg.serverAttachmentId = attId;
        }
      }

      if (attId) {
        manifestPages.push({
          id: pg.id,
          name: pg.name,
          source: srcName,
          attachmentId: attId,
          pageIndex: Number(pg.pageIndex),
        });
      }
    }

    await set(fullKey, wrapDraft(pdfData));
    pdfImportsManifest[shortKey] = {
      fileName: typeof pdfData.fileName === 'string' ? pdfData.fileName : '',
      items: manifestPages,
    };
    hasPdfImports = true;
  }

  if (hasPdfImports) {
    attachmentsManifest.pdf_imports = pdfImportsManifest;
    hasAttachments = true;
  }

  if (hasAttachments) {
    const resAtt = await saveProjectSection(
      currentMeta.projectId,
      'attachments_meta',
      version,
      attachmentsManifest
    );
    version = resAtt.version;
    updatedBy = resAtt.updated_by;
  }

  const nextMeta: ServerProjectMeta = {
    projectId: currentMeta.projectId,
    proyek: projData && typeof projData.proyek === 'string' && projData.proyek.trim()
      ? projData.proyek
      : currentMeta.proyek,
    version: version,
    updated_by: updatedBy,
    updated_at: new Date().toISOString(),
  };
  setActiveServerMeta(builder, nextMeta);
  return nextMeta;
}

async function runAutoSyncWorker(builder: BuilderKey) {
  if (inFlightBuilders.has(builder)) {
    queuedBuilders.add(builder);
    return;
  }

  const meta = getActiveServerMeta(builder);
  if (!meta) return;

  inFlightBuilders.add(builder);
  notifyAutoSync({ state: 'saving' });

  try {
    await pushProjectToServer(builder, meta);
    notifyAutoSync({ state: 'saved' });
    window.dispatchEvent(new Event('verita-server-projects-changed'));
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal auto-save ke server';
    notifyAutoSync({ state: 'error', errorMessage: msg });
  } finally {
    inFlightBuilders.delete(builder);
    if (queuedBuilders.has(builder)) {
      queuedBuilders.delete(builder);
      void runAutoSyncWorker(builder);
    }
  }
}

export function triggerAutoServerSync(fullDraftKey: string): void {
  if (isHydratingFromServer) return;
  if (!fullDraftKey.includes(':slot:server-')) return;

  const builder: BuilderKey | null = fullDraftKey.startsWith('draft:lact:')
    ? 'lact'
    : fullDraftKey.startsWith('draft:baut:')
      ? 'baut'
      : null;
  if (!builder) return;

  const meta = getActiveServerMeta(builder);
  if (!meta) return;

  notifyAutoSync({ state: 'pending' });

  const prev = autoSaveTimers.get(builder);
  if (prev) clearTimeout(prev);

  const timer = setTimeout(() => {
    autoSaveTimers.delete(builder);
    void runAutoSyncWorker(builder);
  }, 2500);

  autoSaveTimers.set(builder, timer);
}

export async function purgeLocalServerProject(projectId: number): Promise<void> {
  const draftId = 'server-' + projectId;
  const builders: BuilderKey[] = ['lact', 'baut'];
  for (let i = 0; i < builders.length; i++) {
    const b = builders[i];
    const meta = getActiveServerMeta(b);
    if (meta && meta.projectId === projectId) {
      setActiveServerMeta(b, null);
    }
    clearSharedProject(b, draftId);
    clearBundle(b + '-builder', draftId);
    await clearBuilderDraft(b, draftId);
    setActiveDraftId(b, createNewDraftId());
  }
}
