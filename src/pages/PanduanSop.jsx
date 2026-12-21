import {
  QrCode,
  PackageCheck,
  ShoppingBag,
  ClipboardCheck,
  Printer,
  ShieldCheck,
  AlertTriangle,
  Smartphone,
  RefreshCw,
} from 'lucide-react';
import Header from '../components/Header';

const ALUR_HARIAN = [
  {
    step: '1',
    title: 'Cetak Label QR Code',
    badge: 'Status: DICETAK',
    badgeClass: 'bg-amber-400/12 border-amber-300/30 text-amber-200',
    icon: QrCode,
    desc: 'Input 7 data unit dengan teliti dan pastikan sesuai fisik HP (Type, Garansi, Warna, EX, BH, Kode Unik, dan 15 digit IMEI). Cetak label QR lalu tempelkan langsung di HP/dusnya.',
  },
  {
    step: '2',
    title: 'Scan Barang Masuk',
    badge: 'DICETAK → AKTIF',
    badgeClass: 'bg-emerald-500/12 border-emerald-400/30 text-emerald-300',
    icon: PackageCheck,
    desc: 'Scan seluruh HP yang label QR-nya sudah dicetak dan ditempel, lalu klik Konfirmasi Masuk Stok agar statusnya berubah menjadi AKTIF.',
  },
  {
    step: '3',
    title: 'Scan Unit Terjual',
    badge: 'AKTIF → TERJUAL',
    badgeClass: 'bg-sky-500/12 border-sky-400/30 text-sky-300',
    icon: ShoppingBag,
    desc: 'Setiap ada penjualan sepanjang hari, langsung scan unit di menu Scan unit terjual lalu klik Konfirmasi Terjual agar otomatis keluar dari stok aktif.',
  },
  {
    step: '4',
    title: 'Scan SO (Malam Hari)',
    badge: 'Audit Fisik Malam',
    badgeClass: 'bg-gold/12 border-gold/30 text-gold-light',
    icon: ClipboardCheck,
    desc: 'Mulai sesi SO saat malam. Contoh: dari 100 unit awal, terjual 10 unit di siang hari, maka target SO malam otomatis sisa 90 unit—tinggal scan satu per satu sampai cocok lalu simpan laporan.',
  },
];

