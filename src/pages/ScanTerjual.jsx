import { ShoppingBag } from 'lucide-react';
import ScanQueuePage from '../components/ScanQueuePage';

const SCAN_TERJUAL_CONFIG = {
  storageKey: 'cees_scan_terjual_draft_v1',
  itemsField: 'units',
  dateField: 'date',
  apiAction: 'terjual',
  expectedStatus: 'aktif',
  statusLabel: 'AKTIF',
  syncTables: ['units'],
  notifyTables: ['units'],
  title: 'Scan unit terjual',
  subtitle: 'Tandai laku & keluarkan dari SO',
  scanHeading: 'Scan QR unit terjual',
  scanDesc: 'Scan QR pada dus unit yang laku terjual (atau ketik 6 digit IMEI jika QR rusak).',
  cameraBadgeText: 'Kamera Aktif · Scan QR Unit Laku',
  cameraBadgeClass: 'text-sky-300',
  queueTitle: 'Daftar unit terjual',
  queueHint: 'Status: Aktif → Terjual · Draft tersimpan otomatis hari ini (WIB)',
  emptyText: 'Belum ada unit di-scan. Arahkan kamera ke QR dus atau ketik 6 digit IMEI.',
  itemBadgeText: 'Akan Terjual',
  itemBadgeClass: 'bg-sky-500/12 border-sky-400/30 text-sky-300',
  confirmLabel: 'Konfirmasi Terjual',
  savingLabel: 'Menyimpan transaksi...',
  resetSuccessText: 'Antrean scan unit terjual berhasil direset.',
  lastCardTitle: 'Transaksi Terjual Terakhir',
  lastStatusLabel: 'Status: Terjual',
  lastDotClass: 'bg-sky-500',
  lastTextClass: 'text-sky-300',
  lastActionText: 'Dikonfirmasi terjual',
  lastDeltaLabel: 'Stok aktif SO',
  lastDeltaSign: '-',
  icon: ShoppingBag,
  lookupNotFoundManual: (last6) =>
    `Unit dengan IMEI akhiran ${last6} tidak ditemukan di database.`,
  lookupNotFoundQr: (kode) => `Unit tidak ditemukan di database (${kode}).`,
  duplicateInQueueText: (unit) =>
    `Dobel scan: ${unit.kode} sudah masuk daftar terjual.`,
  wrongStatusText: (unit) => {
    if (unit.status === 'terjual') {
      return `Ditolak: ${unit.kode} sudah berstatus TERJUAL sebelumnya.`;
    }
    if (unit.status === 'void') {
      return `Ditolak: ${unit.kode} berstatus VOID.`;
    }
    return `Ditolak: ${unit.kode} belum di-scan masuk (status masih "${unit.status || '-'}").`;
  },
  scanSuccessText: (unit, isManual) =>
    `Siap ditandai Terjual${isManual ? ' (Manual IMEI)' : ''}: ${unit.kode} · ${unit.type || '-'} (${unit.warna || '-'})`,
  confirmSuccessText: (count) =>
    `${count} unit resmi ditandai TERJUAL & otomatis keluar dari stok SO.`,
  confirmFailText: (count, kodes) =>
    `Gagal konfirmasi: ${count} unit (${kodes}) sudah terjual/berubah status di perangkat lain dan otomatis dikeluarkan dari antrean.`,
  restoreRemovedText: (valid, removed) =>
    `Antrean dipulihkan (${valid} unit). ${removed} unit dihapus karena sudah terjual/berubah status di perangkat lain.`,
  restoreAllRemovedText: (removed) =>
    `${removed} unit di draft lama dihapus karena sudah terjual/berubah status.`,
  realtimeRemovedText: (count, kodes) =>
    `${count} unit (${kodes}) dikeluarkan dari antrean karena sudah terjual/berubah status di perangkat lain.`,
};

export default function ScanTerjual({ user, onBack }) {
  return <ScanQueuePage user={user} onBack={onBack} config={SCAN_TERJUAL_CONFIG} />;
}
