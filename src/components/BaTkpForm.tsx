import { useState, type ReactNode } from 'react';
import MainLayout from './MainLayout';
import BaTkpPage from './BaTkpPage';
import ExportOptionsPanel, {
  DEFAULT_EXPORT_OPTIONS,
  QUALITY_PRESETS,
  buildPdfFileName,
  type ExportOptions,
} from './ExportOptions';
import DistrictSelect from './DistrictSelect';
import DualSignFields from './DualSignFields';
import { type SignParty } from './DualSignBlock';
import { compressImage } from '../utils/imageCompress';
import { generatePdfFromElement } from '../utils/pdfFromElement';
import { focusAndShake, showToast } from '../utils/uiFeedback';
import { useSharedProject } from '../utils/projectStore';
import { useDraftState } from '../utils/draftStore';
import { useSharedSigner } from '../utils/signerStore';
import { useFileDrop } from '../utils/useFileDrop';
import { formatTanggalKata, parseDateLocal } from '../utils/terbilang';
import type { ProjectData } from '../types/evidence';
import '../assets/style_Evidence.css';
import '../assets/style_BeritaAcara.css';

interface BaTkpFormProps {
  docTitle: string;
  pageTitle: string;
  activeMenu: string;
  topSlot?: ReactNode;
}

const emptyProject: ProjectData = {
  proyek: '',
  kontrak: '',
  suratPesanan: '',
  district: '',
  lokasi: '',
  pelaksana: '',
};

const DEFAULT_HEADING = 'BERITA ACARA KRONOLOGIS TAMBAH KURANG PEKERJAAN';
const DEFAULT_BODY =
  'Dalam hal ini bertindak untuk dan atas nama PT. Telkom Infrastruktur Indonesia, telah melaksanakan pemeriksaan dan evaluasi terhadap kondisi nyata lapangan, atas kendala/permasalahan pelaksanaan pekerjaan sebagai berikut.';
const DEFAULT_CLOSING = 'Demikian Berita Acara ini dibuat untuk dipergunakan seperlunya.';

function buildOpeningText(project: ProjectData, tanggalISO: string): string {
  const tgl = parseDateLocal(tanggalISO);
  const kata = tgl
    ? formatTanggalKata(tgl)
    : { hari: '…', tanggal: '…', bulan: '…', tahun: '…' };
  const district = project.district.trim() || '…';
  const proyek = project.proyek.trim() || '…';
  const kontrak = project.kontrak.trim() || '…';
  const pelaksana = project.pelaksana.trim() || 'PT. TELKOM AKSES';
  return `Pada hari ini ${kata.hari.toUpperCase()}, tanggal ${kata.tanggal.toUpperCase()} bulan ${kata.bulan.toUpperCase()} tahun ${kata.tahun.toUpperCase()}, bertempat di kantor TIF district ${district}. Telah dilakukan Kesepakatan Tambah Kurang Pekerjaan terhadap Kontrak Perjanjian ${proyek} Nomor ${kontrak} Antara PT. Telkom Infrastruktur Indonesia (TIF) dengan ${pelaksana} selanjutnya disebut MITRA dengan kesepakatan sebagai berikut:`;
}

