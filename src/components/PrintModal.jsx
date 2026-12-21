import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { QRCodeSVG } from 'qrcode.react';
import { X, Printer } from 'lucide-react';
import { buildQrPayload } from '../lib/luhn';
import { registerBackHandler } from '../lib/backHandler';

function getSingleLineFontSize(text, basePx = 9.8) {
  const len = String(text || '').length;
  if (len > 32) return `${basePx - 2.3}px`;
  if (len > 26) return `${basePx - 1.6}px`;
  if (len > 21) return `${basePx - 0.8}px`;
  return `${basePx}px`;
}

function getThermalLineFontSize(text, basePx = 5.5) {
  const len = String(text || '').length;
  if (len > 30) return '4.0px';
  if (len > 25) return '4.4px';
  if (len > 20) return '4.9px';
  return `${basePx}px`;
}

function formatBh(bh) {
  if (bh === null || bh === undefined || String(bh).trim() === '') return '-';
  return `${bh}%`;
}

function chunkUnits(list, size = 10) {
  const pages = [];
  for (let i = 0; i < list.length; i += size) {
    pages.push(list.slice(i, i + size));
  }
  return pages;
}

function QrStickerItem({ u, qrSize = 72 }) {
  const typeLabel = `TYPE: ${u.type || '-'}`;
  const warnaLabel = `WARNA: ${u.warna || '-'}`;
  const garansiLabel = `GARANSI: ${u.garansi || '-'}`;
  const imeiLabel = `IMEI: ${u.imei || '-'}`;
  const kodeLabel = `KODE: ${u.kode || '-'}`;

  return (
    <div className="cees-cut-cell">
      <div className="cees-black-box">
        {/* Kiri: Info Unit (1 baris rata, anti turun ke bawah) */}
        <div className="cees-info-col">
          <div
            className="cees-info-line"
            style={{ fontSize: getSingleLineFontSize(typeLabel, 10.2) }}
          >
            <span className="cees-muted">TYPE:</span>{' '}
            <b className="cees-bold">{u.type || '-'}</b>
          </div>

          <div
            className="cees-info-line"
            style={{ fontSize: getSingleLineFontSize(garansiLabel, 9.6) }}
          >
            <span className="cees-muted">GARANSI:</span> {u.garansi || '-'}
          </div>

          <div
            className="cees-info-line"
            style={{ fontSize: getSingleLineFontSize(warnaLabel, 9.6) }}
          >
            <span className="cees-muted">WARNA:</span> {u.warna || '-'}
          </div>

          <div className="cees-info-line">
            <span className="cees-muted">EX:</span> {u.ex || '-'}
          </div>

          <div className="cees-info-line">
            <span className="cees-muted">BH:</span> {formatBh(u.bh)}
          </div>

          <div
            className="cees-info-line"
            style={{ fontSize: getSingleLineFontSize(imeiLabel, 9.6) }}
          >
            <span className="cees-muted">IMEI:</span> {u.imei || '-'}
          </div>

          <div
            className="cees-info-line"
            style={{ fontSize: getSingleLineFontSize(kodeLabel, 9.6) }}
          >
            <span className="cees-muted">KODE:</span>{' '}
            <b className="cees-bold">{u.kode || '-'}</b>
          </div>
        </div>

        {/* Kanan: QR Code + Logo PALUCAGADA GADGET */}
        <div className="cees-qr-col">
          <QRCodeSVG value={buildQrPayload(u)} size={qrSize} level="L" />
          <img
            src="/logo-palucagada-icon.png"
            alt="PALUCAGADA GADGET"
            className="cees-qr-logo"
          />
        </div>
      </div>
    </div>
  );
}

