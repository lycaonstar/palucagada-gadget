import { PackageCheck } from 'lucide-react';
import ScanQueuePage from '../components/ScanQueuePage';

const SCAN_MASUK_CONFIG = {
  storageKey: 'cees_scan_masuk_draft_v1',
  itemsField: 'items',
  dateField: 'tanggal',
  apiAction: 'masuk',
  expectedStatus: 'dicetak',
  statusLabel: 'DICETAK',
  syncTables: ['units'],
  notifyTables: ['units', 'inbound_logs'],
  title: 'Scan barang masuk',
  subtitle: 'Aktivasi stok unit ke status Aktif',
  scanHeading: 'Arahkan ke QR dus',
  scanDesc: 'Scan semua unit baru sebelum masuk etalase (atau ketik 6 digit IMEI jika QR rusak).',
  cameraBadgeText: 'Kamera Aktif · Scan QR Dus',
  cameraBadgeClass: 'text-emerald-300',
  queueTitle: 'Unit siap masuk stok',
  queueHint: 'Auto-save aktif · Aman jika keluar tab sebelum konfirmasi.',
  emptyText: 'Belum ada unit di daftar. Arahkan kamera ke stiker QR dus atau ketik 6 digit IMEI.',
  confirmLabel: 'Konfirmasi Masuk Stok',
  savingLabel: 'Menyimpan ke Stok...',
  resetSuccessText: 'Antrean scan barang masuk dikosongkan.',
  lastCardTitle: 'Hasil Scan Terakhir',
  lastStatusLabel: 'Status: Aktif',
  lastDotClass: 'bg-emerald-500',
  lastTextClass: 'text-emerald-300',
  lastActionText: 'Berhasil diaktifkan',
  lastDeltaLabel: 'Stok aktif',
  lastDeltaSign: '+',
  icon: PackageCheck,
  lookupNotFoundManual: (last6) =>
    `IMEI akhiran ${last6} tidak ditemukan. Cetak QR terlebih dahulu.`,
  lookupNotFoundQr: (kode) => `QR tidak dikenal (${kode}). Cetak QR terlebih dahulu.`,
  duplicateInQueueText: (unit, labelInput) =>
    `Unit ${unit.kode} (${labelInput}) sudah ada di daftar scan.`,
  wrongStatusText: (unit) =>
    unit.status === 'aktif'
      ? `Unit ${unit.kode} sudah berstatus AKTIF di stok.`
      : `Unit ${unit.kode} berstatus ${String(unit.status || '-').toUpperCase()}, tidak bisa masuk.`,
  scanSuccessText: (unit, isManual) =>
    `Berhasil scan${isManual ? ' (Manual IMEI)' : ''}: ${unit.kode} (${unit.type})`,
  confirmSuccessText: (count) => `${count} unit resmi masuk ke stok aktif!`,
  confirmFailText: (count, kodes) =>
    `Gagal konfirmasi: ${count} unit (${kodes}) sudah diproses/berubah status di perangkat lain dan otomatis dikeluarkan dari antrean.`,
  restoreRemovedText: (valid, removed) =>
    `Antrean dipulihkan (${valid} unit). ${removed} unit dihapus karena statusnya sudah berubah.`,
  restoreAllRemovedText: (removed) =>
    `${removed} unit di draft lama dihapus karena sudah aktif/berubah status.`,
  realtimeRemovedText: (count, kodes) =>
    `${count} unit (${kodes}) dikeluarkan dari antrean karena statusnya sudah berubah di perangkat lain.`,
};

export default function ScanMasuk({ user, onBack }) {
  return <ScanQueuePage user={user} onBack={onBack} config={SCAN_MASUK_CONFIG} />;
}
