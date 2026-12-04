import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import MainLayout from '../components/MainLayout';
import '../assets/vars_Welcome.css';
import {
  clearBuilderDraft,
  createNewDraftId,
  getBuilderDraftSummaries,
  setActiveDraftId,
  type BuilderDraftSummary,
  type BuilderKey,
} from '../utils/draftStore';
import { clearSharedProject } from '../utils/projectStore';
import { clearBundle } from '../utils/pdfBundle';
import { showToast } from '../utils/uiFeedback';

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
    href: '/lact?mode=compress',
  },
];

const formatDraftTime = (ts: number) => {
  if (!ts) return 'Tersimpan di browser';
  return new Date(ts).toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const Welcome: React.FC = () => {
  const navigate = useNavigate();
  const [drafts, setDrafts] = useState<BuilderDraftSummary[]>([]);

  const loadDrafts = useCallback(async () => {
    try {
      const list = await getBuilderDraftSummaries();
      setDrafts(list.filter((d) => d.hasDraft));
    } catch (err) {
      console.warn('[Welcome] Gagal memuat ringkasan draft:', err);
    }
  }, []);

  useEffect(() => {
    void loadDrafts();
  }, [loadDrafts]);

  const handleDeleteDraft = async (builder: BuilderKey, draftId: string) => {
    const label = builder.toUpperCase();
    if (!window.confirm(`Hapus draft ${label} ini dari browser?`)) return;
    clearSharedProject(builder, draftId);
    clearBundle(`${builder}-builder`, draftId);
    await clearBuilderDraft(builder, draftId);
    await loadDrafts();
    showToast(`Draft ${label} berhasil dihapus.`, 'success');
  };

  const handleOpenDraft = (builder: BuilderKey, draftId: string) => {
    setActiveDraftId(builder, draftId);
    navigate(builder === 'baut' ? '/baut?mode=cover' : '/lact?mode=cover');
  };

  const handleCreateNewDraft = (builder: BuilderKey) => {
    setActiveDraftId(builder, createNewDraftId());
    navigate(builder === 'baut' ? '/baut?mode=cover' : '/lact?mode=cover');
  };

  return (
    <MainLayout activeMenu="welcome" pageTitle="Welcome">
      <div className="lw-wrapper">
        {/* Latar grid tipis + radial glow ala Linear versi terang */}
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

          <h1 className="lw-title lw-reveal lw-d3">
            Susun Dokumen LACT &amp; BAUT <br />
            <span className="lw-title-accent">Lebih Cepat &amp; Terstruktur.</span>
          </h1>

          <p className="lw-desc lw-reveal lw-d4">
            Isi data proyek, unggah foto di setiap template evidence, lalu gabungkan dan unduh
            hasilnya sebagai satu paket PDF terkompresi langsung dari browser.
          </p>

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

        {drafts.length > 0 && (
          <div style={{ width: '100%', maxWidth: 960, marginBottom: 20 }}>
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
              <strong style={{ fontSize: 15 }}>Draft Tersimpan ({drafts.length})</strong>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="lw-btn lw-btn-secondary"
                  style={{ padding: '6px 12px', fontSize: 13 }}
                  onClick={() => handleCreateNewDraft('lact')}
                >
                  + Draft LACT Baru
                </button>
                <button
                  type="button"
                  className="lw-btn lw-btn-secondary"
                  style={{ padding: '6px 12px', fontSize: 13 }}
                  onClick={() => handleCreateNewDraft('baut')}
                >
                  + Draft BAUT Baru
                </button>
              </div>
            </div>
            <div className="lw-cards lw-reveal lw-d6">
              {drafts.map((d) => {
                const label = d.builder.toUpperCase();
                const title = d.projectName || d.lokasi || `Draft ${label} Tersimpan`;
                const meta = [
                  d.district ? `District ${d.district}` : null,
                  `${d.savedParts} bagian tersimpan`,
                  formatDraftTime(d.updatedAt),
                ]
                  .filter(Boolean)
                  .join(' • ');

                return (
                  <div key={`${d.builder}:${d.draftId}`} className="lw-card" style={{ cursor: 'default' }}>
                    <div className="lw-card-top">
                      <span className="lw-card-badge">
                        Draft {label}
                        {d.isActive ? ' • Aktif' : ''}
                      </span>
                      <span className="lw-card-arrow">↺</span>
                    </div>
                    <h3 className="lw-card-title">{title}</h3>
                    <p className="lw-card-desc">{meta}</p>
                    <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="lw-btn lw-btn-primary"
                        style={{ padding: '8px 14px', fontSize: 13 }}
                        onClick={() => handleOpenDraft(d.builder, d.draftId)}
                      >
                        Lanjutkan Edit <span className="lw-arrow">→</span>
                      </button>
                      <button
                        type="button"
                        className="lw-btn lw-btn-secondary"
                        style={{ padding: '8px 14px', fontSize: 13 }}
                        onClick={() => void handleDeleteDraft(d.builder, d.draftId)}
                      >
                        Hapus Draft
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
    </MainLayout>
  );
};

export default Welcome;
