import React, { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { builderFromPath, createNewDraftId, setActiveDraftId } from '../utils/draftStore';
import {
  clearAuthSession,
  createProject,
  getStoredUser,
  listProjects,
  OnlineMember,
  ProjectSummary,
  sendPresenceHeartbeat,
  sendPresenceLeave,
} from '../utils/apiClient';
import {
  getActiveServerMeta,
  pullProjectFromServer,
  purgeLocalServerProject,
  pushProjectToServer,
  ServerProjectMeta,
} from '../utils/serverSync';
import { showToast } from '../utils/uiFeedback';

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

export default function ServerProjectBar() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const builder = builderFromPath(pathname);
  const user = getStoredUser();

  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [meta, setMeta] = useState<ServerProjectMeta | null>(() => getActiveServerMeta(builder));
  const [onlineUsers, setOnlineUsers] = useState<OnlineMember[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setMeta(getActiveServerMeta(builder));
  }, [builder]);

  const refreshList = useCallback(async () => {
    try {
      const items = await listProjects();
      setProjects(items);
      const current = getActiveServerMeta(builder);

      if (current && !items.some((p) => p.id === current.projectId)) {
        await purgeLocalServerProject(current.projectId);
        setMeta(null);
        showToast('Proyek "' + current.proyek + '" telah dihapus dari server.', 'info');
        window.location.reload();
        return;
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
  }, [builder, navigate]);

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

  async function handleCreateProject() {
    const nama = window.prompt('Masukkan nama proyek baru di server:');
    if (!nama || !nama.trim()) return;
    setBusy(true);
    try {
      const created = await createProject({ proyek: nama.trim() });
      const loaded = await pullProjectFromServer(builder, created.id);
      setMeta(loaded);
      await refreshList();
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

  return (
    <div className="mb-4 p-3 rounded-xl border border-slate-200 bg-white/90 shadow-sm flex flex-col gap-2 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-slate-700">Proyek Server:</span>
          <select
            value={meta ? String(meta.projectId) : ''}
            onChange={(e) => void handleSelectProject(e.target.value)}
            disabled={busy}
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-800 max-w-xs"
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
            className="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-100 text-slate-700 font-medium"
          >
            + Baru
          </button>

          {meta && (
            <>
              <button
                type="button"
                onClick={() => void handlePullLatest()}
                disabled={busy}
                className="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-100 text-slate-700 font-medium"
              >
                Muat Ulang
              </button>
              <button
                type="button"
                onClick={() => void handleSaveServer()}
                disabled={busy}
                className="px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold disabled:opacity-60"
              >
                {busy ? 'Menyimpan...' : 'Simpan ke Server'}
              </button>
              <span className="text-xs text-slate-500">
                v{meta.version} • Update: {meta.updated_by || '-'}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2">
          {user && (
            <span className="text-xs text-slate-600 font-medium">
              {user.nama_lengkap} ({user.role})
            </span>
          )}
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="px-2.5 py-1 rounded-lg border border-slate-300 hover:bg-slate-100 text-xs text-slate-600"
          >
            Keluar
          </button>
        </div>
      </div>

      {onlineUsers.length > 0 && (
        <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-slate-600">
            Sedang Online ({onlineUsers.length}):
          </span>
          {onlineUsers.map((member) => {
            const isSelf = user && member.userId === user.id;
            const projLabel = member.projectId ? ' • #' + member.projectId + ' ' + member.projectName : '';
            return (
              <span
                key={member.userId}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-900"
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
    </div>
  );
}
