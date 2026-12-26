import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import '../assets/vars_Welcome.css';
import {
  clearBuilderDraft,
  getBuilderDraftSummaries,
  setActiveDraftId,
  type BuilderDraftSummary,
  type BuilderKey,
} from '../utils/draftStore';
import {
  createProject,
  deleteProject,
  listProjects,
  type ProjectSummary,
} from '../utils/apiClient';
import {
  pullProjectFromServer,
  purgeLocalServerProject,
} from '../utils/serverSync';
import { clearSharedProject } from '../utils/projectStore';
import { clearBundle } from '../utils/pdfBundle';
import { showToast } from '../utils/uiFeedback';
import NewProjectModal from '../components/NewProjectModal';

const quickActions = [
  {
    badge: 'LACT',
    title: 'Tools LACT',
    desc: 'Susun Cover, Daftar Isi, BOQ, 12 Lampiran Evidence, OPM, OTDR, Mancore & KML.',
    href: '/lact?mode=cover',
  },
  {
    badge: 'BAUT',
    title: 'Tools BAUT',
    desc: 'Buat Berita Acara Uji Terima lengkap dengan import NDE, BA Tambah Kurang & BA ABD.',
    href: '/baut?mode=cover',
  },
  {
    badge: 'Utility',
    title: 'Kompres Foto',
    desc: 'Perkecil ukuran foto beresolusi besar di browser tanpa menghilangkan watermark koordinat.',
    href: '/kompres-foto',
  },
];

