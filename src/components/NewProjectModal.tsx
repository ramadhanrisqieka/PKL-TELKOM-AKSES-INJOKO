import { useEffect, useState } from 'react';

interface NewProjectModalProps {
  open: boolean;
  busy?: boolean;
  onClose: () => void;
  onSubmit: (namaLop: string) => void | Promise<void>;
}

/** Dialog web untuk membuat proyek server baru dari input Nama LOP. */
export default function NewProjectModal({ open, busy = false, onClose, onSubmit }: NewProjectModalProps) {
  const [namaLop, setNamaLop] = useState('');

  useEffect(() => {
    if (open) setNamaLop('');
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onClose]);

  if (!open) return null;

  const trimmed = namaLop.trim();

  return (
    <div
      className="verita-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-project-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <form
        className="verita-modal-card"
        onSubmit={(e) => {
          e.preventDefault();
          if (!trimmed || busy) return;
          void onSubmit(trimmed);
        }}
      >
        <h3 id="new-project-modal-title" className="verita-modal-title">
          Buat Proyek Baru
        </h3>
        <p className="verita-modal-desc">
          Masukkan Nama LOP. Nama LOP otomatis mengisi kolom Proyek dan Lokasi.
        </p>
        <input
          type="text"
          className="verita-modal-input"
          placeholder="Contoh: LOP-XXX / Nama lokasi..."
          value={namaLop}
          onChange={(e) => setNamaLop(e.target.value)}
          disabled={busy}
          autoFocus
        />
        <div className="verita-modal-actions">
          <button type="button" className="verita-modal-cancel" onClick={onClose} disabled={busy}>
            Batal
          </button>
          <button type="submit" className="verita-modal-submit" disabled={!trimmed || busy}>
            {busy ? 'Menyimpan...' : 'Buat Proyek'}
          </button>
        </div>
      </form>
    </div>
  );
}
