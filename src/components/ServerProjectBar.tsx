import React, { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { builderFromPath, createNewDraftId, setActiveDraftId } from '../utils/draftStore';
import {
  clearAuthSession,
  createProject,
  getProjectLogs,
  getStoredUser,
  listProjects,
  OnlineMember,
  ProjectLog,
  ProjectSummary,
  sendPresenceHeartbeat,
  sendPresenceLeave,
} from '../utils/apiClient';
import {
  getActiveServerMeta,
  getAutoSyncStatus,
  pullProjectFromServer,
  purgeLocalServerProject,
  pushProjectToServer,
  ServerProjectMeta,
  subscribeAutoSync,
} from '../utils/serverSync';
import { showToast } from '../utils/uiFeedback';
import NewProjectModal from './NewProjectModal';

function describeCurrentActivity(pathname: string, search: string): string {
  if (pathname === '/welcome' || pathname === '/') return 'Halaman Utama';
  if (pathname === '/kompres-foto') return 'Kompres Foto';

  const params = new URLSearchParams(search);
  const mode = params.get('mode') ? params.get('mode') : 'cover';
  const prefix = pathname.startsWith('/baut') ? 'BAUT' : 'LACT';

  const labels: Record<string, string> = {
    cover: 'Cover',
    'daftar-isi': 'Daftar Isi',
    'berita-acara': 'Berita Acara',
    boq: 'BOQ',
    opm: 'Data OPM',
    otdr: 'Import OTDR',
    mancore: 'Mancore',
    kml: 'Lampiran KML',
    abd: 'Import ABD',
    nde: 'Import NDE',
    'ba-tambah-kurang': 'BA Tambah Kurang',
    'ba-abd': 'BA ABD',
    compress: 'Kompres Foto',
  };

  if (mode.startsWith('evidence')) {
    const num = mode.replace('evidence', '');
    return prefix + ' • Evidence ' + num;
  }

  const detail = labels[mode] ? labels[mode] : mode;
  return prefix + ' • ' + detail;
}

function formatLogTime(iso: string): string {
  if (!iso) return '-';
  const normalized = iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z';
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function ServerProjectBar() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const builder = builderFromPath(pathname);
  const user = getStoredUser();

  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [meta, setMeta] = useState<ServerProjectMeta | null>(() => getActiveServerMeta(builder));
  const [onlineUsers, setOnlineUsers] = useState<OnlineMember[]>([]);
  const [logs, setLogs] = useState<ProjectLog[]>([]);
  const [showLogs, setShowLogs] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const syncStatus = useSyncExternalStore(subscribeAutoSync, getAutoSyncStatus);

  useEffect(() => {
    setMeta(getActiveServerMeta(builder));
  }, [builder]);

  const loadLogs = useCallback(async (projectId: number) => {
    try {
      const items = await getProjectLogs(projectId);
      setLogs(items);
    } catch {
      // Abaikan error sementara
    }
  }, []);

  const refreshList = useCallback(async () => {
    try {
      const items = await listProjects();
      setProjects(items);
      const current = getActiveServerMeta(builder);

      if (current && !items.some((p) => p.id === current.projectId)) {
        await purgeLocalServerProject(current.projectId);
        setMeta(null);
        setShowLogs(false);
        showToast('Proyek "' + current.proyek + '" telah dihapus dari server.', 'info');
        window.location.reload();
        return;
      }

      if (current) {
        const latest = items.find((p) => p.id === current.projectId);
        if (latest && latest.version !== current.version) {
          showToast("Proyek diperbarui oleh " + (latest.updated_by || "tim") + " (v" + latest.version + "). Klik Muat Ulang sebelum menyimpan.", "info");
        }
        if (showLogs) {
          void loadLogs(current.projectId);
        }
      }

      if (!current) {
        const keys = Object.keys(localStorage);
        for (let i = 0; i < keys.length; i++) {
          const val = localStorage.getItem(keys[i]);
          if (val && val.startsWith('server-')) {
            const orphanId = Number(val.replace('server-', ''));
            if (orphanId && !items.some((p) => p.id === orphanId)) {
              await purgeLocalServerProject(orphanId);
              setActiveDraftId(builder, createNewDraftId());
              window.location.reload();
              return;
            }
          }
        }
      }
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (status === 401) {
        navigate('/login', { replace: true });
      }
    }
  }, [builder, navigate, showLogs, loadLogs]);

  useEffect(() => {
    void refreshList();
    const onSync = () => {
      setMeta(getActiveServerMeta(builder));
      void refreshList();
    };
    window.addEventListener('verita-server-projects-changed', onSync);
    window.addEventListener('focus', onSync);
    return () => {
      window.removeEventListener('verita-server-projects-changed', onSync);
      window.removeEventListener('focus', onSync);
    };
  }, [builder, refreshList]);

  useEffect(() => {
    if (showLogs && meta) {
      void loadLogs(meta.projectId);
    }
  }, [showLogs, meta, loadLogs]);

  useEffect(() => {
    let cancelled = false;
    const activity = describeCurrentActivity(pathname, search);

    const beat = async () => {
      try {
        const list = await sendPresenceHeartbeat({
          projectId: meta ? meta.projectId : null,
          projectName: meta ? meta.proyek : '',
          activity,
        });
        if (!cancelled) {
          setOnlineUsers(list);
        }
        await refreshList();
      } catch {
        // Abaikan gangguan jaringan sementara
      }
    };

    void beat();
    const timer = window.setInterval(() => {
      void beat();
    }, 12000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [pathname, search, meta, refreshList]);

  async function handleSelectProject(projectIdStr: string) {
    const id = Number(projectIdStr);
    if (!id) return;
    setBusy(true);
    try {
      const loaded = await pullProjectFromServer(builder, id);
      setMeta(loaded);
      showToast('Proyek "' + loaded.proyek + '" dimuat (v' + loaded.version + ')', 'success');
      window.location.reload();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memuat proyek';
      showToast(msg, 'error');
    } finally {
      setBusy(false);
    }
  }

  function handleCreateProject() {
    setShowCreateModal(true);
  }

  async function submitCreateProject(namaLop: string) {
    setBusy(true);
    try {
      const created = await createProject({ proyek: namaLop, lokasi: namaLop });
      const loaded = await pullProjectFromServer(builder, created.id);
      setMeta(loaded);
      await refreshList();
      setShowCreateModal(false);
      showToast('Proyek baru dibuat di server', 'success');
      window.location.reload();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal membuat proyek';
      showToast(msg, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handlePullLatest() {
    if (!meta) return;
    setBusy(true);
    try {
      const loaded = await pullProjectFromServer(builder, meta.projectId);
      setMeta(loaded);
      showToast('Data terbaru dimuat (v' + loaded.version + ')', 'success');
      window.location.reload();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memuat ulang';
      showToast(msg, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveServer() {
    if (!meta) {
      showToast('Pilih atau buat proyek server terlebih dahulu', 'error');
      return;
    }
    setBusy(true);
    try {
      const updated = await pushProjectToServer(builder, meta);
      setMeta(updated);
      await refreshList();
      window.dispatchEvent(new Event('verita-server-projects-changed'));
      showToast('Tersimpan ke server (v' + updated.version + ')', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyimpan ke server';
      showToast(msg, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleLogout() {
    await sendPresenceLeave();
    clearAuthSession();
    navigate('/login', { replace: true });
  }

  const renderAutoStatus = () => {
    if (syncStatus.state === 'saving' || busy) {
      return <span className="px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 font-medium text-xs">Menyimpan otomatis...</span>;
    }
    if (syncStatus.state === 'pending') {
      return <span className="px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 font-medium text-xs">Menunggu simpan...</span>;
    }
    if (syncStatus.state === 'error') {
      return (
        <span
          title={syncStatus.errorMessage}
          className="px-2.5 py-1 rounded-full bg-red-50 text-red-700 font-medium text-xs"
        >
          Gagal auto-save (klik Simpan)
        </span>
      );
    }
    return <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 font-medium text-xs">Auto-Save Aktif</span>;
  };

  return (
    <div className="spb-bar mb-4 p-3 rounded-xl border border-slate-200 bg-white/90 shadow-sm flex flex-col gap-2 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="spb-label font-semibold text-slate-700">Proyek Server:</span>
          <select
            value={meta ? String(meta.projectId) : ''}
            onChange={(e) => void handleSelectProject(e.target.value)}
            disabled={busy}
            className="spb-select px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-800 max-w-xs"
          >
            <option value="">-- Pilih Proyek --</option>
            {projects.map((p) => (
              <option key={p.id} value={String(p.id)}>
                #{p.id} - {p.proyek} (v{p.version})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => void handleCreateProject()}
            disabled={busy}
            className="spb-btn px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-100 text-slate-700 font-medium"
          >
            + Baru
          </button>

          {meta && (
            <>
              <button
                type="button"
                onClick={() => void handlePullLatest()}
                disabled={busy}
                className="spb-btn px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-100 text-slate-700 font-medium"
              >
                Muat Ulang
              </button>
              <button
                type="button"
                onClick={() => void handleSaveServer()}
                disabled={busy || syncStatus.state === 'saving'}
                className="px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold disabled:opacity-60"
              >
                Simpan Sekarang
              </button>
              {renderAutoStatus()}
              <button
                type="button"
                onClick={() => setShowLogs((v) => !v)}
                className="spb-btn px-2.5 py-1 rounded-lg border border-slate-300 hover:bg-slate-100 text-xs text-slate-700 font-medium"
              >
                {showLogs ? 'Tutup Riwayat' : 'Riwayat (v' + meta.version + ')'}
              </button>
              {(() => {
                const latest = projects.find((p) => p.id === meta.projectId);
                const by = (latest && latest.updated_by) || meta.updated_by || "-";
                const at = latest && latest.updated_at ? " • " + formatLogTime(latest.updated_at) : "";
                return (
                  <span className="spb-muted text-xs text-slate-500" title="Terakhir disimpan ke server">
                    Terakhir disimpan: <strong>{by}</strong>{at}
                  </span>
                );
              })()}
            </>
          )}
        </div>

        <div className="flex items-center gap-2">
          {user && (
            <span className="spb-label text-xs text-slate-600 font-medium">
              {user.nama_lengkap} ({user.role})
            </span>
          )}
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="spb-btn px-2.5 py-1 rounded-lg border border-slate-300 hover:bg-slate-100 text-xs text-slate-600"
          >
            Keluar
          </button>
        </div>
      </div>

      {showLogs && meta && (
        <div className="spb-log-box p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs max-h-48 overflow-y-auto">
          <div className="flex items-center justify-between mb-1.5">
            <strong className="text-slate-700">Riwayat Perubahan — #{meta.projectId} {meta.proyek}</strong>
            <button
              type="button"
              onClick={() => void loadLogs(meta.projectId)}
              className="text-blue-600 hover:underline"
            >
              Segarkan
            </button>
          </div>
          {logs.length === 0 ? (
            <p className="text-slate-500">Belum ada catatan perubahan.</p>
          ) : (
            <ul className="space-y-1">
              {logs.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 text-slate-700 border-b border-slate-100 pb-1">
                  <span>
                    {item.version ? <strong className="text-slate-900">v{item.version}</strong> : <span className="text-slate-400">•</span>}{' '}
                    <strong>{item.user_name}</strong> — {item.action}
                  </span>
                  <span className="text-slate-400">{formatLogTime(item.created_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {onlineUsers.length > 0 && (
        <div className="spb-divider pt-2 border-t border-slate-100 flex flex-wrap items-center gap-2 text-xs">
          <span className="spb-label font-semibold text-slate-600">
            Sedang Online ({onlineUsers.length}):
          </span>
          {onlineUsers.map((member) => {
            const isSelf = user && member.userId === user.id;
            const projLabel = member.projectId ? ' • #' + member.projectId + ' ' + member.projectName : '';
            return (
              <span
                key={member.userId}
                className="spb-online-pill inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-900"
              >
                <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" />
                <strong>{member.nama_lengkap}{isSelf ? ' (Anda)' : ''}</strong>
                <span className="text-emerald-700">
                  — {member.activity}{projLabel}
                </span>
              </span>
            );
          })}
        </div>
      )}
      <NewProjectModal
        open={showCreateModal}
        busy={busy}
        onClose={() => setShowCreateModal(false)}
        onSubmit={submitCreateProject}
      />
    </div>
  );
}