function QrThermalItem({ u }) {
  const typeLabel = `TYPE: ${u.type || '-'}`;
  const garansiLabel = `GARANSI: ${u.garansi || '-'}`;
  const warnaLabel = `WARNA: ${u.warna || '-'}`;
  const imeiLabel = `IMEI: ${u.imei || '-'}`;
  const kodeLabel = `KODE: ${u.kode || '-'}`;

  return (
    <div className="cees-thermal-cell">
      <div className="cees-thermal-box">
        <div className="cees-thermal-info">
          <div style={{ fontSize: getThermalLineFontSize(typeLabel, 5.6) }}>
            TYPE: <b>{u.type || '-'}</b>
          </div>
          <div style={{ fontSize: getThermalLineFontSize(garansiLabel) }}>
            GARANSI: {u.garansi || '-'}
          </div>
          <div style={{ fontSize: getThermalLineFontSize(warnaLabel) }}>
            WARNA: {u.warna || '-'}
          </div>
          <div>EX: {u.ex || '-'}</div>
          <div>BH: {formatBh(u.bh)}</div>
          <div style={{ fontSize: getThermalLineFontSize(imeiLabel) }}>
            IMEI: {u.imei || '-'}
          </div>
          <div style={{ fontSize: getThermalLineFontSize(kodeLabel) }}>
            KODE: <b>{u.kode || '-'}</b>
          </div>
        </div>
        <div className="cees-thermal-qr">
          <QRCodeSVG value={buildQrPayload(u)} size={48} level="L" />
          <img src="/logo-palucagada-icon.png" alt="Logo" />
        </div>
      </div>
    </div>
  );
}

