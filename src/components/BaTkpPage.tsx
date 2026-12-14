import PdfHeader from './PdfHeader';
import DualSignBlock, { type SignParty } from './DualSignBlock';
import { DEFAULT_EXPORT_OPTIONS, type ExportOptions } from './ExportOptions';
import type { ProjectData } from '../types/evidence';
import '../assets/style_Evidence.css';
import '../assets/style_BeritaAcara.css';

interface BaTkpPageProps {
  docTitle: string;
  project: ProjectData;
  openingText: string;
  bodyText: string;
  closingText: string;
  tanggalISO: string;
  kota: string;
  leftParty: SignParty;
  rightParty: SignParty;
  tableAPreview: string | null;
  tableBPreview: string | null;
  options?: ExportOptions;
}

export default function BaTkpPage({
  docTitle,
  project,
  openingText,
  bodyText,
  closingText,
  tanggalISO,
  kota,
  leftParty,
  rightParty,
  tableAPreview,
  tableBPreview,
  options = DEFAULT_EXPORT_OPTIONS,
}: BaTkpPageProps) {
  return (
    <div className="pdf-page pdf-ba-page">
      <PdfHeader showLogos={options.showLogos} logoSize={options.logoSize} />

      <h1 className="pdf-title">{docTitle}</h1>

      <div className="pdf-info-table">
        <div className="pdf-info-row">
          <span className="pdf-info-label">PROYEK</span>
          <span>: {project.proyek}</span>
        </div>
        <div className="pdf-info-row">
          <span className="pdf-info-label">KONTRAK</span>
          <span>: {project.kontrak}</span>
        </div>
        <div className="pdf-info-row">
          <span className="pdf-info-label">SP</span>
          <span>: {project.suratPesanan}</span>
        </div>
        <div className="pdf-info-row">
          <span className="pdf-info-label">DISTRICT</span>
          <span>: {project.district}</span>
        </div>
        <div className="pdf-info-row">
          <span className="pdf-info-label">LOKASI</span>
          <span>: {project.lokasi}</span>
        </div>
        <div className="pdf-info-row">
          <span className="pdf-info-label">PELAKSANA</span>
          <span>: {project.pelaksana}</span>
        </div>
      </div>

      <p className="pdf-ba-paragraph" style={{ whiteSpace: 'pre-line' }}>
        {openingText}
      </p>

      <p className="pdf-ba-paragraph" style={{ whiteSpace: 'pre-line' }}>
        {bodyText}
      </p>

      <div className="pdf-ba-paragraph" style={{ paddingLeft: 24, marginTop: 4, marginBottom: 14 }}>
        <div style={{ marginBottom: 6 }}>A. Rekapitulasi Nilai Pekerjaan</div>
        {tableAPreview && (
          <div style={{ margin: '6px 0 12px' }}>
            <img
              src={tableAPreview}
              alt="Tabel A - Rekapitulasi Nilai Pekerjaan"
              data-evidence-id="batkp-table-a"
              style={{ display: 'block', maxWidth: '100%', maxHeight: '60mm', objectFit: 'contain' }}
            />
          </div>
        )}

        <div>B. Tambah Kurang Volume Material</div>
        {tableBPreview && (
          <div style={{ margin: '6px 0 6px' }}>
            <img
              src={tableBPreview}
              alt="Tabel B - Volume Material Pekerjaan"
              data-evidence-id="batkp-table-b"
              style={{ display: 'block', maxWidth: '100%', maxHeight: '60mm', objectFit: 'contain' }}
            />
          </div>
        )}
      </div>

      <p className="pdf-ba-paragraph">{closingText}</p>

      <DualSignBlock
        tanggalISO={tanggalISO}
        kota={kota}
        left={leftParty}
        right={rightParty}
      />

      {options.showPageNumber && <div className="pdf-page-number">Halaman 1</div>}
    </div>
  );
}
