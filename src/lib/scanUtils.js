import { parseQrPayload } from './luhn';
import { apiRequest } from './api';

export function normalizeKode(value) {
  return String(value || '').trim().toUpperCase();
}

export function formatBh(bh) {
  if (bh === null || bh === undefined || String(bh).trim() === '') return '-';
  return `${bh}%`;
}

export function getTodayDateWIB(isoString = null) {
  const target = isoString ? new Date(isoString) : new Date();
  if (Number.isNaN(target.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: 'Asia/Jakarta',
  }).format(target);
}

export function getCurrentTimeWIB() {
  return new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    hourCycle: 'h23',
    timeZone: 'Asia/Jakarta',
  })
    .format(new Date())
    .replace('.', ':');
}

export function sanitizeDraftItems(rawItems) {
  if (!Array.isArray(rawItems)) return [];
  const seen = new Set();
  return rawItems.filter((u) => {
    const kode = normalizeKode(u?.kode);
    if (!kode || u?.id === null || u?.id === undefined || seen.has(kode)) {
      return false;
    }
    seen.add(kode);
    return true;
  });
}

/**
 * Cocokkan daftar unit berdasarkan akhiran digit IMEI.
 * Jika staf input >6 digit dan tidak ada yang cocok penuh, fallback ke baris yang hanya menyimpan 6 digit.
 */
export function filterUnitsByImeiDigits(units, digits) {
  const cleanDigits = String(digits || '').replace(/\D/g, '');
  if (cleanDigits.length < 6 || !Array.isArray(units)) return [];
  const last6 = cleanDigits.slice(-6);

  const exactMatches = units.filter((u) =>
    String(u?.imei || '').replace(/\D/g, '').endsWith(cleanDigits)
  );
  if (exactMatches.length > 0 || cleanDigits.length === 6) {
    return exactMatches;
  }

  return units.filter((u) => {
    const imeiDigits = String(u?.imei || '').replace(/\D/g, '');
    return imeiDigits.length === 6 && imeiDigits === last6;
  });
}

export async function lookupUnitByManualImei(
  rawText,
  { preferredStatus, statusLabel, notFoundMessage }
) {
  const digits = String(rawText || '').replace(/\D/g, '');
  if (digits.length < 6) {
    return {
      unit: null,
      labelInput: '',
      errorText: 'Masukkan minimal 6 digit terakhir IMEI.',
    };
  }

  const last6 = digits.slice(-6);
  const labelInput = `IMEI ...${last6}`;

  const { data, error } = await apiRequest('/api/units', {
    query: { lookup: 'imei', q: last6 },
  });

  if (error) {
    return {
      unit: null,
      labelInput,
      errorText:
        error.status === 429
          ? error.message
          : 'Gagal mengecek IMEI ke server. Periksa koneksi internet lalu coba lagi.',
    };
  }

  const rawMatches = data?.rows || [];
  const matches = filterUnitsByImeiDigits(rawMatches, digits);
  if (matches.length === 0) {
    return {
      unit: null,
      labelInput,
      errorText: notFoundMessage(last6),
    };
  }

  if (matches.length === 1) {
    return { unit: matches[0], labelInput, errorText: null };
  }

  const preferredMatches = matches.filter((m) => m.status === preferredStatus);
  if (preferredMatches.length === 1) {
    return { unit: preferredMatches[0], labelInput, errorText: null };
  }

  if (preferredMatches.length === 0) {
    return {
      unit: null,
      labelInput,
      errorText: `Ditemukan ${matches.length} unit dengan akhiran ${last6}, tapi tidak ada yang berstatus ${statusLabel}.`,
    };
  }

  return {
    unit: null,
    labelInput,
    errorText: `Ada ${preferredMatches.length} unit ${statusLabel} dengan akhiran ${last6}. Scan stiker QR unit atau hubungi Supervisor.`,
  };
}

export async function lookupUnitByQr(rawText, { notFoundMessage }) {
  const parsed = parseQrPayload(rawText);
  const kode = normalizeKode(parsed?.kode);
  if (!kode) {
    return { empty: true, unit: null, labelInput: '', errorText: null };
  }

  const { data, error } = await apiRequest('/api/units', {
    query: { lookup: 'qr', kode },
  });

  if (error) {
    return {
      empty: false,
      unit: null,
      labelInput: kode,
      errorText: 'Gagal mengecek QR ke server. Periksa koneksi internet lalu coba lagi.',
    };
  }

  const rows = data?.rows || [];

  if (!rows || rows.length === 0) {
    return {
      empty: false,
      unit: null,
      labelInput: kode,
      errorText: notFoundMessage(kode),
    };
  }

  if (rows.length > 1) {
    return {
      empty: false,
      unit: null,
      labelInput: kode,
      errorText: `Ditemukan kode duplikat (${kode}) di database. Hubungi Supervisor.`,
    };
  }

  return { empty: false, unit: rows[0], labelInput: kode, errorText: null };
}

/**
 * Pisahkan antrean berdasarkan status terbaru dari server.
 * Hanya item yang termasuk dalam checkedIdsSet yang divalidasi agar item yang baru di-scan saat request berjalan tetap aman.
 */
export function partitionQueueByServerStatus(
  queue,
  serverRows,
  expectedStatus,
  checkedIdsSet = null
) {
  const rowMap = new Map(
    (serverRows || []).map((row) => [String(row?.id), row])
  );
  const validUnits = [];
  const removedUnits = [];

  for (const item of queue || []) {
    const idKey = String(item?.id ?? '');
    if (checkedIdsSet && !checkedIdsSet.has(idKey)) {
      validUnits.push(item);
      continue;
    }
    const fresh = rowMap.get(idKey);
    if (fresh && fresh.status === expectedStatus) {
      validUnits.push(item);
    } else {
      removedUnits.push(item);
    }
  }

  return { validUnits, removedUnits };
}
