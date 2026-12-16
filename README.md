# SERA — Smart Energy Regulation & Automation

Prototipe aplikasi web untuk memantau dan mengendalikan penggunaan lampu dan AC ruangan di **Gedung C (Dewi Sartika), Universitas Pendidikan Indonesia – Kampus Tasikmalaya**. SERA membantu pengelola gedung menemukan pemborosan energi, penggunaan ruangan di luar jadwal, dan gangguan perangkat.

> **Status: prototipe.** Data sensor dan pengendalian perangkat masih **disimulasikan**. Belum ada perangkat IoT maupun server yang terhubung, sehingga angka energi yang tampil bukan hasil pengukuran.

## Fitur

- **Status ruangan**: 30 ruangan (kuliah, sidang, perpustakaan, rapat, ballroom) berstatus *Occupied*, *Empty*, atau *N/A*, dengan pencarian dan filter.
- **Deteksi anomali**:

  | Anomali | Kondisi |
  |---|---|
  | Pemborosan | Ruangan kosong tetapi lampu/AC menyala |
  | Di luar jadwal | Ruangan terisi tanpa kegiatan terjadwal |
  | Tidak terdeteksi | Sensor atau kontrol perangkat terputus |

- **Pemadaman otomatis**: lampu dan AC di ruangan kosong dimatikan setelah 5–10 menit (bawaan 7 menit).
- **Riwayat dan rekap**: log kejadian serta rekap monitoring tiap 1, 5, atau 15 menit, dapat diunduh sebagai CSV, XLSX, atau PDF.
- **Laporan energi**: grafik per jam dan 7 hari, konsumsi per kategori, peringkat ruangan, dan rincian kWh.
- **Database jadwal**: tambah, ubah, hapus, impor, cek bentrok, dan pulihkan data awal (semester 2026-1).
- **Notifikasi WhatsApp**: pesan anomali disiapkan otomatis, lalu dikirim manual lewat `wa.me`.
- **Kelola ruangan**: tambah, ubah, dan hapus ruangan serta sambungan perangkatnya.
- **Akses lewat QR**: halaman `qr.html` membuat QR code tanpa layanan pihak ketiga.

## Teknologi

HTML, CSS, dan JavaScript murni, tanpa framework, library, atau proses *build*. Data disimpan di `localStorage` browser. Font Montserrat dimuat dari Google Fonts.

## Menjalankan di komputer

1. Unduh atau *clone* repository ini.

   ```bash
   git clone https://github.com/USERNAME/NAMA-REPO.git
   cd NAMA-REPO
   ```

2. Buka `index.html` di browser, atau jalankan server lokal:

   ```bash
   python -m http.server 8000
   ```

   Lalu buka `http://localhost:8000`.

3. Masuk dengan akun Admin. Akun awal diatur di `auth.js` (`DEFAULT_ACCOUNT`).

## Panduan penggunaan

1. **Masuk** dengan username dan password Admin.
2. **Status Ruangan**: cari atau saring ruangan, lalu klik ruangan untuk melihat detail dan mengendalikan lampu/AC.
3. **Ruangan dengan anomali**: periksa daftar anomali dan tindak lanjuti. Pesan WhatsApp dapat dikirim dari sini.
4. **Riwayat dan Rekap**: saring kejadian, atau pilih *Unduh rekapitulasi monitoring* → format → rentang waktu.
5. **Energi dan Laporan**: lihat grafik konsumsi, atau pilih *Unduh rekapitulasi energi* → format → tahun.
6. **Pengaturan**: atur interval pemadaman otomatis dan pencatatan, nomor WhatsApp, ruangan, serta jadwal.
7. **Ubah akun**: klik tulisan **ADMIN** di kanan atas.

## Publikasi dengan GitHub Pages

1. Unggah semua file ke repository, dengan `index.html` berada di folder paling atas.
2. Buka **Settings → Pages**.
3. Pilih **Deploy from a branch**, branch `main`, folder `/ (root)`, lalu **Save**.
4. Tunggu beberapa menit. Aplikasi tersedia di `https://USERNAME.github.io/NAMA-REPO/`.
5. Untuk membuat QR, buka `https://USERNAME.github.io/NAMA-REPO/qr.html`, lalu klik **Unduh PNG** atau **Cetak**.

Pilihan hosting lain dijelaskan di [PANDUAN-QR.md](PANDUAN-QR.md).

## Struktur file

| File | Fungsi |
|---|---|
| `index.html`, `style.css` | Tampilan utama |
| `auth.js`, `account.js` | Login dan pengaturan akun |
| `script.js` | Logika sistem, simulasi, dan tampilan |
| `data.js` | Penyimpanan data, jam WIB, jadwal, rekap, energi |
| `jadwal-gedung-c.js` | Data awal jadwal Gedung C |
| `jadwal-editor.js` | Editor database jadwal |
| `export.js`, `export-energi.js` | Unduhan rekap monitoring dan energi |
| `whatsapp.js` | Kontak dan pesan WhatsApp |
| `qr.html`, `qr.css`, `qr.js`, `qr-page.js` | Pembuat QR code |
| `logo-sera.png` | Logo |

## Keterbatasan

- **Keamanan**: login diperiksa di browser, sehingga akun bawaan dapat dibaca siapa pun dari kode sumber. Jangan gunakan untuk data sensitif atau pengendalian perangkat sungguhan.
- **Data per perangkat**: perubahan di satu browser tidak terlihat di perangkat lain.
- **Simulasi berjalan di browser**: data hanya diperbarui selama dashboard terbuka.

## Pengembangan lanjutan

- Sambungkan sensor dan *smart switch* melalui `window.SERA_IoT` (`report` dan `heartbeat`), lalu ganti bagian simulasi di `script.js`.
- Ganti objek `DB` di `data.js` dengan API dan database server. Penyesuaian ke cara kerja asinkron kemungkinan diperlukan.
- Pindahkan autentikasi ke server.

---

© 2026 Universitas Pendidikan Indonesia