const formatServerTime = (iso: string) => {
  if (!iso) return '-';
  const normalized = iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z';
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const Welcome: React.FC = () => {
  const navigate = useNavigate();
  const [serverProjects, setServerProjects] = useState<ProjectSummary[]>([]);
  const [localDrafts, setLocalDrafts] = useState<BuilderDraftSummary[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);

  const loadAll = useCallback(async () => {
    setLoadingProjects(true);
    try {
      const [projects, drafts] = await Promise.all([
        listProjects(),
        getBuilderDraftSummaries(),
      ]);
      setServerProjects(projects);
      setLocalDrafts(drafts.filter((d) => d.hasDraft && !d.draftId.startsWith('server-')));
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (status === 401) {
        navigate('/login', { replace: true });
        return;
      }
      console.warn('[Welcome] Gagal memuat proyek server:', err);
    } finally {
      setLoadingProjects(false);
    }
  }, [navigate]);

  useEffect(() => {
    void loadAll();
    const onSync = () => void loadAll();
    window.addEventListener('verita-server-projects-changed', onSync);
    return () => window.removeEventListener('verita-server-projects-changed', onSync);
  }, [loadAll]);

  const handleCreateServerProject = () => {
    setShowCreateModal(true);
  };

  const submitCreateServerProject = async (namaLop: string) => {
    setBusyId(-1);
    try {
      const created = await createProject({ proyek: namaLop, lokasi: namaLop });
      await pullProjectFromServer('lact', created.id);
      window.dispatchEvent(new Event('verita-server-projects-changed'));
      setShowCreateModal(false);
      showToast('Proyek "' + created.proyek + '" berhasil dibuat.', 'success');
      navigate('/lact?mode=cover');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal membuat proyek';
      showToast(msg, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenServerProject = async (builder: BuilderKey, project: ProjectSummary) => {
    setBusyId(project.id);
    try {
      await pullProjectFromServer(builder, project.id);
      showToast('Proyek "' + project.proyek + '" dimuat dari server.', 'success');
      navigate(builder === 'baut' ? '/baut?mode=cover' : '/lact?mode=cover');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memuat proyek dari server';
      showToast(msg, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteServerProject = async (project: ProjectSummary) => {
    const ok = window.confirm(
      'Hapus permanen proyek "#' +
        project.id +
        ' - ' +
        project.proyek +
        '" beserta seluruh foto dan dokumennya dari server? Tindakan ini tidak bisa dibatalkan.'
    );
    if (!ok) return;
    setBusyId(project.id);
    try {
      await deleteProject(project.id);
      clearSharedProject('lact', 'server-' + project.id);
      clearSharedProject('baut', 'server-' + project.id);
      clearBundle('lact-builder', 'server-' + project.id);
      clearBundle('baut-builder', 'server-' + project.id);
      await purgeLocalServerProject(project.id);
      await loadAll();
      window.dispatchEvent(new Event('verita-server-projects-changed'));
      showToast('Proyek "' + project.proyek + '" berhasil dihapus dari server.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menghapus proyek dari server';
      showToast(msg, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteLocalDraft = async (builder: BuilderKey, draftId: string) => {
    if (!window.confirm('Hapus draft lokal ini dari browser?')) return;
    clearSharedProject(builder, draftId);
    clearBundle(builder + '-builder', draftId);
    await clearBuilderDraft(builder, draftId);
    await loadAll();
    showToast('Draft lokal dihapus.', 'success');
  };

  return (
    <>
      <div className="lw-wrapper">
        <div className="lw-bg-grid" aria-hidden="true" />
        <div className="lw-bg-glow" aria-hidden="true" />

        <div className="lw-hero">
          <div className="lw-pill lw-reveal lw-d1">
            <span className="lw-pill-dot" />
            <span>Telkom Akses • Internal Document Tools</span>
          </div>

          <div className="lw-verita-hero lw-reveal lw-d2">
            <img
              src={`${import.meta.env.BASE_URL}verita-icon.svg`}
              alt="Logo Verita"
              className="lw-verita-icon"
            />
            <div className="lw-verita-text">
              <span className="lw-verita-name">Verita</span>
              <span className="lw-verita-sub">Evidence &amp; Document Builder</span>
            </div>
          </div>

          <h1 className="lw-title lw-reveal lw-d3"><span className="verita-blur-mask">
            Susun Dokumen LACT &amp; BAUT <br />
            <span className="lw-title-accent">Lebih Cepat &amp; Terstruktur.</span>
          </span></h1>

          <p className="lw-desc lw-reveal lw-d4"><span className="verita-mask-line"><span className="verita-blur-mask delay-1">
            Seluruh proyek tersinkronisasi otomatis ke server kantor sehingga tim dapat
            melanjutkan pekerjaan dari laptop mana saja.
          </span></span></p>

          <div className="lw-cta-group lw-reveal lw-d5">
            <button
              type="button"
              className="lw-btn lw-btn-primary"
              onClick={() => navigate('/lact?mode=cover')}
            >
              Mulai Tools LACT <span className="lw-arrow">→</span>
            </button>
            <button
              type="button"
              className="lw-btn lw-btn-secondary"
              onClick={() => navigate('/baut?mode=cover')}
            >
              Buka Tools BAUT
            </button>
          </div>
        </div>

        <div style={{ width: '100%', maxWidth: 960, marginBottom: 24 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
              marginBottom: 12,
            }}
          >
            <strong style={{ fontSize: 15 }}>
              Proyek Tersimpan di Server ({serverProjects.length})
            </strong>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="lw-btn lw-btn-secondary"
                style={{ padding: '6px 12px', fontSize: 13 }}
                disabled={loadingProjects}
                onClick={() => void loadAll()}
              >
                {loadingProjects ? 'Memuat...' : 'Segarkan Daftar'}
              </button>
              <button
                type="button"
                className="lw-btn lw-btn-primary"
                style={{ padding: '6px 14px', fontSize: 13 }}
                disabled={busyId !== null}
                onClick={() => void handleCreateServerProject()}
              >
                + Proyek Server Baru
              </button>
            </div>
          </div>

          {serverProjects.length === 0 && !loadingProjects ? (
            <div className="lw-card" style={{ cursor: 'default', textAlign: 'center', padding: 24 }}>
              <p className="lw-card-desc">
                Belum ada proyek di server. Klik <strong>+ Proyek Server Baru</strong> untuk memulai.
              </p>
            </div>
          ) : (
            <div className="lw-cards lw-reveal lw-d6">
              {serverProjects.map((p) => {
                const isBusy = busyId === p.id;
                const metaInfo = [
                  p.district ? 'District ' + p.district : null,
                  p.lokasi ? p.lokasi : null,
                  'Update: ' + (p.updated_by || '-'),
                  formatServerTime(p.updated_at),
                ]
                  .filter(Boolean)
                  .join(' • ');

                return (
                  <div key={p.id} className="lw-card" style={{ cursor: 'default' }}>
                    <div className="lw-card-top">
                      <span className="lw-card-badge">
                        #{p.id} • Server v{p.version}
                      </span>
                      <span className="lw-card-arrow">☁</span>
                    </div>
                    <h3 className="lw-card-title">{p.proyek}</h3>
                    <p className="lw-card-desc">{metaInfo}</p>
                    <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="lw-btn lw-btn-primary"
                        style={{ padding: '8px 12px', fontSize: 13 }}
                        disabled={isBusy}
                        onClick={() => void handleOpenServerProject('lact', p)}
                      >
                        {isBusy ? 'Memuat...' : 'Edit LACT'}
                      </button>
                      <button
                        type="button"
                        className="lw-btn lw-btn-secondary"
                        style={{ padding: '8px 12px', fontSize: 13 }}
                        disabled={isBusy}
                        onClick={() => void handleOpenServerProject('baut', p)}
                      >
                        Edit BAUT
                      </button>
                      <button
                        type="button"
                        className="lw-btn lw-btn-secondary"
                        style={{ padding: '8px 12px', fontSize: 13, color: '#dc2626' }}
                        disabled={isBusy}
                        onClick={() => void handleDeleteServerProject(p)}
                      >
                        Hapus Proyek
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {localDrafts.length > 0 && (
          <div style={{ width: '100%', maxWidth: 960, marginBottom: 20 }}>
            <div style={{ marginBottom: 10 }}>
              <strong style={{ fontSize: 14, color: '#64748b' }}>
                Draft Lokal Browser ({localDrafts.length})
              </strong>
            </div>
            <div className="lw-cards">
              {localDrafts.map((d) => {
                const label = d.builder.toUpperCase();
                return (
                  <div key={d.builder + ':' + d.draftId} className="lw-card" style={{ cursor: 'default' }}>
                    <div className="lw-card-top">
                      <span className="lw-card-badge">Lokal {label}</span>
                    </div>
                    <h3 className="lw-card-title">{d.projectName || 'Draft ' + label}</h3>
                    <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                      <button
                        type="button"
                        className="lw-btn lw-btn-secondary"
                        style={{ padding: '6px 12px', fontSize: 12 }}
                        onClick={() => {
                          setActiveDraftId(d.builder, d.draftId);
                          navigate(d.builder === 'baut' ? '/baut?mode=cover' : '/lact?mode=cover');
                        }}
                      >
                        Buka
                      </button>
                      <button
                        type="button"
                        className="lw-btn lw-btn-secondary"
                        style={{ padding: '6px 12px', fontSize: 12 }}
                        onClick={() => void handleDeleteLocalDraft(d.builder, d.draftId)}
                      >
                        Hapus Lokal
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="lw-cards lw-reveal lw-d6">
          {quickActions.map((item) => (
            <div
              key={item.title}
              role="button"
              tabIndex={0}
              className="lw-card"
              onClick={() => navigate(item.href)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  navigate(item.href);
                }
              }}
            >
              <div className="lw-card-top">
                <span className="lw-card-badge">{item.badge}</span>
                <span className="lw-card-arrow">↗</span>
              </div>
              <h3 className="lw-card-title">{item.title}</h3>
              <p className="lw-card-desc">{item.desc}</p>
            </div>
          ))}
        </div>
      </div>

      <NewProjectModal
        open={showCreateModal}
        busy={busyId === -1}
        onClose={() => setShowCreateModal(false)}
        onSubmit={submitCreateServerProject}
      />
    </>
  );
};

export default Welcome;
