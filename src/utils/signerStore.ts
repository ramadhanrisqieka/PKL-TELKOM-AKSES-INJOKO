/**
 * Data penandatangan & tanggal berita acara (Tanggal, Kota, Nama, NIK, Jabatan,
 * Tanda Tangan, serta Pihak Kiri untuk BAUT dualSign) yang DIPAKAI BERSAMA oleh
 * BeritaAcaraForm dan ExcelDocForm (BOQ, dll.).
 *
 * Disimpan otomatis di IndexedDB per builder (/lact vs /baut) lewat useDraftState.
 */
import {
  DEFAULT_LEFT_PARTY,
  DEFAULT_RIGHT_PARTY,
  type SignParty,
} from '../components/DualSignBlock';
import { useDraftState } from './draftStore';

export interface SharedSignerData {
  tanggalISO: string;
  kota: string;
  nama: string;
  nik: string;
  jabatanBaris1: string;
  jabatanBaris2: string;
  signatureDataUrl: string | null;
  leftParty: SignParty;
}

export function useSharedSigner(dualSign = false) {
  return useDraftState<SharedSignerData>('signer', () => ({
    tanggalISO: '',
    kota: '',
    nama: '',
    nik: '',
    jabatanBaris1: dualSign ? DEFAULT_RIGHT_PARTY.jabatanBaris1 : 'WASPANG',
    jabatanBaris2: dualSign ? DEFAULT_RIGHT_PARTY.jabatanBaris2 : 'PT. TELKOM AKSES',
    signatureDataUrl: null,
    leftParty: DEFAULT_LEFT_PARTY,
  }));
}