export default function PrintModal({ units, onClose, onPrint }) {
  // 'a4' = 2 kolom x 5 baris (10 QR per lembar HVS/A4, rata tengah)
  // 'thermal' = 40x30 mm satuan untuk printer thermal roll
  const [printMode, setPrintMode] = useState('a4');
  const printLockedRef = useRef(false);
  const printTimerRef = useRef(null);

  const a4Pages = useMemo(() => chunkUnits(units || [], 10), [units]);
  const hasUnits = Boolean(units && units.length > 0);

  useEffect(() => {
    printLockedRef.current = false;
    if (printTimerRef.current) {
      clearTimeout(printTimerRef.current);
      printTimerRef.current = null;
    }
  }, [units]);

  useEffect(() => {
    return () => {
      if (printTimerRef.current) {
        clearTimeout(printTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!hasUnits) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && typeof onClose === 'function') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    const unregisterBack = registerBackHandler(() => {
      if (typeof onClose === 'function') onClose();
      return true;
    });
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      unregisterBack();
    };
  }, [hasUnits, onClose]);

  if (!hasUnits) return null;

  const handlePrint = () => {
    if (printLockedRef.current) return;
    printLockedRef.current = true;

    if (typeof onPrint === 'function') {
      Promise.resolve(onPrint(units)).catch(() => {
        // Error pencatatan ditangani oleh pemanggil
      });
    }

    if (typeof window.PalucagadaAndroid?.printDocument === 'function') {
      window.PalucagadaAndroid.printDocument(`PALUCAGADA-QR-${units.length}-Unit`);
    } else {
      window.print();
    }

    if (printTimerRef.current) {
      clearTimeout(printTimerRef.current);
    }
    printTimerRef.current = setTimeout(() => {
      printLockedRef.current = false;
      printTimerRef.current = null;
    }, 1000);
  };

  return (
    <>
      <style>{`
        /* Cell potong luar: 92 x 46 mm (2 kolom x 5 baris = 10 label per A4) */
        .cees-cut-cell {
          width: 92mm;
          height: 46mm;
          padding: 2mm;
          box-sizing: border-box;
          background: #ffffff;
          break-inside: avoid;
          page-break-inside: avoid;
        }

        /* Garis kotak hitam melengkung & pas-pasan membungkus isi */
        .cees-black-box {
          width: 100%;
          height: 100%;
          box-sizing: border-box;
          border: 1.5px solid #000000;
          border-radius: 3mm;
          padding: 2.5mm 3.5mm;
          background: #ffffff;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 2.5mm;
          overflow: hidden;
        }

        .cees-info-col {
          flex: 1;
          min-width: 0;
          display: flex;
          flex-direction: column;
          justify-content: center;
          gap: 1.5px;
          color: #000000;
          font-family: Arial, Helvetica, sans-serif;
        }

        .cees-info-line {
          font-size: 9.6px;
          line-height: 1.24;
          color: #000000;
          white-space: nowrap;
          overflow: hidden;
          letter-spacing: -0.01em;
        }

        .cees-muted {
          color: #222222;
        }

        .cees-bold {
          font-weight: 700;
          color: #000000;
        }

        .cees-qr-col {
          width: 22mm;
          flex-shrink: 0;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 1.2mm;
        }

        .cees-qr-logo {
          height: 16px;
          width: 16px;
          border-radius: 3px;
          object-fit: cover;
        }

        /* Mode Thermal 40x30 mm */
        .cees-thermal-cell {
          width: 40mm;
          height: 30mm;
          padding: 1mm;
          box-sizing: border-box;
          background: #ffffff;
          overflow: hidden;
          break-inside: avoid;
          page-break-inside: avoid;
        }

        .cees-thermal-box {
          width: 100%;
          height: 100%;
          box-sizing: border-box;
          border: 1.5px solid #000000;
          border-radius: 2mm;
          padding: 1.2mm 1.5mm;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 1mm;
          overflow: hidden;
        }

        .cees-thermal-info {
          flex: 1;
          min-width: 0;
          font-family: Arial, Helvetica, sans-serif;
          font-size: 5.5px;
          line-height: 1.22;
          color: #000000;
        }

        .cees-thermal-info div {
          white-space: nowrap;
          overflow: hidden;
        }

        .cees-thermal-qr {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 0.8mm;
          flex-shrink: 0;
        }

        .cees-thermal-qr img {
          height: 10px;
          width: 10px;
          border-radius: 2px;
          object-fit: cover;
        }

        /* Zoom khusus pratinjau layar agar teks thermal 40x30mm terbaca jelas */
        .cees-thermal-preview-frame {
          width: calc(40mm * 1.45);
          height: calc(30mm * 1.45);
          overflow: hidden;
        }

        .cees-thermal-preview-scale {
          width: 40mm;
          height: 30mm;
          transform: scale(1.45);
          transform-origin: top left;
        }

        @media print {
          @page {
            size: ${printMode === 'a4' ? 'A4 portrait' : '40mm 30mm'};
            margin: 0mm;
          }

          html, body {
            background: #ffffff !important;
            margin: 0 !important;
            padding: 0 !important;
            width: 100% !important;
            height: auto !important;
            min-height: 0 !important;
            overflow: visible !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }

          /* Sembunyikan total #root & sibling lain agar tidak muncul halaman kosong */
          body > :not(#cees-print-portal) {
            display: none !important;
          }

          #cees-print-portal {
            display: block !important;
            position: static !important;
            width: 100% !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
          }

          /* 1 Halaman A4 (210x297 mm) -> height 296mm cegah overflow 1px jadi halaman kosong */
          .cees-a4-page {
            width: 210mm !important;
            height: 296mm !important;
            box-sizing: border-box !important;
            overflow: hidden !important;
            display: flex !important;
            align-items: center !important;
            justify-content: center !important;
            background: #ffffff !important;
            margin: 0 auto !important;
            padding: 0 !important;
            page-break-after: always !important;
            break-after: page !important;
          }

          .cees-a4-page:last-child {
            page-break-after: auto !important;
            break-after: auto !important;
          }

          .cees-a4-grid {
            display: grid !important;
            grid-template-columns: repeat(2, 92mm) !important;
            grid-auto-rows: 46mm !important;
            column-gap: 6mm !important;
            row-gap: 4.5mm !important;
            justify-content: center !important;
            align-content: center !important;
          }

          .cees-thermal-list .cees-thermal-cell {
            page-break-after: always !important;
            break-after: page !important;
          }

          .cees-thermal-list .cees-thermal-cell:last-child {
            page-break-after: auto !important;
            break-after: auto !important;
          }
        }
      `}</style>

      {/* Modal Pratinjau (Hanya tampil di layar) */}
      <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6">
        <div className="lux-card rounded-3xl w-full max-w-4xl p-4 sm:p-8 shadow-2xl flex flex-col max-h-[92dvh]">
          {/* Header Modal */}
          <div className="flex flex-wrap items-start justify-between gap-3 pb-4 sm:pb-5 border-b border-border/80">
            <div>
              <h2 className="text-[20px] sm:text-[24px] font-bold text-ink">
                Pratinjau cetak QR
              </h2>
              <p className="text-[12.5px] sm:text-[14px] text-secondary mt-0.5">
                {units.length} label dalam antrean ·{' '}
                {printMode === 'a4'
                  ? 'HVS / A4 (10 QR per lembar · Rata tengah siap gunting)'
                  : 'Thermal 40×30 mm'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex p-1 rounded-xl border border-border bg-obsidian/90">
                <button
                  type="button"
                  onClick={() => setPrintMode('a4')}
                  className={`px-3 py-1.5 rounded-lg text-[12px] sm:text-[13px] font-semibold transition ${
                    printMode === 'a4'
                      ? 'bg-gold text-gold-ink'
                      : 'text-secondary hover:text-ink'
                  }`}
                >
                  A4 (10 QR / Lembar)
                </button>
                <button
                  type="button"
                  onClick={() => setPrintMode('thermal')}
                  className={`px-3 py-1.5 rounded-lg text-[12px] sm:text-[13px] font-semibold transition ${
                    printMode === 'thermal'
                      ? 'bg-gold text-gold-ink'
                      : 'text-secondary hover:text-ink'
                  }`}
                >
                  Thermal 40×30
                </button>
              </div>

              <button
                type="button"
                aria-label="Tutup modal cetak"
                onClick={onClose}
                className="w-10 h-10 rounded-xl lux-btn-secondary flex items-center justify-center text-secondary hover:text-ink"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Area Pratinjau Grid */}
          <div className="my-4 sm:my-6 flex-1 overflow-auto pr-1 bg-obsidian/85 rounded-2xl p-3 sm:p-5 border border-border/80">
            {printMode === 'a4' ? (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 justify-items-center">
                {units.map((u, idx) => (
                  <div
                    key={`${u.id || u.kode || 'unit'}-${idx}`}
                    className="max-w-full overflow-x-auto rounded-lg shadow-lg"
                  >
                    <QrStickerItem u={u} qrSize={72} />
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex flex-wrap justify-center gap-3">
                {units.map((u, idx) => (
                  <div
                    key={`${u.id || u.kode || 'unit'}-${idx}`}
                    className="cees-thermal-preview-frame rounded-lg shadow-lg border border-gold/25 bg-white"
                  >
                    <div className="cees-thermal-preview-scale">
                      <QrThermalItem u={u} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Footer Tombol */}
          <div className="flex items-center justify-end gap-3 pt-4 border-t border-border/80">
            <button
              type="button"
              onClick={onClose}
              className="h-11 sm:h-12 px-5 sm:px-6 rounded-2xl lux-btn-secondary font-semibold text-[14px] sm:text-[15px]"
            >
              Tutup
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="h-11 sm:h-12 px-5 sm:px-6 rounded-2xl lux-btn-gold text-[14px] sm:text-[15px] flex items-center gap-2"
            >
              <Printer className="w-4 h-4" />
              <span>Cetak Sekarang</span>
            </button>
          </div>
        </div>
      </div>

      {/* Portal Khusus Cetak (A4 10 QR/Lembar rata tengah atau Thermal 40x30 mm) */}
      {createPortal(
        <div id="cees-print-portal" className="hidden">
          {printMode === 'a4' ? (
            a4Pages.map((pageUnits, pageIdx) => (
              <div key={pageIdx} className="cees-a4-page">
                <div className="cees-a4-grid">
                  {pageUnits.map((u, idx) => (
                    <QrStickerItem
                      key={`${u.id || u.kode || 'unit'}-${pageIdx}-${idx}`}
                      u={u}
                      qrSize={72}
                    />
                  ))}
                </div>
              </div>
            ))
          ) : (
            <div className="cees-thermal-list">
              {units.map((u, idx) => (
                <QrThermalItem
                  key={`${u.id || u.kode || 'unit'}-${idx}`}
                  u={u}
                />
              ))}
            </div>
          )}
        </div>,
        document.body
      )}
    </>
  );
}