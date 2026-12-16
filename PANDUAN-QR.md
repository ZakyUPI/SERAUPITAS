# Akses Umum via QR — gratis & simpel

Aplikasi ini web statis (HTML/CSS/JS saja), jadi cukup ditaruh di hosting statis gratis, lalu alamatnya dijadikan QR.

## Langkah (±5 menit, tanpa biaya)

### 1. Online-kan aplikasi (pilih salah satu)
**Netlify Drop (paling mudah, tanpa akun untuk coba)**
1. Buka https://app.netlify.com/drop
2. Seret **seluruh folder aplikasi** (berisi index.html, script.js, dst.) ke halaman itu.
3. Dapat alamat seperti `https://nama-acak.netlify.app` (bisa diganti nama di Site settings).

**GitHub Pages**
1. Buat repository publik di GitHub, unggah semua file.
2. Settings → Pages → Branch `main` / root → Save.
3. Alamat: `https://USERNAME.github.io/NAMA-REPO/`

**Cloudflare Pages** — Workers & Pages → Create → Pages → Upload assets (gratis).

### 2. Buat QR
1. Buka `https://ALAMAT-ANDA/qr.html`
2. Alamat aplikasi terisi otomatis → klik **Unduh PNG** atau **Cetak**.
3. Tempel di ruangan/papan pengumuman. Siapa pun yang scan langsung masuk ke halaman login.

(`qr.html` jalan offline, tanpa layanan pihak ketiga, jadi QR tidak akan kedaluwarsa atau berbayar.)

## Catatan penting
- **Username & password ada di `auth.js`** dan bisa dibaca siapa pun lewat browser. Begitu aplikasi publik, anggap akun itu terbuka. Ganti password sebelum online, atau jangan tampilkan data sensitif. Untuk keamanan sungguhan perlu login di server.
- **Data tersimpan di localStorage** per perangkat/browser: perubahan jadwal di HP satu orang tidak terlihat di perangkat lain. Agar semua pengguna melihat data yang sama, perlu database bersama (mis. Firebase/Supabase tier gratis) — bisa saya tambahkan lewat objek `DB` di `data.js`.
- QR berisi alamat tetap. Kalau alamat hosting berubah, QR harus dibuat ulang.
