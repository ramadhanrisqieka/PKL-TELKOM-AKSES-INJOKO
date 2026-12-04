import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { builderFromPath } from '../utils/draftStore';
import {
  clearAuthSession,
  createProject,
  getStoredUser,
  listProjects,
  ProjectSummary,
} from '../utils/apiClient';
import {
  getActiveServerMeta,
  pullProjectFromServer,
  pushProjectToServer,
  ServerProjectMeta,
} from '../utils/serverSync';
import { showToast } from '../utils/uiFeedback';

export default function ServerProjectBar() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const builder = builderFromPath(pathname);
  const user = getStoredUser();

  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [meta, setMeta] = useState<ServerProjectMeta | null>(() => getActiveServerMeta(builder));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setMeta(getActiveServerMeta(builder));
  }, [builder]);

  async function refreshList() {
    try {
      const items = await listProjects();
      setProjects(items);
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (status === 401) {
        navigate('/login', { replace: true });
      }
    }
  }

  useEffect(() => {
    void refreshList();
  }, []);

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
    if (!nama) return;
    if (!nama.trim()) return;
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
      showToast('Tersimpan ke server (v' + updated.version + ')', 'success');
    } catch (err) {
      const status = (err as { status?: number }).status;
      const msg = err instanceof Error ? err.message : 'Gagal menyimpan ke server';
      if (status === 409) {
        showToast(msg, 'error');
      } else {
        showToast(msg, 'error');
      }
    } finally {
      setBusy(false);
    }
  }

  function handleLogout() {
    clearAuthSession();
    navigate('/login', { replace: true });
  }

  return (
    <div className="mb-4 p-3 rounded-xl border border-slate-200 bg-white/90 shadow-sm flex flex-wrap items-center justify-between gap-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-slate-700">Proyek Server:</span>
        <select
          value={meta ? String(meta.projectId) : ''}
          onChange={(e) => void handleSelectProject(e.target.value)}
          disabled={busy}
          className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-800 max-w-xs"
        >
          <option value="">-- Pilih Proyek ({builder.toUpperCase()}) --</option>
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
          onClick={handleLogout}
          className="px-2.5 py-1 rounded-lg border border-slate-300 hover:bg-slate-100 text-xs text-slate-600"
        >
          Keluar
        </button>
      </div>
    </div>
  );
}