export default function BaTkpForm({ docTitle, pageTitle, activeMenu, topSlot }: BaTkpFormProps) {
  const [project, setProject] = useSharedProject(emptyProject);
  const [signer, setSigner] = useSharedSigner(true);
  const [draft, setDraft] = useDraftState('ba-tkp', () => ({
    docHeading: DEFAULT_HEADING,
    openingText: '',
    bodyText: DEFAULT_BODY,
    closingText: DEFAULT_CLOSING,
    tableA: null as { file: File; preview: string } | null,
    tableB: null as { file: File; preview: string } | null,
  }));

  const { docHeading, openingText, bodyText, closingText, tableA, tableB } = draft;
  const resolvedOpening = openingText || buildOpeningText(project, signer.tanggalISO);

  const [mode, setMode] = useState<'form' | 'preview'>('form');
  const [isProcessing, setIsProcessing] = useState(false);
  const [exportOpts, setExportOpts] = useState<ExportOptions>(DEFAULT_EXPORT_OPTIONS);

  const handleProjectChange = (field: keyof ProjectData, value: string) =>
    setProject((prev) => ({ ...prev, [field]: value }));

  const patchLeft = (p: Partial<SignParty>) =>
    setSigner((prev) => ({ ...prev, leftParty: { ...prev.leftParty, ...p } }));

  const patchRight = (p: Partial<SignParty>) =>
    setSigner((prev) => ({
      ...prev,
      ...(p.nama !== undefined ? { nama: p.nama } : {}),
      ...(p.nik !== undefined ? { nik: p.nik } : {}),
      ...(p.jabatanBaris1 !== undefined ? { jabatanBaris1: p.jabatanBaris1 } : {}),
      ...(p.jabatanBaris2 !== undefined ? { jabatanBaris2: p.jabatanBaris2 } : {}),
      ...(p.signatureDataUrl !== undefined ? { signatureDataUrl: p.signatureDataUrl } : {}),
    }));

  const handleTableUpload = async (slot: 'tableA' | 'tableB', file: File | null) => {
    if (!file) return;
    try {
      const preview = await compressImage(file);
      setDraft((prev) => ({ ...prev, [slot]: { file, preview } }));
      showToast(`Gambar ${slot === 'tableA' ? 'Tabel A' : 'Tabel B'} berhasil diunggah.`, 'success');
    } catch (err) {
      console.error(err);
      showToast(`Gambar "${file.name}" tidak bisa dibuka. Pastikan formatnya JPG atau PNG.`, 'error');
    }
  };

  const dropA = useFileDrop((files) => void handleTableUpload('tableA', files[0] ?? null));
  const dropB = useFileDrop((files) => void handleTableUpload('tableB', files[0] ?? null));

  const handlePreview = () => {
    if (docHeading.trim() === '') {
      showToast('Mohon isi judul dokumen terlebih dahulu.', 'error');
      focusAndShake(document.getElementById('batkp-heading'));
      return;
    }
    if (Object.values(project).some((v) => v.trim() === '')) {
      showToast('Mohon lengkapi semua data proyek terlebih dahulu.', 'error');
      const emptyField = Array.from(
        document.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
          '#batkp-project-fields input, #batkp-project-fields select'
        )
      ).find((el) => el.value.trim() === '');
      focusAndShake(emptyField ?? null);
      return;
    }
    if (!signer.tanggalISO || signer.kota.trim() === '') {
      showToast('Mohon lengkapi Tanggal dan Kota untuk blok tanda tangan.', 'error');
      focusAndShake(document.getElementById(!signer.tanggalISO ? 'batkp-tanggal' : 'batkp-kota'));
      return;
    }
    if (signer.leftParty.nama.trim() === '' || signer.leftParty.nik.trim() === '' || signer.nama.trim() === '' || signer.nik.trim() === '') {
      showToast('Mohon isi Nama dan NIK kedua penandatangan.', 'error');
      return;
    }
    setMode('preview');
  };

  const handleDownload = async () => {
    setIsProcessing(true);
    try {
      const safeName = (project.lokasi || project.proyek || 'dokumen').trim().replace(/\s+/g, '_');
      const originals: Record<string, Blob> = {};
      if (tableA?.file instanceof Blob) originals['batkp-table-a'] = tableA.file;
      if (tableB?.file instanceof Blob) originals['batkp-table-b'] = tableB.file;
      await generatePdfFromElement(
        'pdf-batkp-content',
        buildPdfFileName(exportOpts, `${docTitle}_BAK_TKP_${safeName}`),
        originals,
        undefined,
        QUALITY_PRESETS[exportOpts.quality]
      );
      showToast(`BAK TKP ${docTitle} berhasil diunduh.`, 'success');
    } catch (err) {
      console.error(err);
      showToast('Gagal membuat PDF, coba lagi.', 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  if (mode === 'preview') {
    return (
      <MainLayout pageTitle={pageTitle} activeMenu={activeMenu}>
        <div className="evidence-preview-actions">
          <button className="evidence-btn-secondary" onClick={() => setMode('form')}>
            ← Kembali Edit
          </button>
          <button className="evidence-submit-btn" onClick={handleDownload} disabled={isProcessing}>
            {isProcessing ? 'Memproses...' : `Unduh BAK TKP ${docTitle} (PDF)`}
          </button>
        </div>

        <ExportOptionsPanel value={exportOpts} onChange={setExportOpts} />

        <div id="pdf-batkp-content">
          <BaTkpPage
            docTitle={docHeading}
            project={project}
            openingText={resolvedOpening}
            bodyText={bodyText}
            closingText={closingText}
            tanggalISO={signer.tanggalISO}
            kota={signer.kota}
            leftParty={signer.leftParty}
            rightParty={{
              nama: signer.nama,
              nik: signer.nik,
              jabatanBaris1: signer.jabatanBaris1,
              jabatanBaris2: signer.jabatanBaris2,
              signatureDataUrl: signer.signatureDataUrl,
            }}
            tableAPreview={tableA?.preview ?? null}
            tableBPreview={tableB?.preview ?? null}
            options={exportOpts}
          />
        </div>
      </MainLayout>
    );
  }

  return (
    <MainLayout pageTitle={pageTitle} activeMenu={activeMenu}>
      <div className="evidence-form">
        {topSlot}

        <div className="evidence-heading-field">
          <label htmlFor="batkp-heading">Judul Dokumen</label>
          <input
            id="batkp-heading"
            type="text"
            value={docHeading}
            onChange={(e) => setDraft((prev) => ({ ...prev, docHeading: e.target.value }))}
          />
        </div>

        <div className="evidence-form-fields" id="batkp-project-fields">
          <label>
            Proyek
            <input
              type="text"
              placeholder="Nama proyek..."
              value={project.proyek}
              onChange={(e) => handleProjectChange('proyek', e.target.value)}
            />
          </label>
          <label>
            Kontrak
            <input
              type="text"
              placeholder="Nomor & tanggal kontrak..."
              value={project.kontrak}
              onChange={(e) => handleProjectChange('kontrak', e.target.value)}
            />
          </label>
          <label>
            SP
            <input
              type="text"
              placeholder="Nomor & tanggal surat pesanan..."
              value={project.suratPesanan}
              onChange={(e) => handleProjectChange('suratPesanan', e.target.value)}
            />
          </label>
          <label>
            District
            <DistrictSelect value={project.district} onChange={(v) => handleProjectChange('district', v)} />
          </label>
          <label>
            Lokasi
            <input
              type="text"
              placeholder="Lokasi pekerjaan..."
              value={project.lokasi}
              onChange={(e) => handleProjectChange('lokasi', e.target.value)}
            />
          </label>
          <label>
            Pelaksana
            <input
              type="text"
              placeholder="Nama pelaksana..."
              value={project.pelaksana}
              onChange={(e) => handleProjectChange('pelaksana', e.target.value)}
            />
          </label>
        </div>

        <div className="evidence-heading-field">
          <label htmlFor="batkp-opening">Paragraf Pembuka BAK TKP</label>
          <textarea
            id="batkp-opening"
            rows={4}
            value={resolvedOpening}
            onChange={(e) => setDraft((prev) => ({ ...prev, openingText: e.target.value }))}
          />
          <div style={{ marginTop: 8 }}>
            <button
              type="button"
              className="evidence-btn-secondary"
              onClick={() => setDraft((prev) => ({ ...prev, openingText: buildOpeningText(project, signer.tanggalISO) }))}
            >
              Reset Teks TKP Otomatis
            </button>
          </div>
        </div>

        <div className="evidence-heading-field">
          <label htmlFor="batkp-body">Paragraf Isi &amp; Penutup</label>
          <textarea
            id="batkp-body"
            rows={3}
            value={bodyText}
            onChange={(e) => setDraft((prev) => ({ ...prev, bodyText: e.target.value }))}
          />
          <input
            type="text"
            style={{ marginTop: 8 }}
            value={closingText}
            onChange={(e) => setDraft((prev) => ({ ...prev, closingText: e.target.value }))}
          />
        </div>

        <div className="evidence-form-fields">
          <label>
            Tanggal Berita Acara
            <input
              id="batkp-tanggal"
              type="date"
              value={signer.tanggalISO}
              onChange={(e) => setSigner((prev) => ({ ...prev, tanggalISO: e.target.value }))}
            />
          </label>
          <label>
            Kota
            <input
              id="batkp-kota"
              type="text"
              placeholder="Mis. Mataram / Surabaya"
              value={signer.kota}
              onChange={(e) => setSigner((prev) => ({ ...prev, kota: e.target.value }))}
            />
          </label>
        </div>

        <DualSignFields
          idPrefix="batkp"
          left={signer.leftParty}
          right={{
            nama: signer.nama,
            nik: signer.nik,
            jabatanBaris1: signer.jabatanBaris1,
            jabatanBaris2: signer.jabatanBaris2,
            signatureDataUrl: signer.signatureDataUrl,
          }}
          onLeftChange={patchLeft}
          onRightChange={patchRight}
        />

        <div className="evidence-heading-field">
          <label>1. Tabel A (Rekapitulasi Nilai Pekerjaan)</label>
          <label
            htmlFor="batkp-table-a-input"
            className={`evidence-upload-box${dropA.isDragging ? ' dragging' : ''}`}
            {...dropA.dropProps}
          >
            <span className="evidence-upload-text">
              {tableA ? 'Klik untuk ganti gambar Tabel A' : 'Pilih atau seret gambar Tabel A (JPG/PNG)'}
            </span>
          </label>
          <input
            id="batkp-table-a-input"
            type="file"
            accept="image/*"
            className="evidence-upload-input"
            onChange={(e) => {
              void handleTableUpload('tableA', e.target.files?.[0] ?? null);
              e.target.value = '';
            }}
          />
          {tableA && (
            <div className="ba-sign-preview">
              <img src={tableA.preview} alt="Preview Tabel A" />
              <button
                type="button"
                className="ba-sign-remove"
                onClick={() => setDraft((prev) => ({ ...prev, tableA: null }))}
              >
                Hapus Gambar
              </button>
            </div>
          )}
        </div>

        <div className="evidence-heading-field">
          <label>2. Tabel B (Volume Material Pekerjaan)</label>
          <label
            htmlFor="batkp-table-b-input"
            className={`evidence-upload-box${dropB.isDragging ? ' dragging' : ''}`}
            {...dropB.dropProps}
          >
            <span className="evidence-upload-text">
              {tableB ? 'Klik untuk ganti gambar Tabel B' : 'Pilih atau seret gambar Tabel B (JPG/PNG)'}
            </span>
          </label>
          <input
            id="batkp-table-b-input"
            type="file"
            accept="image/*"
            className="evidence-upload-input"
            onChange={(e) => {
              void handleTableUpload('tableB', e.target.files?.[0] ?? null);
              e.target.value = '';
            }}
          />
          {tableB && (
            <div className="ba-sign-preview">
              <img src={tableB.preview} alt="Preview Tabel B" />
              <button
                type="button"
                className="ba-sign-remove"
                onClick={() => setDraft((prev) => ({ ...prev, tableB: null }))}
              >
                Hapus Gambar
              </button>
            </div>
          )}
        </div>

        <button className="evidence-submit-btn" onClick={handlePreview}>
          Lihat Preview
        </button>
      </div>
    </MainLayout>
  );
}