export default function PanduanSop({ onBack }) {
  return (
    <div className="min-h-[100dvh] bg-transparent flex flex-col pb-[calc(2rem+env(safe-area-inset-bottom))]">
      <Header
        title="Panduan & SOP"
        subtitle="Alur harian, akses & setting printer"
        badge="SOP TOKO"
        onBack={onBack}
      />

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-8 lg:px-12 py-4 sm:py-8 space-y-4 sm:space-y-6">
        {/* 1. Alur Operasional Harian */}
        <section className="rounded-[26px] sm:rounded-3xl lux-card p-4 sm:p-7">
          <div className="mb-3 sm:mb-5">
            <h2 className="text-[16px] sm:text-[20px] font-bold text-ink tracking-tight">
              Alur Operasional Harian
            </h2>
            <p className="text-[11.5px] sm:text-[14px] text-secondary mt-0.5">
              Urutan wajib dari cetak label HP sampai SO malam hari.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
            {ALUR_HARIAN.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.step}
                  className="p-3.5 sm:p-5 rounded-2xl border border-border/80 bg-obsidian/55 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-gold/15 border border-gold/35 text-gold-light flex items-center justify-center shrink-0">
                        <Icon className="w-4 h-4" />
                      </div>
                      <span className="font-bold text-[13.5px] sm:text-[15.5px] text-ink leading-snug">
                        {item.step}. {item.title}
                      </span>
                    </div>
                    <span className={`px-2 py-0.5 rounded-lg border text-[10px] sm:text-[11px] font-bold sm:font-semibold shrink-0 whitespace-nowrap ${item.badgeClass}`}>
                      {item.badge}
                    </span>
                  </div>
                  <p className="text-[12px] sm:text-[13.5px] text-secondary leading-relaxed">
                    {item.desc}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        {/* 2. Hak Akses & 3. Kondisi Khusus */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6">
          <div className="lg:col-span-6 rounded-[26px] sm:rounded-3xl lux-card p-4 sm:p-7">
            <div className="flex items-center gap-2 mb-3 sm:mb-4">
              <ShieldCheck className="w-4 h-4 sm:w-5 sm:h-5 text-gold-light shrink-0" />
              <h2 className="text-[15.5px] sm:text-[18px] font-bold text-ink">Hak Akses Akun</h2>
            </div>

            <div className="space-y-2.5 sm:space-y-3 text-[12px] sm:text-[13.5px]">
              <div className="p-3.5 sm:p-4 rounded-2xl bg-obsidian/55 border border-border/80">
                <div className="font-bold text-gold-light mb-1">Role: KARYAWAN</div>
                <p className="text-secondary leading-relaxed">
                  Bisa Cetak QR, Scan Masuk, Scan Terjual, Scan SO, dan melihat laporan aktivitas.{' '}
                  <b className="text-ink">Kode Unik &amp; 6 digit IMEI otomatis disembunyikan</b> demi
                  keamanan audit stok.
                </p>
              </div>
              <div className="p-3.5 sm:p-4 rounded-2xl bg-obsidian/55 border border-border/80">
                <div className="font-bold text-gold-light mb-1">Role: SUPERVISOR</div>
                <p className="text-secondary leading-relaxed">
                  Seluruh akses Karyawan ditambah melihat{' '}
                  <b className="text-ink">Kode Unik &amp; IMEI lengkap</b>,{' '}
                  <b className="text-ink">Cetak Ulang stiker QR</b>, serta mengubah status unit
                  (Dicetak, Aktif, Terjual, Void).
                </p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-6 rounded-[26px] sm:rounded-3xl lux-card p-4 sm:p-7">
            <div className="flex items-center gap-2 mb-3 sm:mb-4">
              <AlertTriangle className="w-4 h-4 sm:w-5 sm:h-5 text-gold-light shrink-0" />
              <h2 className="text-[15.5px] sm:text-[18px] font-bold text-ink">Penanganan Kondisi Khusus</h2>
            </div>

            <div className="space-y-2.5 sm:space-y-3 text-[12px] sm:text-[13.5px]">
              <div className="p-3 sm:p-3.5 rounded-2xl border border-border/80 bg-obsidian/55">
                <div className="font-bold text-ink">Stiker QR Rusak / Gagal Terbaca</div>
                <p className="text-secondary mt-0.5 leading-relaxed">
                  Ketik manual <b className="text-ink">6 digit terakhir IMEI</b> unit pada kolom input di bawah kotak kamera scan.
                </p>
              </div>
              <div className="p-3 sm:p-3.5 rounded-2xl border border-border/80 bg-obsidian/55 flex items-start gap-2.5">
                <RefreshCw className="w-4 h-4 text-gold-light shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="font-bold text-ink">Unit Trade-In / Beli Balik</div>
                  <p className="text-secondary mt-0.5 leading-relaxed">
                    6 digit IMEI yang status sebelumnya <b className="text-ink">TERJUAL</b> atau{' '}
                    <b className="text-ink">VOID</b> bisa didaftarkan ulang menggunakan <b className="text-ink">Kode Unik baru</b>.
                  </p>
                </div>
              </div>
              <div className="p-3 sm:p-3.5 rounded-2xl border border-border/80 bg-obsidian/55">
                <div className="font-bold text-ink">Salah Input Data / Unit Batal</div>
                <p className="text-secondary mt-0.5 leading-relaxed">
                  Supervisor masuk ke <b className="text-ink">Aktivitas &amp; Laporan → Semua Unit</b>,
                  ubah status unit menjadi <b className="text-danger">VOID</b>, lalu cetak QR baru.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 4. Pengaturan Printer & Layar Utama */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-6">
          <div className="rounded-[24px] sm:rounded-3xl lux-card p-4 sm:p-7 flex items-start gap-3.5">
            <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl sm:rounded-2xl bg-gold/15 border border-gold/35 flex items-center justify-center text-gold-light shrink-0">
              <Printer className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-[14px] sm:text-[16px] font-bold text-ink">Setting Printer Thermal</h3>
              <p className="text-[12px] sm:text-[13.5px] text-secondary mt-0.5 leading-relaxed">
                Atur ukuran kertas ke <b className="text-ink">40 x 30 mm</b>, Scale <b className="text-ink">100%</b>,
                dan Margin <b className="text-ink">None</b> agar hasil cetak QR presisi di tengah stiker.
              </p>
            </div>
          </div>

          <div className="rounded-[24px] sm:rounded-3xl lux-card p-4 sm:p-7 flex items-start gap-3.5">
            <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl sm:rounded-2xl bg-gold/15 border border-gold/35 flex items-center justify-center text-gold-light shrink-0">
              <Smartphone className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-[14px] sm:text-[16px] font-bold text-ink">Pasang di Layar Utama HP</h3>
              <p className="text-[12px] sm:text-[13.5px] text-secondary mt-0.5 leading-relaxed">
                Buka aplikasi di Chrome/Safari → ketuk menu browser → pilih{' '}
                <b className="text-ink">Tambahkan ke Layar Utama (Add to Home Screen)</b> agar tampil layar penuh seperti aplikasi bawaan.
              </p>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
