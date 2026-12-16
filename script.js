'use strict';

/* =============================================================
   SMART ENERGY CONTROL — script.js
   Prototipe dashboard monitoring listrik AC & lampu (data simulasi).

   Daftar isi:
   (Data jadwal, rekap monitoring & jam simulasi ada di data.js — dimuat sebelum file ini)
   1. KONFIGURASI      → angka yang boleh diubah (tarif, daya, dll.)
   2. DATA RUANGAN     → membuat 29 ruangan + data awal
   3. STATE            → kondisi aplikasi yang sedang aktif
   4. LOGIKA BISNIS    → status ruangan & deteksi anomali (Tabel 5.5)
   5. AKSI             → kontrol lampu/AC, riwayat, toast
   6. RENDER           → menggambar tampilan dari data
   7. SIMULASI         → pengganti sensor asli (berjalan tiap beberapa detik)
   8. EVENT            → klik, filter, pilihan peran
   9. START
   ============================================================= */


/* =============================================================
   1. KONFIGURASI
   ============================================================= */
const CONFIG = {
  tickMs: 60000,                // 1 tick = 1 menit waktu nyata (jam sistem = WIB, Tasikmalaya)
  idleMinutes: { default: 7, min: 5, max: 10 },   // interval (menit) sebelum sistem mematikan lampu & AC otomatis pada Pemborosan (diatur Admin)
  occupyConfirmMin: 7,          // [TIMER-OCCUPIED] seseorang yang masuk saat timer berjalan dianggap menetap (Occupied) setelah > menit ini
  recapIntervals: [1, 5, 15],   // pilihan interval rekap monitoring (menit simulasi)
  scheduleLeadMin: 10,          // kegiatan dianggap "segera mulai" 10 menit sebelum jam mulai
  emissionKgPerKwh: 0.87,       // kg CO2 per kWh (asumsi)

  // Daya perangkat (Watt) per tipe ruangan
  deviceWatt: {
    Kelas:        { lamp: 320,  ac: 900 },
    Sidang:       { lamp: 200,  ac: 900 },
    Perpustakaan: { lamp: 600,  ac: 1800 },
    Rapat:        { lamp: 280,  ac: 1200 },
    Ballroom:     { lamp: 1600, ac: 5400 },
    Lainnya:      { lamp: 320,  ac: 900 },      // tipe lain (dapat dipilih admin saat menambah ruangan)
  },

  // Perilaku simulasi (pengganti perilaku pengguna & staf sungguhan)
  sim: {
    offOnLeave: 0.55,      // peluang pengguna mematikan lampu/AC saat meninggalkan ruangan (sisanya → pemborosan)
    staffFixAfter: 15,     // menit pemborosan berlangsung sebelum staf mulai menindaklanjuti
    staffFix: 0.05,        // peluang per menit staf mematikan perangkat setelah batas di atas
    heartbeatTimeoutMin: 5, // perangkat IoT yang sudah pernah melapor dianggap terputus bila tidak mengirim sinyal selama ini (menit)
  },
};
const DAY_SHORT = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];   // label grafik 7 hari (menurut tanggal sebenarnya)

// Hak akses per peran (lihat tabel di halaman Pengaturan)
const ROLES = {
  admin:    { label: 'ADMIN',    canControl: true,  canConfig: true,  canRecap: true,  canDownload: true },
  pimpinan: { label: 'PIMPINAN', canControl: false, canConfig: false, canRecap: false, canDownload: true },   // Pimpinan boleh mengunduh rekap, tidak boleh menghapus
};

const STATUS_LABEL = { occupied: 'Occupied', empty: 'Empty', lost: 'N/A' };

// Kategori notifikasi: prioritas & warna kartu
const ALERT_META = {
  waste:       { label: 'Pemborosan',                        card: 'anomaly' },      // Empty + lampu/AC ON (dengan/tanpa jadwal)
  offschedule: { label: 'Penggunaan Ruangan Di Luar Jadwal', card: 'offschedule' },  // terisi + tanpa jadwal (lampu/AC ON atau OFF)
  disruption:  { label: 'Tidak Terdeteksi',                  card: 'lost' },         // sensor putus / kontrol lampu-AC tidak bisa diakses / kesalahan teknis
};
// Solusi singkat per jenis anomali (tanpa kata "rekomendasi")
const SOLUTION = {
  waste:       'Verifikasi staf diperlukan, segera matikan lampu dan AC.',
  offschedule: 'Verifikasi staf diperlukan, pastikan tujuan penggunaan ruangan.',
  disruption:  'Verifikasi staf diperlukan, periksa sensor/kontrol atau kamera pengawas, matikan perangkat secara manual bila perlu.',
};
const PAGE_TITLE = {
  rooms: 'Status Ruangan', notif: 'Ruangan dengan anomali',
  recap: 'Riwayat dan Rekap', energy: 'Energi dan Laporan', settings: 'Pengaturan',
};

// Ikon (SVG path)
const ICONS = {
  grid:  '<rect x="3" y="3" width="7" height="9" rx="2"/><rect x="14" y="3" width="7" height="5" rx="2"/><rect x="14" y="12" width="7" height="9" rx="2"/><rect x="3" y="16" width="7" height="5" rx="2"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16.5v.5"/>',
  hist:  '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 8v5l3 2"/>',
  bolt:  '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  gear:  '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>',
  bulb:  '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.7.6 1 1.3 1 2.1h5c0-.8.3-1.5 1-2.1A6 6 0 0 0 12 3z"/>',
  snow:  '<path d="M12 2v20M3.3 7l17.4 10M3.3 17L20.7 7"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M9 4v16"/>',
  user:  '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
};


/* =============================================================
   Fungsi bantu kecil
   ============================================================= */
const $ = (selector) => document.querySelector(selector);
const pad2 = (n) => String(n).padStart(2, '0');
const fmt1 = (n) => n.toFixed(1).replace('.', ',');   // 1 desimal, koma
const fmt2 = (n) => n.toFixed(2).replace('.', ',');   // 2 desimal, koma
const icon = (name, size = 22) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
const timeNow = () => { const d = new Date(); return `${pad2(d.getHours())}.${pad2(d.getMinutes())}.${pad2(d.getSeconds())}`; };

// Angka acak yang bisa diulang (seed tetap), supaya data awal selalu mirip
let seed = 11;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;


/* =============================================================
   2. DATA RUANGAN
   Setiap ruangan berisi data yang nanti datang dari sensor/perangkat asli.
   presence: 'detected' (ada orang) | 'none' (tidak terdeteksi) | 'lost' (sensor putus)
   ============================================================= */
const rooms = [];

function createRoom(id, name, type, floor, code) {
  const watt = CONFIG.deviceWatt[type];
  const scheduled = !!findSchedule(id, Clock.now, CONFIG.scheduleLeadMin) || hasOffHoursActivity(id, Clock.now, CONFIG.scheduleLeadMin);   // ada kegiatan/aktivitas sekarang?
  const r0 = random();
  // Ada jadwal → umumnya terisi; tanpa jadwal → umumnya kosong
  const presence = r0 < (scheduled ? 0.9 : 0.12) ? 'detected' : 'none';   // sensor putus TIDAK dibuat acak: hanya dari kejadian nyata (bagian IoT)
  const devicesOn = presence === 'detected' ? random() < 0.92 : random() < 0.15;

  rooms.push({
    id, name, type, floor, code,
    lampW: watt.lamp, acW: watt.ac,
    presence,
    idleMinutes: presence === 'none' ? Math.floor(2 + random() * 55) : 0,  // menit sejak terakhir terdeteksi
    sinceMinutes: Math.floor(3 + random() * 80),                           // lama berada di status sekarang
    lampOn: devicesOn,
    acOn: devicesOn && random() < 0.9,
    devOnMin: devicesOn ? Math.floor(5 + random() * 115) : 0,                                         // lama lampu/AC menyala (menit)
    emptyOnMinutes: presence === 'none' && devicesOn ? Math.floor(5 + random() * 55) : 0,  // lama perangkat ON saat ruangan kosong
    iot: true,                                                             // sensor IoT (presence) terhubung?
    lampCtl: true,                                                         // ruangan bawaan sistem: kontrol lampu (Smart Switch) sudah terhubung sejak awal
    acCtl: true,                                                           // kontrol AC (Bardi Smart IR) sudah terhubung sejak awal
    get controllable() { return lampOk(this) && acOk(this); },            // kontrol lampu DAN AC keduanya bisa diakses? (True + False = False; gangguan teknis = False)
    // Energi hari ini TIDAK disimpan di sini: dibaca dari buku besar Energy (data.js) → satu sumber untuk semua grafik
    get kwhLamp() { return Energy.sum('lamp', this.id); },
    get kwhAc() { return Energy.sum('ac', this.id); },
  });
  const r = rooms[rooms.length - 1];
  r.short = r.type === 'Kelas' ? `RK.${Number(r.name.slice(-2))}` : r.type === 'Sidang' ? `RS.${r.name.slice(-1)}` :
    r.type === 'Perpustakaan' ? `PRP.${r.name.slice(-1)}` : r.type === 'Rapat' ? `RR.${r.name.slice(-1)}` : r.name;   // label singkat grafik
}

// 30 ruangan Gedung C (Dewi Sartika):
//   Lantai 1 : 2 Ruang Sidang · 2 Ruang Perpustakaan · 1 Ruang Rapat (Rapat 2)
//   Lantai 2–4 : 24 Ruang Kuliah (8 per lantai) · Lantai 5 : Ballroom
const classFloor = (n) => (n <= 8 ? 2 : n <= 16 ? 3 : 4);

for (let n = 1; n <= 24; n++) {
  const floor = classFloor(n);
  createRoom(`K-${pad2(n)}`, `Ruang Kuliah ${pad2(n)}`, 'Kelas', floor, `RK.${pad2(n)}.0${floor}.C`);   // id dipakai oleh data jadwal (data.js)
}
createRoom('SDG-1', 'Ruang Ujian Sidang 1',  'Sidang',       1, 'RS.01.01.C');
createRoom('SDG-2', 'Ruang Ujian Sidang 2',  'Sidang',       1, 'RS.02.01.C');
createRoom('PRP-1', 'Ruang Perpustakaan 1',  'Perpustakaan', 1, 'PRP.01.01.C');
createRoom('PRP-2', 'Ruang Perpustakaan 2',  'Perpustakaan', 1, 'PRP.02.01.C');
createRoom('RPT-2', 'Ruang Rapat 2',         'Rapat',        1, 'RR.02.01.C');      // Ruang Rapat 1 berada di gedung lain
createRoom('AUL',   'Ballroom',              'Ballroom',     5, 'AUL.01.05.C');
const SEED_ORDER = rooms.map((r) => r.id);   // urutan ruangan bawaan (dipakai memulihkan data tersimpan format lama)


/* =============================================================
   3. STATE (kondisi aplikasi)
   ============================================================= */
const saved = DB.load('settings', {});   // pengaturan tersimpan (localStorage)
const state = {
  tab: 'rooms',                          // halaman yang sedang tampil
  role: 'admin',                         // 'admin' | 'pimpinan' — diatur saat login (auth.js)
  recapInterval: saved.recapInterval || CONFIG.recapIntervals[1],   // interval rekap (menit)
  idleLimit: saved.idleLimit || CONFIG.idleMinutes.default,         // [TIMER-SET] interval sebelum sistem mematikan lampu & AC otomatis (menit)
  selectedId: null,                      // ruangan yang dibuka di pop-up
  ovCollapsed: false,                    // overview dilipat (default: terbuka di Ruangan, terlipat di halaman lain)
  ovOpen: null,                          // dropdown overview yang sedang terbuka (waste | offschedule | lost)
  notifOpen: new Set(),                  // id ruangan pada daftar notifikasi yang sedang di-expand
  expanded: new Set(),                   // id ruangan yang sedang di-expand pada daftar
  history: DB.load('history', []),       // log riwayat realtime (tersimpan)
  logSeq: 0, logSeen: 0,                 // penomoran log & penanda baris baru
  dlOpen: null, dlFormat: null,          // dropdown unduh rekapitulasi monitoring yang terbuka (id) & format terpilih (csv | xlsx | pdf)
};


/* =============================================================
   4. LOGIKA BISNIS  (inti sistem, mengikuti Tabel 5.5 proposal)
   ============================================================= */

/** Menentukan status ruangan: 'occupied' | 'empty' | 'lost' */
function getStatus(room) {
  if (room.presence === 'lost') return 'lost';                 // R7: sensor putus ≠ ruangan kosong
  // [TIMER-PAUSE] seseorang masuk saat timer pemadaman otomatis berjalan: timer dijeda, ruangan BELUM dianggap Occupied
  //               sampai orang tsb terbukti menetap (lihat runAutoOffTimer). Tanpa timer berjalan → Occupied seperti biasa (R1).
  if (room.presence === 'detected') return room.wasteTimer != null ? 'empty' : 'occupied';
  // R2: sensor tidak lagi mendeteksi orang → langsung Empty (pemborosan dimulai saat itu juga bila lampu/AC masih menyala)
  return 'empty';
}

/** Kegiatan terjadwal ruangan saat ini (jam simulasi). null jika tidak ada. */
const getSchedule = (room) => findSchedule(room.id, Clock.now, CONFIG.scheduleLeadMin);
/** Aktivitas di luar jam/hari kerja (tanpa nama kegiatan, bukan jadwal) */
const hasExtraActivity = (room) => hasOffHoursActivity(room.id, Clock.now, CONFIG.scheduleLeadMin);
/** Jam kerja = Senin–Jumat 07.00–17.00 */
const isWorkTime = () => !isWeekend(Clock.now) && Clock.isOpen();

/** Mengecek anomali/gangguan. Hasil: null | { kind: 'waste' | 'offschedule' | 'disruption', text }
 *  waste       : Empty + lampu/AC ON (dengan atau tanpa kegiatan terjadwal) → prioritas tinggi (R5)
 *  offschedule : ruangan Occupied + tidak ada kegiatan terjadwal (perangkat ON/OFF) → prioritas sedang;
 *                BELUM tentu pemborosan (bisa rapat/organisasi), jadi hanya minta verifikasi staf
 *  disruption  : sensor IoT tidak terhubung / terputus (R7) atau kontrol lampu dan/atau AC tidak bisa diakses (R6: satu saja putus sudah cukup), untuk semua status ruangan */
/* ----- Gangguan "Tidak terdeteksi" saat berjalan (runtime) -----
   r.fault: null | 'sensor' (sensor IoT terputus) | 'lamp' / 'ac' (kontrol tidak dapat diakses) | 'gateway' (kesalahan teknis: semua perangkat tidak merespons)
   Berbeda dengan sambungan perangkat (r.iot / r.lampCtl / r.acCtl) yang diatur admin lewat Edit ruangan. */
const FAULT_META = {
  sensor:  { label: 'Sensor IoT terputus',              start: 'Gangguan terdeteksi: sensor IoT terputus, kondisi ruangan tidak dapat dipantau',             end: 'Sensor IoT terhubung kembali' },
  lamp:    { label: 'Kontrol lampu tidak dapat diakses', start: 'Gangguan terdeteksi: kontrol lampu tidak merespons, lampu tidak dapat dikendalikan',     end: 'Kontrol lampu dapat diakses kembali' },
  ac:      { label: 'Kontrol AC tidak dapat diakses',    start: 'Gangguan terdeteksi: kontrol AC tidak merespons, AC tidak dapat dikendalikan',            end: 'Kontrol AC dapat diakses kembali' },
  gateway: { label: 'Kesalahan teknis (gateway)',        start: 'Kesalahan teknis: koneksi gateway terputus, sensor dan kontrol lampu/AC tidak merespons', end: 'Koneksi gateway pulih, sensor dan kontrol lampu/AC terhubung kembali' },
};
function lampOk(r) { return !!r.lampCtl && r.fault !== 'lamp' && r.fault !== 'gateway'; }       // kontrol lampu bisa dipakai saat ini?
function acOk(r)   { return !!r.acCtl && r.fault !== 'ac' && r.fault !== 'gateway'; }
const sensorDown = (r) => r.fault === 'sensor' || r.fault === 'gateway';
const controlText = (r) => (!lampOk(r) && !acOk(r) ? 'lampu dan AC' : !lampOk(r) ? 'lampu' : 'AC');
/** Teks penyebab gangguan yang sedang berlangsung (untuk notifikasi) */
const r_faultText = (r) => (r.fault === 'gateway' ? 'Kesalahan teknis: koneksi gateway terputus, sensor dan kontrol tidak merespons (R6/R7). Perlu pemeriksaan teknisi.'
  : r.fault === 'sensor' ? 'Sensor IoT terputus (R7), kondisi ruangan tidak dapat dipantau. Perlu pemeriksaan manual.' : '');
function getAlert(room) {
  if (!room.iot) return { kind: 'disruption', text: 'Sensor IoT belum terhubung (R7), ruangan tidak dapat dipantau. Perlu dipantau secara manual.' };   // tanpa sensor = Tidak terdeteksi
  const status = getStatus(room);
  const scheduled = !!getSchedule(room);

  if (status === 'lost') return { kind: 'disruption', text: r_faultText(room) || 'Sensor atau koneksi terputus (R7). Perlu pemeriksaan manual.' };

  const device = room.lampOn && room.acOn ? 'Lampu & AC' : room.lampOn ? 'Lampu' : 'AC';
  if (!room.controllable) {                                                        // kontrol lampu/AC tidak bisa diakses → Tidak terdeteksi, apa pun status & jadwalnya (R6)
    const kondisi = status === 'empty' ? 'kosong' : 'terisi';
    const perangkat = (room.lampOn || room.acOn) ? `${device} menyala` : "lampu dan AC mati";
    return { kind: 'disruption', text: `Kontrol ${controlText(room)} ${room.fault ? 'tidak merespons karena gangguan teknis' : 'tidak terhubung'} (R6), ruangan ${kondisi}${scheduled ? " (ada kegiatan terjadwal)" : ""}, ${perangkat}. Perlu dicek langsung.` };
  }
  if (status === 'empty' && (room.lampOn || room.acOn)) {                          // kosong + perangkat ON = pemborosan, baik ada jadwal maupun tidak
    const base = scheduled ? `Ruangan Empty padahal ada kegiatan terjadwal, ${device} masih menyala.` : `Ruangan Empty, ${device} masih menyala tanpa kegiatan terjadwal.`;
    return { kind: 'waste', text: base };
  }
  if (status === 'occupied' && !scheduled) {                                       // terisi tanpa jadwal, lampu/AC menyala maupun mati
    return { kind: 'offschedule', text: (room.lampOn || room.acOn) ? 'Ruangan terisi dengan lampu dan/atau AC menyala di luar jadwal.' : 'Ruangan terisi di luar jadwal (lampu dan AC mati).' };
  }
  return null;
}

const wasteKwh = (room) => Energy.waste(room.id);   // energi terbuang hari ini (dari buku besar energi)
const durText = (m) => m < 60 ? `${m} menit` : `${Math.floor(m / 60)} j ${m % 60} mnt`;
const timeText = (sch) => `${sch.start.replace(':', '.')}–${sch.end.replace(':', '.')}`;

const powerKw  = (r) => ((r.lampOn ? r.lampW : 0) + (r.acOn ? r.acW : 0)) / 1000;  // daya saat ini
const totalKwh = (r) => r.kwhLamp + r.kwhAc;                                       // energi hari ini
/** "X menit yang lalu"; mulai 60 menit menjadi "1 jam Y menit yang lalu" */
const agoText = (m) => {
  if (m < 1) return 'Baru saja';
  if (m < 60) return `${m} menit yang lalu`;
  const h = Math.floor(m / 60), r = m % 60;
  return `${h} jam${r ? ` ${r} menit` : ''} yang lalu`;
};
const lastSeenText = (r) => !r.iot ? 'Tidak terhubung' : warmingUp(r) ? '-' : (r.noSeen && r.presence === 'none') ? 'Belum ada aktivitas' : r.presence === 'detected' ? 'Baru saja' : r.presence === 'none' ? agoText(r.idleMinutes) : 'Terputus';
/** Kode ruangan + keterangan lokasi, mis. "RK.01.02.C Gedung Dewi Sartika Lantai 2" */
function codeText(r) { return `${r.code} Gedung Dewi Sartika Lantai ${r.floor}`; }
/** Sub-judul pop-up: kode + keterangan + tipe ruangan */
const roomSub = (r) => `${codeText(r)} · ${r.type}`;
const clockHM = (d) => `${pad2(d.getHours())}.${pad2(d.getMinutes())}`;

/** Ruangan baru: 5 menit (jam simulasi) pertama setelah sensor IoT disambungkan sensor belum mendeteksi apa pun */
const WARMUP_MIN = 5;
function warmingUp(r) { return !!(r.since && r.iot && r.iotAt && Clock.now.getTime() - r.iotAt < WARMUP_MIN * 60000); }

/** Kode sensor untuk riwayat/rekap: 1 = terhubung, 0 = terputus (gangguan), 2 = tidak terhubung (belum/di-putus dari sistem) */
const sensorCode = (r) => (!r.iot ? 2 : r.presence === 'lost' ? 0 : 1);

/** Mencatat kapan anomali ruangan pertama kali muncul (jam simulasi) dan sudah berapa menit berlangsung */
function syncAlert(r) {
  const a = getAlert(r), kind = a ? a.kind : null;
  if (r.alertKind === undefined) {                       // data awal: anggap sudah berlangsung sebelum halaman dibuka
    r.alertKind = kind;
    const nowMin = Clock.now.getHours() * 60 + Clock.now.getMinutes();
    const extra = kind === 'offschedule' ? extraEvents(r, Clock.now).filter((x) => nowMin >= x.s && nowMin < x.e) : [];   // aktivitas malam/akhir pekan: anomali mulai saat aktivitasnya mulai
    r.alertMin = !kind ? 0 : getStatus(r) === 'empty' && (r.lampOn || r.acOn) ? r.emptyOnMinutes
      : extra.length ? nowMin - Math.min(...extra.map((x) => x.s)) : Math.min(r.sinceMinutes, 45);
    r.alertSince = kind ? clockHM(new Date(Clock.now.getTime() - r.alertMin * 60000)) : null;
    r.alertAt = kind ? Clock.stamp(r.alertMin) : null;
  } else if (r.alertKind !== kind) {                     // jenis anomali berubah / hilang / baru muncul → dicatat di Riwayat & Rekap dengan waktu yang sama
    if (r.alertKind) addHistory(r, `Anomali berakhir: ${ALERT_META[r.alertKind].label} (kondisi kembali normal)`);
    if (kind) addHistory(r, `Anomali terdeteksi: ${ALERT_META[kind].label}`);
    r.alertKind = kind; r.alertMin = 0; r.alertSince = kind ? clockHM(Clock.now) : null; r.alertAt = kind ? Clock.stamp() : null;
  }
  return kind;
}


/* =============================================================
   5. AKSI
   ============================================================= */

/** Catat satu kejadian ke log riwayat. `who` = objek ruangan (disertai kondisi saat itu) atau teks (mis. 'Sistem'). */
function addHistory(who, message, offsetMin = 0) {
  const r = typeof who === 'string' ? null : who;
  const a = r ? getAlert(r) : null, sch = r ? getSchedule(r) : null;
  state.history.unshift({
    id: ++state.logSeq, time: Clock.stamp(offsetMin), room: r ? r.name : who, roomId: r ? r.id : '', message,
    status: r ? getStatus(r) : '', title: sch ? sch.title : '', lamp: r ? +r.lampOn : null, ac: r ? +r.acOn : null,
    sensor: r ? sensorCode(r) : null, kind: a ? a.kind : '',
  });
  state.history.length = Math.min(state.history.length, 3000);  // simpan maksimal 3000 kejadian (±2 hari aktivitas normal)
  DB.save('history', state.history);
  const h = state.history[0];                                    // kejadian yang sama juga masuk rekap monitoring (timestamp sama persis)
  Monitoring.addEvent([h.time, h.roomId, h.room, r ? r.code : '', message, h.status, h.title, h.lamp, h.ac, h.sensor, h.kind]);
}

/** Kondisi ruangan yang dipantau perubahannya secara realtime */
const snapRoom = (r) => ({ status: getStatus(r), lamp: r.lampOn, ac: r.acOn, sensor: r.presence !== 'lost', title: (getSchedule(r) || {}).title || '' });

/** Bandingkan kondisi ruangan dengan kondisi sebelumnya; setiap perubahan (sensor, status, lampu, AC, jadwal) masuk log */
function trackChanges(r) {
  const cur = snapRoom(r), p = r.prevSnap;
  r.prevSnap = cur;
  if (!p) return;
  if (p.sensor !== cur.sensor) addHistory(r, cur.sensor ? 'Sensor tersambung kembali' : 'Sensor terputus, kondisi ruangan tidak dapat dipantau');
  if (p.status !== cur.status) {
    r.sinceMinutes = 0;
    addHistory(r, cur.status === 'empty' ? 'Status berubah ke Empty (sensor tidak lagi mendeteksi aktivitas)' : `Status berubah ke ${STATUS_LABEL[cur.status]}`);
  }
  if (p.lamp !== cur.lamp) addHistory(r, cur.lamp ? 'Lampu menyala' : 'Lampu mati');
  if (p.ac !== cur.ac) addHistory(r, cur.ac ? 'AC menyala' : 'AC mati');
  if (p.title !== cur.title) addHistory(r, cur.title ? `Kegiatan terjadwal dimulai: ${cur.title}` : `Kegiatan terjadwal selesai: ${p.title}`);
}

function showToast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => el.classList.remove('show'), 2600);
}

/** Kontrol jarak jauh: device = 'lamp' | 'ac', turnOn = true | false */
function setDevice(roomId, device, turnOn) {
  const room = rooms.find((r) => r.id === roomId);
  const name = device === 'lamp' ? 'Lampu' : 'AC';
  const key = device === 'lamp' ? 'lampOn' : 'acOn';

  if (!ROLES[state.role].canControl) { showToast('Ditolak: peran tidak berwenang'); return; }           // BR-7
  if (!(device === 'lamp' ? lampOk(room) : acOk(room))) {
    const why = (device === 'lamp' ? room.lampCtl : room.acCtl) ? 'kontrol tidak merespons (gangguan teknis)' : 'kontrol tidak terhubung';
    showToast(`Perintah ditolak: ${why}`);
    addHistory(room, `Perintah ${name} ${turnOn ? 'ON' : 'OFF'} oleh admin ditolak, ${why}`);
    syncAlert(room);
    render();
    return;
  }
  room[key] = turnOn;
  if (!room.lampOn && !room.acOn) {
    room.devOnMin = 0;
    clearAutoOffTimer(room);                      // [TIMER-ADMIN] admin mematikan lampu & AC sebelum timer habis → timer direset & tidak dijalankan
  }
  addHistory(room, `${name}${turnOn ? ' dinyalakan' : ' dimatikan'} oleh ${state.role === 'admin' ? 'admin' : 'staf'} lewat kontrol jarak jauh (verifikasi sesuai)`);
  syncAlert(room);                                // anomali yang selesai karena tindakan ini langsung dicatat & hilang dari halaman Anomali
  room.prevSnap = snapRoom(room);                 // sudah tercatat, jangan dicatat ulang oleh pemantau perubahan
  showToast(`${name} ${turnOn ? 'ON' : 'OFF'} berhasil, status terverifikasi`);
  render();
}

/* ---------- Animasi buka/tutup (slide untuk kartu yang mengembang, fade untuk menu) ---------- */
const REDUCED_MOTION = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
function slideOpen(el) {                                       // kartu/semi-card mengembang: geser turun halus
  if (!el || REDUCED_MOTION) return;
  const cs = getComputedStyle(el), h = el.scrollHeight;
  el.style.overflow = 'hidden';
  el.animate([{ height: '0px', paddingTop: '0px', paddingBottom: '0px', opacity: 0 },
    { height: `${h}px`, paddingTop: cs.paddingTop, paddingBottom: cs.paddingBottom, opacity: 1 }],
  { duration: 280, easing: 'cubic-bezier(.2,.7,.2,1)' }).onfinish = () => { el.style.overflow = ''; };
}
function slideClose(el, done) {                                // kartu/semi-card mengecil kembali: geser naik halus, lalu selesai
  if (!el || REDUCED_MOTION) { done(); return; }
  const cs = getComputedStyle(el);
  el.style.overflow = 'hidden';
  el.animate([{ height: `${el.offsetHeight}px`, paddingTop: cs.paddingTop, paddingBottom: cs.paddingBottom, opacity: 1 },
    { height: '0px', paddingTop: '0px', paddingBottom: '0px', opacity: 0 }],
  { duration: 240, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'forwards' }).onfinish = done;
}
function fadeOutThen(el, done, ms = 150) {                     // menu dropdown ditutup: fade out singkat
  if (!el || REDUCED_MOTION) { done(); return; }
  el.style.pointerEvents = 'none';
  el.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-4px)' }], { duration: ms, easing: 'ease', fill: 'forwards' }).onfinish = done;
}
/** Tutup dropdown "Lihat ruangan" di Overview dengan fade out */
function closeOvMenu() {
  if (!state.ovOpen) return;
  const m = document.querySelector('#kpi .ov-menu');
  fadeOutThen(m, () => { state.ovOpen = null; renderKpi(); });
  const dd = m && m.closest('.ov-dd'); if (dd) dd.classList.remove('open');   // panah langsung berbalik
}
const notifSliding = new Set();

function openModal(roomId)  { state.selectedId = roomId; $('#modal').classList.add('active'); renderModal(); }
function closeModal()       { state.selectedId = null;   $('#modal').classList.remove('active'); }
/** Dropdown unduh rekapan: langkah 1 = pilih format, langkah 2 = pilih rentang waktu */
/** Dropdown unduh rekap energi: tampilkan langkah 1 (format) atau langkah 2 (tahun) */
function edlPane(dd, fmt) {
  dd.dataset.format = fmt || '';
  dd.querySelector('.dl-pane-format').hidden = !!fmt;
  dd.querySelector('.dl-pane-period').hidden = !fmt;
  dd.querySelector('.dl-format-label').textContent = fmt ? `.${fmt}` : '';
}
function syncDownloadMenu() {                       // berlaku untuk semua dropdown rekap monitoring (Admin & Pimpinan)
  document.querySelectorAll('.dl-dd[data-recap]').forEach((dd) => {
    const open = state.dlOpen === dd.id, fmt = open ? state.dlFormat : null;
    dd.classList.toggle('open', open);
    if (!open) return;                                 // sedang menutup (fade out): isi menu dibiarkan apa adanya
    dd.querySelector('.dl-pane-format').hidden = !!fmt;
    dd.querySelector('.dl-pane-period').hidden = !fmt;
    dd.querySelector('.dl-format-label').textContent = fmt ? `.${fmt}` : '';
  });
  const dd = state.dlOpen && $(`#${state.dlOpen}`);
  if (dd && state.dlFormat) dd.querySelectorAll('.dl-pane-period [data-period]').forEach((btn) => {   // kerapatan data per rentang (berbeda untuk tiap format)
    const g = recapGranularity(recapRange(btn.dataset.period).days, state.dlFormat);
    btn.querySelector('[data-gran]').textContent = g.stride > 1 ? `per ${g.stride} hari` : g.step >= 60 ? `per ${g.step / 60} jam` : `per ${g.step} menit`;   // keterangan singkat
  });
}
/** Mengembalikan Overview ke keadaan awal (terbuka, terlihat) — dipakai saat masuk dari halaman login */
function resetOverview() {
  const wrap = $('#ov-wrap'); if (!wrap) return;
  clearTimeout(ovTimer); ovLeaving = false;
  wrap.classList.remove('gone', 'leaving', 'entering', 'noanim', 'collapsed', 'no-hint'); wrap.removeAttribute('style');
  wrap.classList.add('settled'); wrap.dataset.init = '1';
  state.ovCollapsed = false; state.ovOpen = null;
}
const OV_TABS = ['rooms', 'notif'];                  // hanya dua halaman ini yang punya Overview
let ovLeaving = false, ovTimer = null;
function goToTab(tab) {
  const hadOv = OV_TABS.includes(state.tab), hasOv = OV_TABS.includes(tab);
  const wrap = $('#ov-wrap');
  clearTimeout(ovTimer);                                          // batalkan animasi sebelumnya bila user pindah cepat
  ovLeaving = false; wrap.classList.remove('leaving', 'entering', 'noanim', 'no-hint'); wrap.removeAttribute('style');

  const prevCollapsed = state.ovCollapsed;
  if (tab !== state.tab) notifRendered = false;                   // masuk ke Anomali dari halaman lain: pakai animasi masuk halaman, bukan animasi notifikasi baru
  state.tab = tab; state.ovOpen = null;
  if (tab === 'recap') state.logSeen = state.logSeq;
  if (hasOv) state.ovCollapsed = tab !== 'rooms';                 // Ruangan: terbuka · Anomali: terlipat
  else if (hadOv) { state.ovCollapsed = true; ovLeaving = true; } // menuju halaman tanpa Overview: lipat + geser keluar bersamaan

  const wasGone = wrap.classList.contains('gone');
  if (hadOv && !hasOv && !prevCollapsed) wrap.classList.add('no-hint');   // dari Overview terbuka: teks ringkasan tidak boleh muncul sama sekali
  if (hasOv) wrap.classList.remove('gone');
  render();
  playEnter(hadOv || hasOv, hasOv && !hadOv && tab === 'notif');   // Overview tidak ikut animasi pop-up; ia punya animasi geser sendiri

  if (hadOv && !hasOv) {                                          // ---- keluar: minimize + slide out tanpa jeda ----
    requestAnimationFrame(() => {
      wrap.style.height = wrap.offsetHeight + 'px';
      wrap.classList.add('leaving'); void wrap.offsetHeight;
      wrap.style.height = '0px'; wrap.style.marginBottom = '0px'; wrap.style.opacity = '0'; wrap.style.transform = 'translateY(-18px)';
      ovTimer = setTimeout(() => { wrap.classList.add('gone'); wrap.classList.remove('leaving'); wrap.removeAttribute('style'); ovLeaving = false; }, 520);
    });
  } else if (hasOv && wasGone) {                                  // ---- masuk: slide in sebagai bar, Ruangan langsung expand ----
    const openAfter = !state.ovCollapsed;                         // Ruangan: true · Anomali: false
    if (openAfter) wrap.classList.add('no-hint');                 // masuk langsung terbuka: tanpa teks ringkasan
    wrap.classList.add('noanim');                                 // matikan transisi agar tinggi akhir terukur benar
    wrap.classList.toggle('collapsed', !openAfter); void wrap.offsetHeight;
    const full = wrap.offsetHeight;                               // tinggi akhir (Ruangan: terbuka penuh · Anomali: bar)
    wrap.classList.add('collapsed'); wrap.classList.remove('settled');
    wrap.style.height = '0px'; wrap.style.marginBottom = '0px'; wrap.style.opacity = '0'; wrap.style.transform = 'translateY(-30px)';
    void wrap.offsetHeight;
    wrap.style.setProperty('--ov-dur', openAfter ? '.75s' : '1.3s');   // masuk dari halaman tanpa Overview dibuat lebih lambat & lembut (Anomali: card native ikut turun lebih pelan)
    wrap.classList.remove('noanim'); wrap.classList.add('leaving', 'entering');
    if (openAfter) wrap.classList.remove('collapsed');            // expand bersamaan dengan masuknya
    wrap.style.height = full + 'px'; wrap.style.marginBottom = ''; wrap.style.opacity = '1'; wrap.style.transform = 'translateY(0)';
    ovTimer = setTimeout(() => { wrap.classList.remove('leaving', 'entering', 'no-hint'); wrap.removeAttribute('style'); if (openAfter) wrap.classList.add('settled'); }, openAfter ? 800 : 1350);
  }
}
function saveSettings()     { DB.save('settings', { idleLimit: state.idleLimit, recapInterval: state.recapInterval }); }

/** Mencatat kondisi SEMUA ruangan ke rekap monitoring (dipanggil sesuai interval) */
function recordMonitoring() {
  const t = Clock.stamp();
  Monitoring.add(rooms.map((r) => {
    const a = getAlert(r), sch = getSchedule(r);
    return [t, r.id, getStatus(r), sch ? sch.title : '', r.lampOn ? 1 : 0, r.acOn ? 1 : 0, sensorCode(r), a ? a.kind : ''];
  }));
}


/* =============================================================
   6. RENDER (data → HTML)
   render() dipanggil setiap ada perubahan; hanya halaman aktif yang digambar ulang.
   ============================================================= */

function render() {
  if (state.tab === 'recap' && !ROLES[state.role].canRecap) state.tab = 'rooms';   // Pimpinan tidak punya akses rekap
  renderNav();
  renderKpi();
  syncOverviewFold();
  $('#user-role').textContent = ROLES[state.role].label;

  const pages = {
    rooms: renderRooms, notif: renderNotif,
    recap: renderRecap, energy: renderEnergy, settings: renderSettings,
  };
  pages[state.tab]();
  renderModal();
}

/** Menggambar tampilan sesuai peran yang login (renderLeader ada di leader.js) */
function renderView() { if (state.role === 'pimpinan') renderLeader(); else render(); }

/* ----- Sidebar ----- */
function renderNav() {
  const alertCount = rooms.filter(getAlert).length;
  const item = (tab, label, iconName) => `
    <button class="nav-item ${tab === state.tab ? 'active' : ''}" data-action="go" data-tab="${tab}">
      ${icon(iconName, 26)}${label}${tab === 'notif' && alertCount ? `<i class="badge">${alertCount}</i>` : ''}
    </button>`;

  $('#nav-main').innerHTML = item('rooms', 'Ruangan', 'grid') + item('notif', 'Anomali', 'alert') +
                             (ROLES[state.role].canRecap ? item('recap', 'Riwayat dan Rekap', 'table') : '') + item('energy', 'Energi', 'bolt');
  $('#nav-bottom').innerHTML = item('settings', 'Pengaturan', 'gear') +
    `<button class="nav-item" data-action="logout">${icon('logout', 26)}Keluar</button>`;

  $('#page-title').textContent = PAGE_TITLE[state.tab];
  $('#energy-date').hidden = state.tab !== 'energy'; updateEnergyDate();
  $('#energy-dl').hidden = state.tab !== 'energy';                    // dropdown unduh rekapitulasi energi
  if (state.tab !== 'energy') $('#energy-dl').classList.remove('open');
  document.querySelectorAll('.tab').forEach((el) => el.classList.toggle('active', el.id === `tab-${state.tab}`));
}

/** Memutar animasi masuk (card pop-up + isi card fade-in). Hanya saat pindah menu, bukan tiap render ulang. */
let enterTimer = null;
function playEnter(ovStays, ovSlideIn) {
  const b = document.body;
  b.classList.remove('anim-enter'); void b.offsetWidth;
  b.classList.toggle('ov-stay', !!ovStays);
  b.classList.toggle('ov-slide-in', !!ovSlideIn);                 // Anomali: card native fade-in saja, turun mengikuti bar Overview            // reset agar animasi bisa diputar ulang
  b.classList.add('anim-enter');
  clearTimeout(enterTimer);
  enterTimer = setTimeout(() => { b.classList.remove('anim-enter'); b.classList.remove('ov-stay', 'ov-slide-in'); }, 3500);   // cukup untuk fade card Anomali (2,6 dtk + jeda berurutan)
}

/** Menyinkronkan keadaan lipat/buka overview (animasi dijalankan CSS lewat class) */
function syncOverviewFold() {
  const wrap = $('#ov-wrap'); if (!wrap) return;
  const collapsed = state.ovCollapsed;
  wrap.classList.toggle('collapsed', collapsed);
  if (!wrap.dataset.init) { wrap.dataset.init = '1'; wrap.classList.toggle('settled', !collapsed); }   // keadaan awal tanpa animasi
  if (collapsed) wrap.classList.remove('settled');                                                    // dropdown boleh keluar kotak hanya saat terbuka penuh
  $('#ov-bar').setAttribute('aria-expanded', String(!collapsed));
  const n = rooms.filter(getAlert).length;
  $('#ov-bar-hint').textContent = n ? `${n} ruangan dengan anomali · ${rooms.length} ruangan terdaftar` : `${rooms.length} ruangan terdaftar`;   // disembunyikan lewat CSS saat terbuka (fade)
  if (!OV_TABS.includes(state.tab) && !ovLeaving) wrap.classList.add('gone');                          // halaman tanpa Overview
  ['settings', 'recap', 'energy'].forEach((t) => document.body.classList.toggle(`page-${t}`, state.tab === t));   // kelas halaman (dipakai CSS, mis. durasi animasi card)
}

/* ----- Overview (admin): 3 kartu peringatan (hierarki tinggi, dropdown ruangan) + 3 kartu ringkasan ----- */
function renderKpi() {
  const html = overviewHtml(true);
  const box = $('#kpi');
  if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }   // gambar ulang hanya jika berubah (menu tidak berkedip)
}

/** Isi Overview (dipakai Admin dan Pimpinan, logika sama persis). withMenu=false → tanpa dropdown "Lihat ruangan"
 *  (Pimpinan hanya melihat, tidak bisa membuka/mematikan ruangan anomali). */
/** Daftar ruangan tiap kartu Overview (urutan = urutan ruangan terdaftar) */
function overviewLists() {
  const hasDevice = (r) => r.lampOn || r.acOn;
  const status = (r) => getStatus(r);
  return {
    // Semua daftar mengikuti getAlert() agar sama persis dengan halaman Anomali, Riwayat, dan Rekap
    waste:       rooms.filter((r) => (getAlert(r) || {}).kind === 'waste'),          // kosong + AC/lampu menyala, kontrol tersedia
    offschedule: rooms.filter((r) => (getAlert(r) || {}).kind === 'offschedule'),    // terisi tanpa jadwal (perangkat ON/OFF), kontrol tersedia
    lost:        rooms.filter((r) => (getAlert(r) || {}).kind === 'disruption'),     // sensor tidak terhubung atau putus / kontrol lampu-AC (salah satu pun) tidak bisa diakses / kesalahan teknis
    onSchedule:  rooms.filter((r) => status(r) === 'occupied' && getSchedule(r) && !getAlert(r)),
    // Kosong = Empty dengan lampu dan AC mati (Empty dengan perangkat menyala atau kontrol tidak bisa diakses sudah dihitung di Pemborosan / Tidak Terdeteksi)
    empty:       rooms.filter((r) => status(r) === 'empty' && !hasDevice(r) && !getAlert(r)),
  };
}

function overviewHtml(withMenu) {
  const lists = overviewLists();
  // Pimpinan (tanpa dropdown): angka bisa di-hover untuk melihat daftar ruangan (kecuali Total Ruangan Terdaftar)
  const num = (key, n) => (withMenu || !key ? `${n}` : `<span class="ov-peek" data-ov="${key}">${n}</span>`);

  // Kartu peringatan: tombol dropdown selalu ada; jika tidak ada ruangan, dropdown tidak menampilkan apa pun
  const alertCard = (key, title, desc) => {
    const list = lists[key];
    const open = withMenu && state.ovOpen === key && list.length > 0;
    return `
    <div class="ov-card ov-alert ${key}">
      <h3>${title}</h3>
      <div class="ov-big">${num(key, list.length)}<small>ruangan</small></div>
      <p class="ov-desc">${desc}</p>
      ${withMenu ? `<div class="ov-dd ${open ? 'open' : ''}">
        <button type="button" class="ov-dd-btn" data-action="ov-toggle" data-key="${key}" aria-expanded="${open}">
          <span>Lihat ruangan</span><span class="ov-caret">▾</span>
        </button>
        ${open ? `<ul class="ov-menu">${list.map((r) =>
          `<li><button type="button" data-action="open" data-id="${r.id}"><span>${esc(r.name)}</span><small>${esc(r.code.split(' ')[0])}</small></button></li>`).join('')}</ul>` : ''}
      </div>` : ''}
    </div>`;
  };
  const statCard = (title, number, sub, cls = '', key = '') => `
    <div class="ov-card ov-stat ${cls}">
      <div class="ov-title">${title}</div>
      <b class="ov-num">${num(key, number)}</b>
      <div class="ov-sub">${sub}</div>
    </div>`;

  const html = `
    <div class="ov-alerts">
      ${alertCard('waste', 'Pemborosan', 'Ruangan kosong dengan AC dan/atau lampu masih menyala.')}
      ${alertCard('offschedule', 'Penggunaan Ruangan Di Luar Jadwal', 'Ruangan terisi dengan/tanpa AC dan/atau lampu menyala tanpa sinkronisasi dengan jadwal kelas.')}
    </div>
    <div class="ov-stats">
      ${alertCard('lost', 'Tidak Terdeteksi', 'Sensor belum terhubung atau terputus, kontrol lampu atau AC tidak bisa diakses, atau ada kesalahan teknis.')}
      ${statCard('Ruangan Digunakan Sesuai Jadwal', lists.onSchedule.length, 'ruangan', 'ok', 'onSchedule')}
      ${statCard('Ruangan Kosong', lists.empty.length, 'ruangan', 'idle', 'empty')}
      ${statCard('Total Ruangan Terdaftar', rooms.length, 'Gedung C (Dewi Sartika)')}
    </div>`;
  return html;
}

/* ----- Halaman 1: Ruangan ----- */
function activityHtml(room) {
  const sch = getSchedule(room);
  if (sch) return `<div class="room-activity"><b>${esc(sch.title)}</b><span>${timeText(sch)}${sch.upcoming ? ' · segera mulai' : ''}</span></div>`;
  return `<div class="room-activity"><b>Tidak ada kegiatan terjadwal</b>${room.presence === 'detected' ? '<span class="text-yellow">Aktivitas di luar jadwal, perlu verifikasi.</span>' : ''}</div>`;
}

/** Tombol slide ON/OFF: hijau = menyala, merah = mati. Satu tombol menggantikan pasangan "Matikan/Nyalakan". */
function switchHtml(room, device, label, iconName, size = 22) {
  const wired = device === 'lamp' ? room.lampCtl : room.acCtl;           // kontrol terhubung ke sistem?
  const linked = device === 'lamp' ? lampOk(room) : acOk(room);          // bisa dipakai saat ini? (gangguan teknis = tidak)
  const on = (wired || linked) && (device === 'lamp' ? room.lampOn : room.acOn);
  const disabled = ROLES[state.role].canControl && linked ? '' : 'disabled';
  return `
    <div class="switch-row ${device} ${linked ? '' : 'nolink'}" ${linked ? '' : `title="Kontrol ${label} ${wired ? 'tidak merespons (gangguan)' : 'belum terhubung'}"`}>
      <span class="switch-label">${icon(iconName, size)}${label}${linked ? '' : `<small>${wired ? 'gangguan' : 'tidak terhubung'}</small>`}</span>
      <span class="switch-state ${on ? 'on' : 'off'}">${on ? 'ON' : 'OFF'}</span>
      <button type="button" class="switch ${on ? 'on' : 'off'}" role="switch" aria-checked="${on}"
        aria-label="${label} ${esc(room.name)}" ${disabled}
        data-action="device" data-id="${room.id}" data-device="${device}"><i></i></button>
    </div>`;
}

function roomCardHtml(room) {
  const status = getStatus(room);
  const alert = getAlert(room);
  const cardClass = alert ? ALERT_META[alert.kind].card : !room.iot ? 'unlinked' : status;        // warna tepi kartu
  const pillClass = alert && alert.kind === 'waste' ? 'anomaly' : !room.iot ? 'unlinked' : status; // warna badge status

  return `
    <div class="room-card ${cardClass}">
      <div class="room-head">
        <b class="room-name">${esc(room.name)}</b>
        <span class="pill ${pillClass}">● ${STATUS_LABEL[status]}</span>
      </div>
      <div class="room-code">${esc(codeText(room))}</div>
      ${activityHtml(room)}
      <div class="switches">
        ${switchHtml(room, 'lamp', 'Lampu', 'bulb')}
        ${switchHtml(room, 'ac', 'AC', 'snow')}
      </div>
      <div class="room-footer">Sensor<span>${lastSeenText(room)}</span>
        <button class="btn small" data-action="open" data-id="${room.id}">Detail</button></div>
    </div>`;
}

/** Satu baris daftar ruangan; klik untuk expand menjadi kartu */
function roomRowHtml(room) {
  const status = getStatus(room);
  const alert = getAlert(room);
  const open = state.expanded.has(room.id);
  const rowClass = alert ? ALERT_META[alert.kind].card : !room.iot ? 'unlinked' : status;
  const pillClass = alert && alert.kind === 'waste' ? 'anomaly' : !room.iot ? 'unlinked' : status;
  const dot = (on, label) => `<span class="dev-dot ${on ? 'on' : 'off'}" title="${label} ${on ? 'ON' : 'OFF'}">${label} <i></i></span>`;

  return `
    <div class="room-item ${rowClass} ${open ? 'open' : ''}">
      <button type="button" class="room-item-head" data-action="toggle" data-id="${room.id}" aria-expanded="${open}">
        <span class="chev">▸</span>
        <span class="ri-name"><b>${esc(room.name)}</b><small>${esc(codeText(room))}</small></span>
        <span class="ri-dev">${dot(room.lampOn, 'Lampu')}${dot(room.acOn, 'AC')}</span>
        <span class="pill ${pillClass}">● ${STATUS_LABEL[status]}</span>
      </button>
      ${open ? `<div class="room-item-body">${roomCardHtml(room)}</div>` : ''}
    </div>`;
}

function renderRooms() {
  const q = $('#search').value.toLowerCase();
  const type = $('#filter-type').value;
  const floor = $('#filter-floor').value;
  const status = $('#filter-status').value;

  const filtered = rooms.filter((r) =>
    (!q || (r.name + r.code).toLowerCase().includes(q)) &&
    (!type || r.type === type) &&
    (!floor || r.floor == floor) &&
    (!status || (status === 'alert' ? getAlert(r) : status === 'on' ? (r.lampOn || r.acOn) : getStatus(r) === status))
  );
  $('#room-grid').innerHTML = filtered.map(roomRowHtml).join('') || '<p class="note">Tidak ada ruangan sesuai filter.</p>';
}

/* ----- Halaman 2: Anomali (daftar anomali, dikelompokkan menurut prioritas; klik → semi-card) ----- */
/** Waktu anomali muncul (sama dengan waktu di Riwayat & Rekap): "HH.MM", atau "DD/MM HH.MM" bila bukan hari ini */
const alertTimeText = (r) => {
  if (!r.alertAt || r.alertAt.slice(0, 10) === Clock.dateKey()) return r.alertSince;
  const [, m, d] = r.alertAt.slice(0, 10).split('-');
  return `${d}/${m} ${r.alertSince}`;
};
function notifRowHtml(room, alert) {
  const sch = getSchedule(room);
  const open = state.notifOpen.has(room.id);
  const onoff = (v) => (v ? 'ON' : 'OFF');
  const meta = ALERT_META[alert.kind];
  const cardClass = meta.card;
  const pillClass = alert.kind === 'waste' ? 'anomaly' : alert.kind === 'offschedule' ? 'offschedule' : 'lost';
  syncAlert(room);

  const rows = [
    ['Status', `${STATUS_LABEL[getStatus(room)]} · Lampu ${onoff(room.lampOn)} · AC ${onoff(room.acOn)}`],
    ['Jadwal', sch ? `${esc(sch.title)} (${timeText(sch)})${getStatus(room) === 'empty' ? ', tetapi ruangan kosong' : ''}` : 'Tidak ada kegiatan terjadwal'],
    ['Aktivitas terdeteksi terakhir', room.presence === 'lost' ? 'Tidak diketahui' : lastSeenText(room)],
  ];
  if (getStatus(room) === 'empty' && (room.lampOn || room.acOn)) {
    rows.push(['Lampu dan AC ON saat kosong', agoText(room.emptyOnMinutes)]);
  } else if (room.lampOn || room.acOn) {
    rows.push(['Lampu dan AC ON', agoText(room.devOnMin || 0)]);
  }

  return `
    <div class="room-item ${cardClass} ${open ? 'open' : ''}">
      <button type="button" class="room-item-head" data-action="toggle-notif" data-id="${room.id}" aria-expanded="${open}">
        <span class="chev">▸</span>
        <span class="ri-name"><b>${esc(room.name)}${room.alertSince ? `<span class="ri-time" title="Waktu yang sama tercatat di Riwayat dan Rekap">${alertTimeText(room)}</span>` : ''}</b><small>${esc(codeText(room))}</small></span>
        <span class="pill ${pillClass}">● ${meta.label}</span>
      </button>
      ${open ? `<div class="room-item-body"><div class="notif-semi">
        <dl style="--n:${rows.length}">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
        <div class="notif-foot"><p>${SOLUTION[alert.kind]}</p>${alert.kind === 'waste'
          ? `<div class="notif-switches">${switchHtml(room, 'lamp', 'Lampu', 'bulb', 18)}${switchHtml(room, 'ac', 'AC', 'snow', 18)}</div>`   // Pemborosan: langsung matikan dari sini
          : `<button class="btn small" data-action="open" data-id="${room.id}">Detail</button>`}</div>
      </div></div>` : ''}
    </div>`;
}

/* Notifikasi per kategori diurutkan dari yang TERBARU (anomali paling baru muncul) di atas ke yang terlama di bawah.
   Notifikasi yang baru muncul masuk di posisi teratas dengan animasi turun, mendorong notifikasi lama ke bawah. */
const notifShown = new Set();      // `${kind}|${idRuangan}` yang sudah tampil pada render sebelumnya
let notifRendered = false;
function renderNotif() {
  const groups = [['waste', 'Pemborosan'], ['offschedule', 'Penggunaan ruangan di luar jadwal'], ['disruption', 'Tidak terdeteksi · Gangguan sensor / kontrol']];
  const alerts = rooms.map((room, i) => ({ room, i, alert: getAlert(room) })).filter((x) => x.alert);
  const age = (r) => (r.alertKind ? r.alertMin || 0 : 0);                  // menit sejak anomali muncul (kecil = terbaru)
  const fresh = new Set();
  $('#notif-list').innerHTML = groups.map(([kind, title]) => {
    const list = alerts.filter((x) => x.alert.kind === kind).sort((a, b) => age(a.room) - age(b.room) || a.i - b.i);
    return list.length ? `<h3 class="group-title">${title} (${list.length})</h3><div class="room-list">${list.map((x) => {
      const key = `${kind}|${x.room.id}`; fresh.add(key);
      const html = notifRowHtml(x.room, x.alert);
      return notifRendered && !notifShown.has(key) ? html.replace('class="room-item ', 'class="room-item notif-arrive ') : html;
    }).join('')}</div>` : '';
  }).join('') || '<p class="note">Tidak ada anomali atau gangguan aktif.</p>';
  notifShown.clear(); fresh.forEach((k) => notifShown.add(k)); notifRendered = true;
}

/* ----- Halaman: Riwayat dan Rekap -----
   Riwayat = log kejadian realtime (sensor, status, lampu/AC, jadwal, anomali) · Rekap = unduhan CSV per periode */

const RECAP_SHOW = 100;                 // maks. baris riwayat yang ditampilkan di halaman (seluruh riwayat tetap tersimpan & masuk rekapitulasi)
const RECAP_FIRST = 20;                 // langsung terlihat; sisanya (s.d. 80) di balik "Lihat lebih banyak"
let recapMore = false;
function renderRecap() {
  const roomId = $('#recap-room').value, status = $('#recap-status').value, kind = $('#recap-anomaly').value;
  const yr = String(Clock.now.getFullYear());                      // tampilan Riwayat dimulai ulang tiap 1 Januari 00.00 (catatan lama tetap di rekap)
  const rows = state.history.filter((h) => String(h.time).startsWith(yr) && (!roomId || h.roomId === roomId) && (!status || h.status === status) &&
    (!kind || (kind === 'any' ? h.kind : h.kind === kind)));

  $('#recap-info').textContent = `Rekaman sistem & sensor tersimpan tiap ${state.recapInterval} menit: ${Monitoring.rows.length} baris + ${Monitoring.events.length} kejadian`;
  syncDownloadMenu();
  // jumlah riwayat = semua yang tercatat (atau yang cocok dengan filter bila filter dipakai)
  $('#recap-count').textContent = `Menampilkan ${Math.min(rows.length, RECAP_SHOW)} terbaru dari ${rows.length} riwayat`;

  const dash = '–';
  const seen = state.logSeen;
  const rowHtml = (h) => {
    const has = h.status !== undefined && h.status !== '';
    return `<tr class="${h.id > seen ? 'log-new' : ''}">
      <td>${esc(h.time)}</td><td>${esc(h.room)}</td><td>${esc(h.message)}</td>
      <td>${has ? STATUS_LABEL[h.status] : dash}</td><td>${has ? (h.title ? esc(h.title) : dash) : dash}</td>
      <td>${has ? (h.lamp ? 'ON' : 'OFF') : dash}</td><td>${has ? (h.ac ? 'ON' : 'OFF') : dash}</td>
      <td>${has ? (h.sensor === 2 ? 'Tidak terhubung' : h.sensor ? 'Terhubung' : 'Terputus') : dash}</td><td>${h.kind ? ALERT_META[h.kind].label : dash}</td></tr>`;
  };
  // 20 terbaru langsung terlihat; 21–100 di balik tombol "Lihat lebih banyak" (lebih lama dari 100 hanya di rekapitulasi)
  const shown = rows.slice(0, RECAP_SHOW), rest = shown.slice(RECAP_FIRST);
  $('#recap-body').innerHTML = shown.slice(0, RECAP_FIRST).map(rowHtml).join('');
  $('#recap-more').innerHTML = rest.map(rowHtml).join('');
  $('#recap-more').hidden = !recapMore || !rest.length;
  const btn = $('#recap-more-btn');
  btn.hidden = !rest.length;
  btn.setAttribute('aria-expanded', String(recapMore));
  btn.innerHTML = recapMore ? 'Tampilkan lebih sedikit <span class="ov-caret">▴</span>' : 'Lihat lebih banyak <span class="ov-caret">▾</span>';
  state.logSeen = state.logSeq;                        // baris yang sudah tampil tidak berkedip lagi
}


/* ----- Halaman 4: Energi dan Laporan ----- */
// Satu baris grafik batang horizontal: bagian lampu (kuning) + bagian AC (biru)
const hbarHtml = (label, lamp, ac, max, valueText) => `
  <div class="hbar">
    <span>${esc(label)}</span>
    <div class="track"><i class="lamp" style="width:${lamp / max * 100}%" data-tip="${esc(label)} · Lampu: ${fmt2(lamp)} kWh"></i><i class="ac" style="width:${ac / max * 100}%" data-tip="${esc(label)} · AC: ${fmt2(ac)} kWh"></i></div>
    <b>${valueText}</b>
  </div>`;

let EP = '';                                       // awalan id elemen: '' = halaman Energi Admin, 'l-' = halaman Energi Pimpinan
const eq = (id) => $(`#${EP}${id}`);
function renderEnergy(prefix = '') {
  EP = prefix;
  renderHourlyChart();
  renderCategoryChart();
  renderWeeklyChart();
  renderTopRooms();
  renderEnergyPies();
  renderEnergyTable();
  EP = '';
}

/* Beban energi gedung per jam, 24 jam (00–23) = jumlah kWh semua ruangan pada jam itu, dibaca dari buku besar Energy.
   Jumlah seluruh batang = total hari ini = jumlah grafik kategori = jumlah tabel rincian = titik "hari ini" pada grafik 7 hari. */
function renderHourlyChart() {
  const values = Energy.hourly(rooms);
  const cur = Clock.now.getHours();
  const max = Math.max(...values.map((v) => v || 0), 0.001);
  const peak = Math.max(...values.map((v) => v || 0));

  eq('chart-hourly').innerHTML = values.map((v, h) => `
    <div class="${v !== null && v === peak && peak > 0 ? 'peak' : ''}" data-tip="${pad2(h)}.00 · ${v === null ? 'belum ada data' : fmt2(v) + ' kWh' + (h === cur ? ' (jam berjalan, termasuk proyeksi sisa jam bila kondisi sekarang bertahan)' : '')}">
      <i style="height:${v === null ? 0 : v / max * 120}px"></i>${pad2(h)}
    </div>`).join('');
}

function renderCategoryChart() {
  const types = Object.keys(CONFIG.deviceWatt);
  const sums = types.map((t) => {
    const group = rooms.filter((r) => r.type === t);
    return { type: t, lamp: group.reduce((s, r) => s + r.kwhLamp, 0), ac: group.reduce((s, r) => s + r.kwhAc, 0) };
  });
  const max = Math.max(...sums.map((s) => s.lamp + s.ac)) || 1;
  eq('chart-category').innerHTML = sums.map((s) => hbarHtml(s.type, s.lamp, s.ac, max, fmt1(s.lamp + s.ac))).join('');
}

function renderWeeklyChart() {
  // 7 hari terakhir (kemarin … hari ini), per tanggal sebenarnya; titik terakhir = hari ini sampai jam simulasi sekarang
  const ago = [6, 5, 4, 3, 2, 1, 0];
  const dates = ago.map((n) => { const d = new Date(Clock.now); d.setDate(d.getDate() - n); return d; });
  const days = dates.map((d, i) => DAY_SHORT[d.getDay()]);
  const kwh = ago.map((n) => rooms.reduce((s, r) => { const x = Energy.roomDay(r, n); return s + x.lamp + x.ac; }, 0));
  const W = 600, H = 230, L = 44, R = 16, T = 16, B = 30;
  const top = Math.ceil(Math.max(...kwh) / 50) * 50 || 50;                              // batas atas sumbu Y (kelipatan 50)
  const x = (i) => L + i * (W - L - R) / (kwh.length - 1);
  const y = (v) => T + (1 - v / top) * (H - T - B);

  const grid = [0, .25, .5, .75, 1].map((f) => {
    const gy = y(top * f);
    return `<line x1="${L}" x2="${W - R}" y1="${gy}" y2="${gy}" class="lc-grid"/><text x="${L - 6}" y="${gy + 3}" text-anchor="end" class="lc-axis">${Math.round(top * f)}</text>`;
  }).join('');
  const pts = kwh.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const area = `${L},${y(0)} ${pts} ${x(kwh.length - 1).toFixed(1)},${y(0)}`;
  const step = (W - L - R) / (kwh.length - 1);
  const dots = kwh.map((v, i) => `
    <g class="lc-pt" data-tip="${days[i]}${ago[i] === 0 ? ` (hari ini, s.d. ${clockHM(Clock.now)} + proyeksi sisa jam)` : ''} · ${fmt1(v)} kWh">
      <rect x="${x(i) - step / 2}" y="${T}" width="${step}" height="${H - T - B}" fill="transparent"/>
      <line x1="${x(i)}" x2="${x(i)}" y1="${T}" y2="${y(0)}" class="lc-cursor"/>
      <circle cx="${x(i)}" cy="${y(v)}" r="4" class="lc-dot"/>
    </g>
    <text x="${x(i)}" y="${H - 10}" text-anchor="middle" class="lc-axis">${days[i]}</text>`).join('');

  eq('chart-weekly').innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" class="linechart" role="img" aria-label="Grafik garis penggunaan energi listrik 7 hari">
      ${grid}<polygon points="${area}" class="lc-area"/><polyline points="${pts}" class="lc-line"/>${dots}
    </svg>`;

  const total = kwh.reduce((a, b) => a + b, 0);
  eq('saving-summary').innerHTML = `
    <div class="row"><span>Total penggunaan 7 hari</span><b>${fmt1(total)} kWh</b></div>
    <div class="row"><span>Rata-rata per hari</span><b>${fmt1(total / kwh.length)} kWh</b></div>
    <div class="row"><span>Estimasi emisi</span><b>${Math.round(total * CONFIG.emissionKgPerKwh)} kg CO₂</b></div>`;
}

function renderTopRooms() {
  const top = [...rooms].sort((a, b) => totalKwh(b) - totalKwh(a)).slice(0, 10);
  const max = totalKwh(top[0]) || 1;
  eq('top-rooms').innerHTML = top.map((r) => hbarHtml(r.name, r.kwhLamp, r.kwhAc, max, fmt1(totalKwh(r)))).join('');
}

/* kWh sesuai jadwal = total kWh lampu + AC hari ini − (kWh di luar jadwal + kWh pemborosan).
   Lampu & AC = seluruh pemakaian hari itu (termasuk jam berjalan); kolom anomali hanya menghitung kWh saat kondisi anomali. */
const schedKwh = (r) => Math.max(0, totalKwh(r) - Energy.off(r.id) - Energy.waste(r.id));
/* ----- Pie chart 10 ruangan teratas: pemborosan & penggunaan di luar jadwal -----
   Data = kolom yang sama dengan tabel rincian (Energy.waste / Energy.off, hari ini + proyeksi jam berjalan), digambar pada
   siklus render yang sama → selalu sinkron. Peringkat dihitung ulang tiap menit dari kondisi seluruh ruangan:
   ruangan di luar 10 besar yang nilainya melewati slice terkecil otomatis menggesernya, lalu naik peringkat bila terus membesar.
   Slice dimulai dari arah jam 12 searah jarum jam, dari nilai terbesar → terkecil. Slice terbesar = merah, lainnya putih. */
const PIE_CFG = {
  waste: { value: (r) => Energy.waste(r.id), color: '#8b0000', what: 'pemborosan', hover: 'pemborosan', empty: 'Belum ada pemborosan hari ini' },
  off:   { value: (r) => Energy.off(r.id),   color: '#8b0000', what: 'penggunaan di luar jadwal', hover: 'digunakan di luar jadwal', empty: 'Belum ada penggunaan di luar jadwal hari ini' },
};
function pieHtml(kind) {
  const cfg = PIE_CFG[kind];
  const all = rooms.map((r) => ({ r, v: cfg.value(r) })).filter((x) => x.v > 0.0005);
  const totalAll = all.reduce((s, x) => s + x.v, 0);
  const top = all.sort((a, b) => b.v - a.v || a.r.name.localeCompare(b.r.name, 'id', { numeric: true })).slice(0, 10);
  if (!top.length) return `<div class="pie-wrap pie-is-empty">                 <!-- kosong: ukuran & posisi sama dengan pie berisi data -->
    <svg viewBox="-10 -10 240 240" class="pie-svg" aria-hidden="true"><circle cx="110" cy="110" r="100" class="pie-none"/></svg>
    <div class="pie-leg pie-leg-empty">${cfg.empty}</div>
  </div>
  <p class="pie-note">Total ${cfg.what} gedung hari ini: <strong>0,00 kWh</strong> dari 0 ruangan</p>`;
  const sum = top.reduce((s, x) => s + x.v, 0), maxV = top[0].v, C = 110, R = 100;
  const pct = (v, t) => `${(v / t * 100).toFixed(1).replace('.', ',')}%`;
  let a0 = -Math.PI / 2;
  const items = top.map((x, i) => {
    const ang = x.v / sum * Math.PI * 2, a1 = a0 + ang, mid = a0 + ang / 2;
    const hot = Math.abs(x.v - maxV) < 0.0005;                       // nilai tertinggi (bila sama besar, semua yang tertinggi)
    const tip = `${i + 1}# - ${fmt2(x.v)}kWh ${cfg.hover}`;            // format hover: (peringkat)# - (jumlah energi)kWh …
    const style = `--dx:${(Math.cos(mid) * 7).toFixed(1)}px;--dy:${(Math.sin(mid) * 7).toFixed(1)}px;${hot ? `fill:${cfg.color}` : ''}`;
    const shape = top.length === 1 ? `<circle cx="${C}" cy="${C}" r="${R}"/>`
      : `<path d="M${C},${C} L${(C + R * Math.cos(a0)).toFixed(2)},${(C + R * Math.sin(a0)).toFixed(2)} A${R},${R} 0 ${ang > Math.PI ? 1 : 0} 1 ${(C + R * Math.cos(a1)).toFixed(2)},${(C + R * Math.sin(a1)).toFixed(2)} Z"/>`;
    a0 = a1;
    return { svg: `<g class="pie-slice ${hot ? 'hot' : ''}" data-i="${i}" style="${style}" data-tip="${tip}">${shape}</g>`,
      li: `<li data-i="${i}" data-tip="${tip}"><i class="${hot ? 'hot' : ''}" style="${hot ? `background:${cfg.color}` : ''}"></i><span>${esc(x.r.name)}</span><b>${fmt2(x.v)}</b><em>${pct(x.v, sum)}</em></li>` };
  });
  return `<div class="pie-wrap">
    <svg viewBox="-10 -10 240 240" class="pie-svg" role="img" aria-label="Pie chart 10 ruangan dengan ${cfg.what} tertinggi">${items.map((x) => x.svg).join('')}</svg>
    <ol class="pie-leg">${items.map((x) => x.li).join('')}</ol>
  </div>
  <p class="pie-note">Total ${cfg.what} gedung hari ini: <strong>${fmt2(totalAll)} kWh</strong> dari ${all.length} ruangan</p>`;
}
/** Kartu "Penanganan pemborosan oleh sistem". Angka masih placeholder (XXX / YYY) — nanti cukup ganti isi fungsi ini
 *  (mis. jumlah pemborosan yang dimatikan otomatis & estimasi kWh yang dihemat); tampilan ikut berubah sendiri. */
function wasteHandledStats() {
  const st = autoFixToday();
  return { count: st.count, kwh: st.kwh };
}
function autoHandledHtml() {
  const st = wasteHandledStats();
  return `
    <div class="auto-half">
      <p class="auto-lead">Sebanyak</p>
      <div class="auto-mid"><div class="auto-row"><b class="auto-num">${st.count}</b></div><span class="auto-per">pemborosan</span></div>
      <p class="auto-desc">Per hari ini yang sistem berhasil selesaikan secara otomatis</p>
    </div>
    <div class="auto-half">
      <p class="auto-lead">Total estimasi energi yang sistem berhasil hemat sebesar</p>
      <div class="auto-mid"><div class="auto-row"><b class="auto-num">${fmt2(st.kwh)}</b></div><span class="auto-per">kWh</span></div>
      <p class="auto-sub"><span>/ hari ini</span></p>
    </div>`;
}
/** Angka besar di kartu penanganan selalu satu baris: dikecilkan sampai muat lebar kolomnya (angka bisa berubah panjang) */
function fitAutoNums(box) {
  if (!box || !box.offsetParent) return;
  // "/ hari ini": di dasar kolom (sejajar baris terakhir keterangan kolom kiri), dibesarkan sampai memenuhi lebar kolom
  box.querySelectorAll('.auto-sub').forEach((el) => {
    el.style.fontSize = '13px';
    const desc = box.querySelector('.auto-desc'), maxH = desc ? desc.getBoundingClientRect().height : 60;
    let fs = 13;
    while (fs < 22) {                              // maks. 22px: cukup mengisi ruang tanpa terlalu besar
      el.style.fontSize = `${fs + 1}px`;
      // proporsi huruf normal; berhenti bila melebihi lebar kolom atau tinggi keterangan kiri
      if (el.firstElementChild.getBoundingClientRect().width > el.clientWidth + 0.5 || el.getBoundingClientRect().height > maxH) { el.style.fontSize = `${fs}px`; break; }
      fs++;
    }
    // garis bawah teks tepat sejajar dengan baris terakhir keterangan kolom kiri
    el.style.marginBottom = '0px';
    if (desc) {
      const last = (n) => { const r = document.createRange(); r.selectNodeContents(n); return [...r.getClientRects()].pop(); };
      const a = last(el), d = last(desc);
      if (a && d) el.style.marginBottom = `${(a.bottom - d.bottom).toFixed(2)}px`;
    }
  });
  box.querySelectorAll('.auto-num').forEach((el) => {
    const row = el.parentElement;
    el.style.fontSize = '';
    let fs = parseFloat(getComputedStyle(el).fontSize);
    while (row.scrollWidth > row.clientWidth + 1 && fs > 20) { fs -= 2; el.style.fontSize = `${fs}px`; }
    // angka besar = sorotan kartu: sebesar mungkin, tetapi seluruh isi kolom tetap muat dalam tinggi kotak
    const half = el.closest('.auto-half');
    while (half && half.scrollHeight > half.clientHeight + 1 && fs > 20) { fs -= 2; el.style.fontSize = `${fs}px`; }
  });
}
window.addEventListener('resize', () => { fitAutoNums($('#auto-handled')); fitAutoNums($('#l-auto-handled')); });
function renderEnergyPies() {
  if (eq('pie-waste')) eq('pie-waste').innerHTML = pieHtml('waste');
  if (eq('pie-off')) eq('pie-off').innerHTML = pieHtml('off');
  if (eq('auto-handled')) { const h = autoHandledHtml(); if (eq('auto-handled').dataset.html !== h) { eq('auto-handled').innerHTML = h; eq('auto-handled').dataset.html = h; } fitAutoNums(eq('auto-handled')); }
  syncPieLayout(EP);
  requestAnimationFrame(() => syncPieLayout(EP));     // ukur ulang setelah tata letak/font selesai (posisi pixel-perfect sejak tampil pertama)
}
/** Kedua pie selalu sejajar: bila satu pie sudah berisi data dan yang lain belum (masih kosong), pie kosong menyesuaikan
 *  ukuran & posisinya dengan pie yang berisi. Tinggi judul & area daftar disamakan dengan yang terbesar dari keduanya,
 *  sehingga lingkaran (210 px) berada di posisi yang sama. Dijalankan ulang saat render, ukuran layar berubah, dan font selesai dimuat. */
const eqP = (prefix, id) => document.getElementById(prefix + id);
function syncPieLayout(prefix = '') {
  // keterangan total di bawah pie: ukuran default bila muat 1 baris, dikecilkan bertahap sampai seluruh kalimat muat 1 baris
  [eqP(prefix, 'pie-waste'), eqP(prefix, 'pie-off')].forEach((box) => {
    const n = box && box.querySelector('.pie-note');
    if (!n || !n.offsetParent) return;
    n.style.fontSize = ''; n.style.whiteSpace = 'nowrap';
    let fs = parseFloat(getComputedStyle(n).fontSize);
    while (n.scrollWidth > n.clientWidth + 0.5 && fs > 8) { fs -= 0.25; n.style.fontSize = `${fs}px`; }
  });
  const cards = ['pie-waste', 'pie-off'].map((id) => $(`#${prefix}${id}`)).filter(Boolean).map((el) => el.closest('.pie-card'));
  if (cards.length < 2 || !cards[0].offsetParent) return;          // halaman tersembunyi: diukur saat ditampilkan
  const parts = (sel) => cards.map((c) => c.querySelector(sel)).filter(Boolean);
  ['h3', '.pie-leg'].forEach((sel) => {
    const els = parts(sel);
    els.forEach((el) => { el.style.minHeight = ''; });
    const sideBySide = Math.abs(cards[0].getBoundingClientRect().top - cards[1].getBoundingClientRect().top) < 4;
    if (!sideBySide) return;                                        // layar sempit: pie bertumpuk, tidak perlu disejajarkan
    const h = Math.max(...els.map((el) => el.getBoundingClientRect().height));
    els.forEach((el) => { el.style.minHeight = `${Math.ceil(h)}px`; });
  });
  // judul kartu "Penanganan pemborosan oleh sistem" sejajar dengan judul pie bila berada di baris yang sama
  const ah = cards[0].parentElement.querySelector('.auto-card h3');
  if (ah) {
    // judul kartu mengikuti judul pie persis: warna, jenis/ukuran/tebal huruf, tinggi baris, jarak bawah (tetap rata tengah)
    const ph = cards[0].querySelector('h3'), cs = getComputedStyle(ph);
    ['color', 'fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'marginTop', 'marginBottom', 'paddingTop'].forEach((k) => { ah.style[k] = cs[k]; });
    ah.style.minHeight = '';
    const h3 = cards[0].querySelector('h3');
    if (Math.abs(ah.getBoundingClientRect().top - h3.getBoundingClientRect().top) < 4) ah.style.minHeight = h3.style.minHeight || `${Math.ceil(h3.getBoundingClientRect().height)}px`;
  }
  // kedua keterangan memakai kotak baris yang sama tinggi → teks yang mengecil tetap di tengah, sejajar dengan keterangan pie pertama
  const notes = [eqP(prefix, 'pie-waste'), eqP(prefix, 'pie-off')].map((b) => b && b.querySelector('.pie-note')).filter((n) => n && n.offsetParent);
  notes.forEach((n) => { n.style.lineHeight = ''; n.style.marginTop = ''; });
  if (notes.length === 2 && Math.abs(notes[0].getBoundingClientRect().top - notes[1].getBoundingClientRect().top) < 60) {
    const lh = Math.max(...notes.map((n) => parseFloat(getComputedStyle(n).fontSize) * 1.5));
    notes.forEach((n) => { n.style.lineHeight = `${lh}px`; });
    const t0 = notes[0].getBoundingClientRect().top, t1 = notes[1].getBoundingClientRect().top;
    if (Math.abs(t0 - t1) > 0.1) notes[1].style.marginTop = `${10 + t0 - t1}px`;   // kunci ke posisi keterangan pie pertama
  }
  // kotak kartu penanganan: batas atas & bawah sama dengan isi pie di sebelahnya (atas daftar/pie, bawah teks total)
  const ab = cards[0].parentElement.querySelector('.auto-box');
  if (ab) {
    ab.style.height = '';
    const note = cards[0].querySelector('.pie-note'), wrap = cards[0].querySelector('.pie-wrap');
    if (note && wrap && Math.abs(ab.getBoundingClientRect().top - wrap.getBoundingClientRect().top) < 60) {
      const top = wrap.getBoundingClientRect().top, bottom = note.getBoundingClientRect().bottom;
      ab.style.marginTop = `${Math.round(top - ab.getBoundingClientRect().top + (parseFloat(ab.style.marginTop) || 0))}px`;
      ab.style.flex = 'none';
      ab.style.height = `${Math.round(bottom - top)}px`;
    } else { ab.style.marginTop = ''; ab.style.flex = ''; }
  }
  fitAutoNums(eqP(prefix, 'auto-handled'));
}
window.addEventListener('resize', () => { syncPieLayout(''); syncPieLayout('l-'); });
// animasi masuk halaman (transform) membuat ukuran terukur sementara meleset → ukur ulang setelah animasi selesai
['animationend', 'transitionend'].forEach((ev) => document.addEventListener(ev, (e) => {
  const pg = e.target.closest && e.target.closest('#l-page-energy, #tab-energy');
  if (pg && e.target.querySelector && (e.target.querySelector('.pie-grid-3') || e.target.closest('.pie-grid-3'))) syncPieLayout(pg.id === 'l-page-energy' ? 'l-' : '');
}));
// lebar baris pie bisa berubah tanpa event resize (mis. scrollbar muncul, halaman berganti) → ukur ulang otomatis
if (window.ResizeObserver) {
  const pieRO = new ResizeObserver((entries) => entries.forEach((e) => {
    const prefix = e.target.closest('#l-page-energy') ? 'l-' : '';
    if (e.target.dataset.w !== String(Math.round(e.contentRect.width))) { e.target.dataset.w = String(Math.round(e.contentRect.width)); syncPieLayout(prefix); }
  }));
  document.querySelectorAll('.pie-grid-3').forEach((g) => pieRO.observe(g));
}
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { syncPieLayout(''); syncPieLayout('l-'); });

// Pilihan pengurutan tabel rincian energi (default: urutan ruangan seperti di daftar ruangan)
const ENERGY_SORT = {
  order:    (rs) => rs,
  total:    (rs) => [...rs].sort((a, b) => totalKwh(b) - totalKwh(a)),
  totalAsc: (rs) => [...rs].sort((a, b) => totalKwh(a) - totalKwh(b)),
  lamp:     (rs) => [...rs].sort((a, b) => b.kwhLamp - a.kwhLamp),
  ac:       (rs) => [...rs].sort((a, b) => b.kwhAc - a.kwhAc),
  off:      (rs) => [...rs].sort((a, b) => Energy.off(b.id) - Energy.off(a.id)),
  waste:    (rs) => [...rs].sort((a, b) => Energy.waste(b.id) - Energy.waste(a.id)),
};

function renderEnergyTable() {
  if (!eq('energy-body')) return;                    // halaman Pimpinan tidak menampilkan tabel rincian
  const sorted = (ENERGY_SORT[eq('energy-sort').value] || ENERGY_SORT.order)(rooms);
  const sum = (f) => rooms.reduce((s, r) => s + f(r), 0);
  const total = sum(totalKwh);
  eq('energy-body').innerHTML = sorted.map((r) => `
    <tr><td>${esc(r.name)}</td><td>${esc(r.type)}</td><td>${fmt2(r.kwhLamp)}</td><td>${fmt2(r.kwhAc)}</td>
        <td>${fmt2(schedKwh(r))}</td><td>${fmt2(Energy.off(r.id))}</td><td>${fmt2(Energy.waste(r.id))}</td>
        <td><b>${fmt2(totalKwh(r))}</b></td></tr>`).join('') +
    `<tr><td><b>Total gedung</b></td><td></td><td><b>${fmt2(sum((r) => r.kwhLamp))}</b></td><td><b>${fmt2(sum((r) => r.kwhAc))}</b></td><td><b>${fmt2(sum(schedKwh))}</b></td><td><b>${fmt2(sum((r) => Energy.off(r.id)))}</b></td><td><b>${fmt2(sum((r) => Energy.waste(r.id)))}</b></td><td><b>${fmt2(total)}</b></td></tr>`;
}

/* ----- Halaman 5: Pengaturan ----- */
function renderSettings() {
  const canConfig = ROLES[state.role].canConfig;
  const slider = $('#idle-slider');
  slider.min = CONFIG.idleMinutes.min;
  slider.max = CONFIG.idleMinutes.max;
  slider.value = state.idleLimit;
  slider.disabled = !canConfig;                                     // BR-9: hanya Admin
  $('#idle-value').textContent = `${state.idleLimit} menit`;
  $('#idle-hint').innerHTML = canConfig
    ? `Saat sensor tidak lagi mendeteksi keberadaan seseorang, sistem akan mematikan lampu dan AC yang masih menyala secara otomatis setelah interval ini habis.<br>Admin dapat mengubah interval pada rentang ${CONFIG.idleMinutes.min}–${CONFIG.idleMinutes.max} menit.`
    : 'Hanya Admin Sistem yang dapat mengubah konfigurasi.';
  $('#recap-interval').value = state.recapInterval;
  $('#recap-interval').disabled = !canConfig;                         // hanya Admin
}

/* ----- Hapus rekapitulasi monitoring / riwayat / rekapitulasi energi: 1) peringatan  2) ketik kode verifikasi acak ----- */
const PURGE = {
  recap:   { noun: 'rekapitulasi monitoring', data: 'data rekapitulasi monitoring' },
  history: { noun: 'riwayat', data: 'data riwayat' },
  energy:  { noun: 'rekapitulasi energi', data: 'data rekapitulasi energi' },
};
const purge = { kind: null, code: '' };
function makePurgeCode() {
  const ch = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';                   // tanpa huruf/angka yang mirip (I, O, 0, 1)
  const buf = new Uint32Array(6);
  (window.crypto || window.msCrypto).getRandomValues(buf);
  return Array.from(buf, (v) => ch[v % ch.length]).join('');
}
function renderPurge(step) {
  const p = PURGE[purge.kind];
  $('#modal-purge-box').innerHTML = step === 1 ? `
    <h3>Hapus ${p.noun}</h3>
    <div class="er-warn" role="alert"><b>⚠ Peringatan:</b> Apakah anda yakin akan menghapus ${p.data} dalam sistem? Data yang sudah dihapus akan hilang secara permanen.</div>
    <div class="modal-actions"><button class="btn danger" type="button" data-action="purge-yes">Ya, saya yakin</button><button class="btn" type="button" data-action="purge-cancel">Batal</button></div>` : `
    <h3>Konfirmasi penghapusan ${p.noun}</h3>
    <p>Ketik kode verifikasi di bawah ini untuk melanjutkan.</p>
    <div class="purge-code" aria-label="Kode verifikasi">${purge.code}</div>
    <input id="purge-input" class="purge-input" type="text" maxlength="${purge.code.length}" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Ketik kode di atas">
    <p class="purge-err" id="purge-err" hidden>Kode tidak cocok. Periksa kembali.</p>
    <div class="modal-actions"><button class="btn danger" id="purge-confirm" type="button" data-action="purge-confirm" disabled>Hapus ${p.noun} permanen</button><button class="btn" type="button" data-action="purge-cancel">Batal</button></div>`;
  showLayer('#modal-purge', true);
  if (step === 2) setTimeout(() => $('#purge-input').focus(), 30);
}
function purgeAction(action, el) {
  if (action === 'purge-start') {
    if (!ROLES[state.role].canRecap) { showToast('Ditolak: peran tidak berwenang'); return; }
    purge.kind = el.dataset.kind; purge.code = ''; renderPurge(1);
  } else if (action === 'purge-yes') {
    purge.code = makePurgeCode(); renderPurge(2);
  } else if (action === 'purge-cancel') {
    purge.kind = null; purge.code = ''; showLayer('#modal-purge', false);
  } else if (action === 'purge-confirm') {
    const v = ($('#purge-input') || {}).value || '';
    if (!purge.kind || v.trim().toUpperCase() !== purge.code) { $('#purge-err').hidden = false; return; }   // jaga-jaga bila tombol dipaksa aktif
    const kind = purge.kind;
    if (kind === 'recap') Monitoring.clear();
    else if (kind === 'energy') Energy.clear(rooms);
    else { state.history = []; DB.save('history', state.history); DB.save('historyCleared', true); }
    purge.kind = null; purge.code = ''; showLayer('#modal-purge', false);
    renderRecap();
    showToast(`Data ${PURGE[kind].noun} dihapus permanen`);
  }
}
document.addEventListener('input', (e) => {
  if (e.target.id !== 'purge-input') return;
  const ok = e.target.value.trim().toUpperCase() === purge.code;
  $('#purge-confirm').disabled = !ok;
  $('#purge-err').hidden = ok || e.target.value.length < purge.code.length;
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.id === 'purge-input') { e.preventDefault(); if (!$('#purge-confirm').disabled) purgeAction('purge-confirm'); }
  if (e.key === 'Escape' && $('#modal-purge').classList.contains('active')) purgeAction('purge-cancel');
});

/* ----- Pop-up detail ruangan ----- */
function renderModal() {
  if (!state.selectedId) return;
  const room = rooms.find((r) => r.id === state.selectedId);
  if (!room) { closeModal(); return; }                              // ruangan sudah dihapus
  const status = getStatus(room);
  const alert = getAlert(room);
  const sch = getSchedule(room);

  const box = (label, value) => `<div class="info-box"><small>${label}</small><b>${value}</b></div>`;

  $('#modal-box').innerHTML = `
    <div class="modal-head">
      <div><h2>${esc(room.name)}</h2><p>${esc(roomSub(room))}</p></div>
      <button class="close-btn" data-action="close" aria-label="Tutup">✕</button>
    </div>
    <div class="modal-body">
      <div class="info-grid">
        ${box('Status ruangan', STATUS_LABEL[status])}
        ${box('Sensor', !room.iot ? 'Tidak terhubung' : room.presence === 'lost' ? 'Terputus' : 'Terhubung')}
        ${box('Lampu', room.lampOn ? 'ON' : 'OFF')}
        ${box('AC', room.acOn ? 'ON' : 'OFF')}
        ${box('Kegiatan terjadwal', sch ? esc(sch.title) : 'Tidak ada kegiatan terjadwal')}
        ${box('Aktivitas terdeteksi terakhir', room.presence === 'lost' ? 'Tidak diketahui' : lastSeenText(room))}
        ${box('Lampu dan AC ON saat kosong', room.emptyOnMinutes ? agoText(room.emptyOnMinutes) : '–')}
      </div>
      ${alert ? `<div class="alert-box ${alert.kind}">${SOLUTION[alert.kind]}</div>` : ''}
      <div class="switches modal-switches">
        ${switchHtml(room, 'lamp', 'Lampu', 'bulb')}
        ${switchHtml(room, 'ac', 'AC', 'snow')}
      </div>
      <div class="modal-actions"><button class="btn" data-action="close">Tutup</button></div>
      ${ROLES[state.role].canControl ? '' : '<p class="note">Peran Pimpinan hanya dapat melihat data.</p>'}
      <div class="info-note"><b>Mode prototipe:</b> kontrol di sini hanya mengubah data simulasi. Tidak ada perintah yang dikirim ke smart switch atau Bardi Smart IR sungguhan.</div>
    </div>`;
}


/* =============================================================
   7. SIMULASI  (pengganti sensor asli)
   Saat dihubungkan ke perangkat sungguhan, bagian ini diganti dengan
   data dari API / MQTT. Fungsi di bagian 4–6 tidak perlu diubah.
   ============================================================= */
/* ----- Gangguan "Tidak terdeteksi" dari KEJADIAN NYATA (bukan acak) -----
   Sumber kejadian:
     1. Laporan perangkat  : integrasi perangkat (MQTT/API) memanggil IoT.report(idRuangan, perangkat, online)
     2. Heartbeat          : perangkat yang sudah pernah mengirim sinyal (IoT.heartbeat) lalu diam lebih dari
                             CONFIG.sim.heartbeatTimeoutMin menit → dianggap terputus; sinyal berikutnya → terhubung kembali
     3. Koneksi jaringan   : bila perangkat yang menjalankan dashboard kehilangan jaringan (event 'offline' browser),
                             data sensor & kontrol semua ruangan tidak dapat diterima → kesalahan teknis; 'online' → pulih
   perangkat: 'sensor' | 'lamp' | 'ac' | 'gateway'. Sistem tidak tahu siapa yang memperbaiki; ia hanya mendeteksi
   perangkat terhubung kembali. Semua kejadian masuk Riwayat & Rekap, dan anomali hilang dari halaman Anomali saat normal. */
const NETWORK_FAULT = { start: 'Kesalahan teknis: koneksi jaringan sistem terputus, data sensor dan kontrol lampu/AC tidak dapat diterima',
  end: 'Koneksi jaringan sistem pulih, data sensor dan kontrol lampu/AC diterima kembali' };
function startFault(r, type, src = 'device') {
  if (!r.iot || r.fault) return;                   // ruangan tanpa sensor tidak dipantau; satu gangguan aktif per ruangan
  if ((type === 'lamp' && !r.lampCtl) || (type === 'ac' && !r.acCtl)) return;
  r.fault = type; r.faultAt = Clock.stamp(); r.faultSrc = src;
  if (sensorDown(r)) { r.presence = 'lost'; r.idleMinutes = 0; }
  addHistory(r, src === 'network' ? NETWORK_FAULT.start : src === 'heartbeat' ? `${FAULT_META[type].start} (tidak ada sinyal ${CONFIG.sim.heartbeatTimeoutMin} menit)` : FAULT_META[type].start);
  r.prevSnap = snapRoom(r);                       // sudah tercatat dengan penyebabnya, jangan dicatat ulang sebagai "sensor terputus"
  syncAlert(r);
}
function endFault(r) {
  if (!r.fault) return;
  const type = r.fault, src = r.faultSrc, mins = Math.max(0, Math.floor((Clock.now - parseStamp(r.faultAt)) / 60000));
  r.fault = null; r.faultAt = null; r.faultSrc = null;
  if (type === 'sensor' || type === 'gateway') {   // sensor kembali melapor; laporan presence berikutnya memperbarui kondisi
    const busy = !!getSchedule(r) || hasExtraActivity(r);
    r.presence = busy ? 'detected' : 'none'; r.idleMinutes = busy ? 0 : state.idleLimit; r.sinceMinutes = 0;
  }
  addHistory(r, `${src === 'network' ? NETWORK_FAULT.end : FAULT_META[type].end}, terdeteksi otomatis oleh sistem (gangguan ${durText(mins)})`);
  r.prevSnap = snapRoom(r);
  syncAlert(r);                                   // anomali "Tidak terdeteksi" berakhir → hilang dari halaman Anomali
}
const IoT = {
  lastSeen: {},                                    // `${idRuangan}|${perangkat}` → waktu sinyal terakhir (ms)
  /** Laporan langsung dari perangkat/gateway: online = false (terputus/tidak merespons) | true (terhubung kembali) */
  report(roomId, device, online) {
    const r = rooms.find((x) => x.id === roomId);
    if (!r || !FAULT_META[device]) return;
    if (!online) startFault(r, device, 'device');
    else if (r.fault === device) endFault(r);
    persistRooms(); renderView();
  },
  /** Sinyal hidup dari perangkat (dipanggil integrasi setiap kali perangkat mengirim data) */
  heartbeat(roomId, device) {
    this.lastSeen[`${roomId}|${device}`] = Date.now();
    const r = rooms.find((x) => x.id === roomId);
    if (r && r.fault === device && r.faultSrc === 'heartbeat') { endFault(r); persistRooms(); renderView(); }
  },
  /** Dipanggil tiap menit: perangkat yang pernah melapor tapi diam melewati batas → terputus */
  watchdog() {
    const limit = CONFIG.sim.heartbeatTimeoutMin * 60000, now = Date.now();
    Object.entries(this.lastSeen).forEach(([k, t]) => {
      if (now - t < limit) return;
      const [id, dev] = k.split('|'), r = rooms.find((x) => x.id === id);
      if (r && !r.fault) startFault(r, dev, 'heartbeat');
    });
  },
  /** Koneksi jaringan perangkat dashboard (kejadian nyata dari browser) */
  network(online) {
    rooms.forEach((r) => { if (!online) startFault(r, 'gateway', 'network'); else if (r.faultSrc === 'network') endFault(r); });
    addHistory('Sistem', online ? 'Koneksi jaringan sistem pulih' : 'Koneksi jaringan sistem terputus');
    persistRooms(); renderView();
  },
};
window.SERA_IoT = IoT;                             // titik sambung untuk integrasi perangkat IoT sungguhan
window.addEventListener('offline', () => IoT.network(false));
window.addEventListener('online', () => IoT.network(true));
const parseStamp = (st) => { const [d, t] = st.split(' '), [y, mo, da] = d.split('-').map(Number), [h, mi] = t.split('.').map(Number); return new Date(y, mo - 1, da, h, mi); };

/** Perangkat dimatikan staf setelah verifikasi pemborosan (tindak lanjut notifikasi) */
function staffTurnOff(r) {
  r.lampOn = false; r.acOn = false; r.devOnMin = 0;
  clearAutoOffTimer(r);                  // [TIMER-ADMIN] dimatikan manual → timer direset
  addHistory(r, 'Lampu dan AC dimatikan oleh staf setelah verifikasi pemborosan');
  syncAlert(r);
  r.prevSnap = snapRoom(r);              // sudah tercatat, jangan dicatat ulang oleh pemantau perubahan
}

/* ---------- Penanganan pemborosan otomatis oleh sistem (timer pemadaman lampu & AC) ----------
   Logika timer (tidak ditampilkan di UI; tiap langkah ditandai komentar [TIMER-...] di kode):
   [TIMER-SET]      Admin mengatur interval di Pengaturan (state.idleLimit, 5–10 menit) → timer pemadaman otomatis aktif dengan nilai tsb.
   [TIMER-START]    Ruangan menjadi Empty setelah dipakai (sensor tidak lagi mendeteksi orang) sementara lampu/AC masih menyala
                    → anomali Pemborosan, timer mulai berjalan (r.wasteTimer = menit berjalan).
   [TIMER-EXECUTE]  Timer mencapai interval → sistem mematikan lampu & AC lewat kontrol jarak jauh tanpa menunggu admin.
   [TIMER-ADMIN]    Admin (atau staf/pengguna) mematikan lampu & AC sebelum timer habis → timer direset dan tidak dijalankan.
   [TIMER-PAUSE]    Seseorang masuk saat timer berjalan → timer dijeda (menit tidak bertambah), status tetap Empty sementara.
   [TIMER-RESUME]   Orang tsb pergi → timer dilanjutkan dari menit terakhir sebelum dijeda.
   [TIMER-OCCUPIED] Orang tsb menetap > CONFIG.occupyConfirmMin menit → timer direset, ruangan menjadi Occupied, lalu dianalisis
                    ulang oleh getAlert(): sesuai jadwal (normal) atau Penggunaan di luar jadwal.
   Batasan: HANYA Pemborosan (kosong + lampu/AC menyala, sensor & kontrol lampu dan AC terhubung). Penggunaan di luar jadwal dan
   Tidak terdeteksi tetap menunggu verifikasi/supervisi admin. Berlaku untuk semua ruangan, termasuk yang diedit/baru ditambahkan
   (selama sensor & kontrolnya terhubung) dan mengikuti database jadwal terbaru, karena keputusan memakai getStatus()/getAlert().
   Ringkasan harian (jumlah ditangani + estimasi kWh dihemat) direset pukul 00.00 WIB. */
let autoFix = DB.load('autoFix', null);
function autoFixToday() {
  if (!autoFix || autoFix.date !== Clock.dateKey()) { autoFix = { date: Clock.dateKey(), count: 0, kwh: 0 }; DB.save('autoFix', autoFix); }
  return autoFix;
}
/** Estimasi menit pemborosan yang dicegah: perkiraan lama lampu/AC tetap menyala bila menunggu tindak lanjut manual.
 *  Model tindak lanjut manual = CONFIG.sim: mulai ditangani setelah staffFixAfter menit, lalu peluang staffFix per menit
 *  (rata-rata 1/staffFix menit). Sisa waktu yang diharapkan pada menit ke-m: (staffFixAfter − m) + 1/staffFix bila m < staffFixAfter,
 *  selain itu 1/staffFix. Dibatasi sampai 00.00 (semua perangkat dimatikan saat pergantian hari). */
function autoFixAvoidedMin(m) {
  const sim = CONFIG.sim, rest = Math.max(0, sim.staffFixAfter - m) + 1 / sim.staffFix;
  const n = Clock.now, toMidnight = 24 * 60 - (n.getHours() * 60 + n.getMinutes());
  return Math.max(0, Math.min(rest, toMidnight));
}
function clearAutoOffTimer(r) { r.wasteTimer = null; r.wastePause = 0; }

/** Dijalankan tiap menit (simulateTick) untuk setiap ruangan, setelah kondisi sensor menit ini diperbarui */
function runAutoOffTimer(r) {
  const on = r.lampOn || r.acOn;
  // [TIMER-ADMIN] lampu & AC sudah mati (dimatikan admin/staf/pengguna) → tidak ada yang perlu dimatikan, timer direset
  // Di luar cakupan otomatisasi (sensor/kontrol tidak terhubung = Tidak terdeteksi) → timer tidak berjalan, menunggu admin
  if (!on || !r.iot || r.presence === 'lost' || !r.controllable) { clearAutoOffTimer(r); return false; }

  if (r.presence === 'detected') {
    if (r.wasteTimer == null) return false;          // ruangan dipakai biasa (Occupied); timer belum pernah dimulai
    // [TIMER-PAUSE] ada orang masuk saat timer berjalan: menit timer TIDAK bertambah, hanya lama kehadirannya yang dihitung
    r.wastePause = (r.wastePause || 0) + 1;
    if (r.wastePause > CONFIG.occupyConfirmMin) {
      // [TIMER-OCCUPIED] orang tsb menetap cukup lama → timer direset; getStatus() kini Occupied dan getAlert() menilai ulang
      //                  apakah pemakaian ini sesuai jadwal atau Penggunaan di luar jadwal (dicatat oleh syncAlert/trackChanges)
      clearAutoOffTimer(r);
    }
    return false;
  }

  // Sensor tidak mendeteksi orang → ruangan Empty dengan lampu/AC menyala = Pemborosan
  if (r.wasteTimer == null) {
    // [TIMER-START] ruangan baru saja kosong setelah dipakai → timer mulai dengan interval yang diatur admin, dihitung sejak
    //               sensor terakhir mendeteksi orang (r.idleMinutes = menit yang sudah berlalu sejak itu, 0 bila baru saja)
    r.wasteTimer = Math.max(0, r.idleMinutes || 0); r.wastePause = 0;
  } else {
    // [TIMER-RESUME] orang yang sempat masuk sudah pergi → lanjutkan dari menit terakhir (wasteTimer tidak di-reset)
    //                menit ini dihitung bila ruangan memang sudah kosong sepanjang menit tsb (r.idleMinutes > 0)
    if (!r.wastePause || r.idleMinutes > 0) r.wasteTimer++;
    r.wastePause = 0;
  }
  if (r.wasteTimer < state.idleLimit) return false;   // timer belum habis: admin masih bisa mengendalikan lewat kontrol jarak jauh

  // [TIMER-EXECUTE] timer habis → sistem mematikan lampu & AC secara otomatis lewat kontrol jarak jauh
  const kw = powerKw(r), mins = r.emptyOnMinutes || r.wasteTimer, dev = r.lampOn && r.acOn ? 'Lampu dan AC' : r.lampOn ? 'Lampu' : 'AC';
  r.lampOn = false; r.acOn = false; r.devOnMin = 0; r.emptyOnMinutes = 0;
  clearAutoOffTimer(r);
  const st = autoFixToday();                           // ringkasan kartu "Penanganan pemborosan oleh sistem" (XXX & YYY)
  st.count++; st.kwh = Math.round((st.kwh + kw * autoFixAvoidedMin(mins) / 60) * 1000) / 1000;
  DB.save('autoFix', st);
  addHistory(r, `${dev} dimatikan otomatis oleh sistem lewat kontrol jarak jauh (interval ${state.idleLimit} menit habis)`);
  syncAlert(r);                                // anomali Pemborosan langsung tercatat berakhir
  r.prevSnap = snapRoom(r);                    // sudah tercatat, jangan dicatat ulang oleh pemantau perubahan
  return true;
}

/** Pergantian hari kerja: arsipkan energi kemarin, semua perangkat mati, ruangan kosong lagi */
function startNewDay() {
  Energy.rollover(rooms);
  addHistory('Sistem', 'Awal hari kerja: seluruh ruangan kosong, lampu dan AC mati');
  rooms.forEach((r) => {
    r.presence = r.iot && !sensorDown(r) ? 'none' : 'lost'; r.idleMinutes = 60; r.sinceMinutes = 0;   // gangguan yang masih berjalan tetap tercatat
    r.lampOn = false; r.acOn = false; r.devOnMin = 0; r.emptyOnMinutes = 0; clearAutoOffTimer(r);
    r.prevSnap = snapRoom(r);                 // perubahan massal ini sudah diwakili satu catatan "Awal hari kerja"
  });
  rooms.forEach(syncAlert);                   // anomali yang selesai karena pergantian hari tetap dicatat berakhir
  autoFixToday();                              // ringkasan penanganan otomatis mulai dari nol
  Energy.setPower(rooms, energyCls);           // proyeksi jam berjalan ikut 0 → pie & grafik batang langsung kosong
}

/* Reset tepat pukul 00.00 WIB (tidak menunggu tick berikutnya): pie chart & grafik batang hari ini mulai dari nol */
function scheduleMidnight() {
  const n = Clock.now, next = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1, 0, 0, 1);
  setTimeout(() => {
    if (Clock.dateKey() !== Energy.date) { startNewDay(); saveRooms(); renderView(); }
    scheduleMidnight();
  }, Math.max(1000, next - n));
}

/** Di luar jam/hari kerja: ruangan TANPA aktivitas ditutup (orang pulang). Lampu/AC dimatikan oleh pengguna dengan peluang
 *  CONFIG.sim.offOnLeave; sisanya tetap menyala → terbaca sebagai Pemborosan (kosong + lampu/AC ON) sampai staf mematikan.
 *  Keputusan ini diambil sekali per ruangan (r.closed) agar tidak mematikan ulang perangkat yang sengaja dibiarkan menyala. */
function closeIdleRooms() {
  if (isWorkTime()) { rooms.forEach((r) => { r.closed = false; }); return; }
  rooms.forEach((r) => {
    if (getSchedule(r) || hasExtraActivity(r)) { r.closed = false; return; }
    if (r.closed) return;
    r.closed = true;
    if (r.presence === 'none' && !r.lampOn && !r.acOn) return;
    r.presence = r.iot && !sensorDown(r) ? 'none' : 'lost'; r.idleMinutes = 0; r.sinceMinutes = 0;
    if (!r.iot || Math.random() < CONFIG.sim.offOnLeave) { r.lampOn = false; r.acOn = false; r.devOnMin = 0; r.emptyOnMinutes = 0; }
    // tidak di-reset diam-diam: perubahan status/lampu/AC dicatat pemantau perubahan, awal/akhir anomali dicatat syncAlert
  });
  rooms.forEach(syncAlert);
}

/** Klasifikasi energi tiap ruangan (sama dengan getAlert): empty = Pemborosan · occupied tanpa jadwal = Penggunaan di luar jadwal */
/* Klasifikasi energi = status anomali ruangan saat itu (satu sumber kebenaran dengan halaman Anomali):
   · Pemborosan       : anomali "Pemborosan" — ruangan KOSONG tetapi lampu/AC menyala → kWh lampu + AC masuk pemborosan
   · Di luar jadwal   : anomali "Penggunaan di luar jadwal" — ruangan TERISI tanpa jadwal di database jadwal → kWh lampu + AC
                        yang menyala masuk di luar jadwal (terisi tanpa lampu/AC menyala = 0 kWh, tidak masuk pie chart)
   · Selain itu       : sesuai jadwal (termasuk ruangan "Tidak terdeteksi") */
const energyCls = (r) => { const a = getAlert(r), k = a ? a.kind : ''; return { empty: k === 'waste', occupied: k === 'offschedule', scheduled: false }; };

function simulateTick() {
  // 0) Ganti hari (00.00 WIB) diperiksa DULU, supaya energi menit pertama hari baru tidak masuk ke buku kemarin
  if (Clock.dateKey() !== Energy.date) startNewDay();
  Energy.tick(rooms, energyCls);                 // energi menit ini dicatat dari kondisi ruangan SAAT INI
  closeIdleRooms();                    // di luar jam kerja: hanya ruangan berkegiatan malam yang aktif

  // 1) Waktu berjalan 1 menit: durasi bertambah
  rooms.forEach((r) => {
    r.sinceMinutes++;
    if (r.alertKind) r.alertMin++;
    r.devOnMin = r.lampOn || r.acOn ? (r.devOnMin || 0) + 1 : 0;
    if (r.presence === 'none') r.idleMinutes++;
    r.emptyOnMinutes = getStatus(r) === 'empty' && (r.lampOn || r.acOn) ? r.emptyOnMinutes + 1 : 0;   // lama perangkat ON saat kosong
  });

  // 2) Satu ruangan acak berubah kondisi presence-nya
  const room = rooms[Math.floor(Math.random() * rooms.length)] || { iot: false };
  // Ada jadwal → ruangan cenderung terisi; tanpa jadwal → cenderung kosong (sesekali ada kegiatan di luar jadwal)
  const scheduled = room.id ? (!!getSchedule(room) || hasExtraActivity(room)) : false;   // terjadwal atau ada aktivitas di luar jam kerja
  if (!room.iot || warmingUp(room)) {
    /* tanpa sensor IoT / 5 menit pertama setelah tersambung: tidak ada perubahan presence */
  } else if (room.presence === 'detected' && Math.random() < (scheduled ? 0.08 : 0.6)) {
    room.presence = 'none'; room.idleMinutes = 0;
    if (Math.random() < CONFIG.sim.offOnLeave) { room.lampOn = false; room.acOn = false; room.devOnMin = 0; }   // pengguna mematikan perangkat; jika tidak → berpotensi pemborosan
  } else if (room.presence === 'none' && Math.random() < (scheduled ? 0.8 : (isWeekend(Clock.now) || !Clock.isOpen()) ? 0 : 0.06)) {   // akhir pekan / di luar jam kerja tanpa kegiatan: ruangan tutup, tidak ada yang masuk
    room.presence = 'detected'; room.idleMinutes = 0;
    if (!room.lampOn) { room.lampOn = true; room.acOn = true; room.devOnMin = 0; }    // orang masuk → perangkat dinyalakan
  }

  IoT.watchdog();                      // gangguan "Tidak terdeteksi" hanya dari kejadian nyata (laporan perangkat, heartbeat, jaringan)
  rooms.forEach(enforceRoom);          // perangkat tanpa kontrol terhubung tetap OFF

  // 2a) Timer pemadaman otomatis: mulai / jeda / lanjut / reset / eksekusi (lihat runAutoOffTimer, penanda [TIMER-...])
  rooms.forEach(runAutoOffTimer);

  // 2b) Tindak lanjut staf: pemborosan yang sudah cukup lama akhirnya dimatikan
  rooms.forEach((r) => {
    if (r.alertKind === 'waste' && r.alertMin >= CONFIG.sim.staffFixAfter && Math.random() < CONFIG.sim.staffFix) staffTurnOff(r);
  });

  // 3) Pantau perubahan sensor & ruang kelas, lalu catat ke riwayat (realtime)
  rooms.forEach(trackChanges);

  rooms.forEach(syncAlert);            // catat awal/akhir anomali

  // 4) Rekap monitoring berkala (tersimpan di localStorage → data.js)
  if (Clock.now.getMinutes() % state.recapInterval === 0 && (Clock.isOpen() || rooms.some((r) => getSchedule(r) || hasExtraActivity(r) || r.presence === 'detected' || r.lampOn || r.acOn))) recordMonitoring();

  // 5) Simpan kondisi (agar tetap sinkron saat halaman dibuka ulang) + gambar ulang
  Energy.setPower(rooms, energyCls);   // proyeksi sisa jam berjalan mengikuti kondisi/anomali terbaru
  Energy.save(); saveRooms();
  renderView();
}


/* =============================================================
   8. EVENT
   Semua klik memakai satu pendengar (event delegation) lewat atribut data-action.
   ============================================================= */
document.addEventListener('click', (e) => {
  if (e.target.closest('#modal-logo')) return closeLogoPop();   // pop-up logo: klik di mana saja → tutup
  if (e.target.id === 'modal') return closeModal();                // klik di luar kotak pop-up
  if (e.target.id === 'modal-purge') return purgeAction('purge-cancel');
  if (e.target.id === 'modal-rooms') return closeRoomsEditor();
  if (e.target.id === 'modal-room-confirm') return showLayer('#modal-room-confirm', false);
  if (e.target.id === 'modal-room-edit') return closeRoomEdit();
  if (state.ovOpen && !e.target.closest('.ov-dd')) closeOvMenu();   // klik di luar dropdown → tutup (fade out)
  if (state.dlOpen && !e.target.closest(`#${state.dlOpen}`)) { state.dlOpen = null; state.dlFormat = null; syncDownloadMenu(); }
  document.querySelectorAll('.energy-dl.open').forEach((d) => { if (!d.contains(e.target)) d.classList.remove('open'); });   // dropdown unduh rekapitulasi energi

  const el = e.target.closest('[data-action]');
  if (!el) return;
  const { action, tab, id, device, key } = el.dataset;

  if (action === 'go')     goToTab(tab);
  if (action === 'l-go')   leaderGo(el.dataset.ltab);             // menu dashboard Pimpinan (leader.js)
  if (action === 'logo-view') openLogoPop();
  if (action === 'ov-collapse') { state.ovCollapsed = !state.ovCollapsed; state.ovOpen = null; $('#ov-wrap').classList.remove('settled'); renderKpi(); syncOverviewFold(); }
  if (action === 'recap-more') {                        // buka/tutup 80 riwayat berikutnya dengan slide halus
    const wrap = $('#recap-body').closest('.table-wrap'), h0 = wrap.offsetHeight;
    recapMore = !recapMore; renderRecap();
    const h1 = wrap.offsetHeight;
    if (!REDUCED_MOTION && h0 !== h1) {
      wrap.style.overflow = 'hidden';
      wrap.animate([{ height: `${h0}px` }, { height: `${h1}px` }], { duration: 320, easing: 'cubic-bezier(.2,.7,.2,1)' }).onfinish = () => { wrap.style.overflow = ''; };
    }
    if (!recapMore) wrap.scrollIntoView({ block: 'nearest', behavior: REDUCED_MOTION ? 'auto' : 'smooth' });
  }
  if (action === 'toggle-notif') {                     // kartu anomali: buka = slide turun, tutup = slide naik
    if (notifSliding.has(id)) return;
    const item = el.closest('.room-item');
    if (state.notifOpen.has(id)) {
      notifSliding.add(id); item.classList.remove('open'); el.setAttribute('aria-expanded', 'false');
      slideClose(item.querySelector('.room-item-body'), () => { notifSliding.delete(id); state.notifOpen.delete(id); renderNotif(); });
    } else {
      state.notifOpen.add(id); renderNotif();
      const head = document.querySelector(`#notif-list [data-action="toggle-notif"][data-id="${id}"]`);
      slideOpen(head && head.closest('.room-item').querySelector('.room-item-body'));
    }
  }
  if (action === 'ov-toggle') { if (state.ovOpen === key) closeOvMenu(); else { state.ovOpen = key; renderKpi(); } }
  if (action === 'open')   { closeOvMenu(); openModal(id); }
  if (action === 'close')  closeModal();
  if (action === 'toggle') { state.expanded.has(id) ? state.expanded.delete(id) : state.expanded.add(id); renderRooms(); }
  if (action === 'device') {
    if (el.disabled || el.classList.contains('busy')) return;
    const turnOn = !el.classList.contains('on');
    el.classList.toggle('on', turnOn); el.classList.toggle('off', !turnOn);     // geser knob dulu (animasi)
    el.setAttribute('aria-checked', turnOn); el.classList.add('busy');
    setTimeout(() => setDevice(id, device, turnOn), 200);                         // lalu terapkan ke data & gambar ulang
  }
  // Unduh rekapitulasi energi: 1) format → 2) tahun ini / tahun lalu (dropdown berlapis, sama seperti rekap monitoring)
  if (action === 'edl-toggle') {
    const dd = el.closest('.energy-dl'), open = !dd.classList.contains('open');
    if (open) {
      edlPane(dd, null);
      const y = Clock.now.getFullYear();
      dd.querySelectorAll('[data-yr]').forEach((x) => { x.textContent = `${y - +x.dataset.yr}${x.dataset.yr === '0' ? ' · s.d. hari ini' : ' · Jan–Des'}`; });
    }
    dd.classList.toggle('open', open);
  }
  if (action === 'edl-format') edlPane(el.closest('.energy-dl'), el.dataset.format);
  if (action === 'edl-back') edlPane(el.closest('.energy-dl'), null);
  if (action === 'edl-download') { const dd = el.closest('.energy-dl'); dd.classList.remove('open'); downloadEnergyRecap(dd.dataset.format, el.dataset.year); }
  if (action === 'dl-toggle') { const id = el.closest('.dl-dd').id; state.dlOpen = state.dlOpen === id ? null : id; state.dlFormat = null; syncDownloadMenu(); }
  if (action === 'dl-format') { state.dlFormat = el.dataset.format; syncDownloadMenu(); }
  if (action === 'dl-back') { state.dlFormat = null; syncDownloadMenu(); }
  if (action === 'download') { const f = state.dlFormat; state.dlOpen = null; state.dlFormat = null; syncDownloadMenu(); downloadRecap(el.dataset.period, f); }
  if (action.startsWith('purge-')) return purgeAction(action, el);
  if (action === 'logout') { closeAllEditors(); Auth.logout(); showView(); }
  if (action.startsWith('er-') || action.startsWith('term-') || action === 'edit-rooms') handleEditorAction(action, el);
});

/* Tooltip grafik: elemen mana pun dengan atribut data-tip menampilkan balon saat cursor di atasnya */
const chartTip = document.createElement('div');
chartTip.className = 'chart-tip';
document.body.appendChild(chartTip);
document.addEventListener('mousemove', (e) => {
  const el = e.target.closest ? e.target.closest('[data-tip]') : null;
  if (!el) { chartTip.style.display = 'none'; return; }
  chartTip.textContent = el.dataset.tip;
  chartTip.style.display = 'block';
  const w = chartTip.offsetWidth;
  chartTip.style.left = Math.max(6, Math.min(e.clientX + 12, innerWidth - w - 6)) + 'px';
  chartTip.style.top = Math.max(6, e.clientY - 38) + 'px';
});
document.addEventListener('mouseleave', () => { chartTip.style.display = 'none'; });

document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if ($('#modal-logo').classList.contains('active')) { closeLogoPop(); return; } if (typeof waEscape === 'function' && waEscape()) return; if (typeof sjEscape === 'function' && sjEscape()) return; if (closeTopEditor()) return; closeModal(); closeOvMenu(); } });

// Filter ruangan
['search', 'filter-type', 'filter-floor', 'filter-status'].forEach((id) => $(`#${id}`).addEventListener('input', renderRooms));


// [TIMER-SET] Slider interval sebelum sistem mematikan lampu & AC otomatis (hanya Admin).
// Nilai baru langsung dipakai semua timer pemadaman otomatis (yang sedang berjalan pun memakai batas baru).
$('#idle-slider').addEventListener('input', (e) => {
  if (!ROLES[state.role].canConfig) return;
  state.idleLimit = +e.target.value;
  saveSettings();
  render();
});
$('#idle-slider').addEventListener('change', () => {          // dicatat sekali saat slider dilepas (bukan tiap langkah geser)
  if (!ROLES[state.role].canConfig) return;
  addHistory('Sistem', `Admin mengatur interval pemadaman otomatis lampu dan AC menjadi ${state.idleLimit} menit`);
  showToast(`Timer pemadaman otomatis diatur ${state.idleLimit} menit`);
  render();
});


// Filter rekap & interval pencatatan
$('#energy-sort').addEventListener('input', () => renderEnergy(''));
['recap-room', 'recap-status', 'recap-anomaly'].forEach((id) => $(`#${id}`).addEventListener('input', renderRecap));
$('#recap-interval').addEventListener('change', (e) => {
  if (ROLES[state.role].canConfig) {
    state.recapInterval = +e.target.value; saveSettings();
    addHistory('Sistem', `Admin mengubah interval rekap menjadi ${state.recapInterval} menit`);
  }
  render();
});


/* =============================================================
   8b. EDIT RUANGAN  (Pengaturan → tombol "Edit ruangan", hanya Admin)
   Tambah / hapus / ganti nama ruangan, serta sambung-putus sensor IoT, sensor kontrol lampu, dan sensor kontrol AC.
   Hasil edit disimpan (localStorage 'roomcfg') dan langsung dipakai seluruh sistem:
   overview, status ruangan, notifikasi, riwayat & rekap, energi, dan dashboard pimpinan membaca array `rooms`.
   Aturan: tanpa sensor IoT → status N/A, sensor "Tidak terhubung", tidak ada anomali (belum dipantau).
           tanpa kontrol lampu/AC → tombol perangkat itu selalu OFF dan tidak bisa diubah.
           Sensor IoT dan kontrol lampu/AC dapat terhubung secara terpisah.
   ============================================================= */
const LINK_META = {
  iot:  { title: 'Sensor IoT',           flag: 'iot',     code: 'iotCode',  dev: 'presence-sensor', topic: 'presence', logOn: 'Sensor IoT disambungkan', logOff: 'Sensor IoT diputus oleh admin, ruangan tidak lagi dipantau' },
  lamp: { title: 'Sensor Kontrol Lampu', flag: 'lampCtl', code: 'lampCode', dev: 'smart-switch',    topic: 'lamp',     logOn: 'Sensor kontrol lampu disambungkan', logOff: 'Sensor kontrol lampu diputus, lampu dipaksa OFF' },
  ac:   { title: 'Sensor Kontrol AC',    flag: 'acCtl',   code: 'acCode',   dev: 'smart-ir',        topic: 'ac',       logOn: 'Sensor kontrol AC disambungkan', logOff: 'Sensor kontrol AC diputus, AC dipaksa OFF' },
};
const CFG_FIELDS = ['name', 'type', 'floor', 'code', 'short', 'iot', 'lampCtl', 'acCtl', 'since', 'keyV2', 'iotCode', 'lampCode', 'acCode'];
const editor = { list: false, detailId: null, adding: false, nameDraft: null, confirmDel: false, query: '', term: null };

const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');   // [SEC] + petik tunggal
const cleanName = (v) => String(v).replace(/[\u0000-\u001f\u007f<>&"'`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);   // [SEC] + petik tunggal, backtick, karakter kontrol
/** [SEC] Sanitasi teks bebas (nama kontak, template pesan): buang karakter kontrol (baris baru boleh bila multiline), potong panjang */
const cleanText = (v, max, multiline = false) => String(v ?? '')
  .replace(multiline ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g : /[\u0000-\u001f\u007f]/g, '')
  .replace(multiline ? /[ \t]+$/gm : /\s+/g, multiline ? '' : ' ').trim().slice(0, max);
const nameTaken = (name, exceptId) => rooms.some((r) => r.id !== exceptId && r.name.toLowerCase() === name.toLowerCase());
const showLayer = (sel, on) => $(sel).classList.toggle('active', on);

/** Pop-up logo: muncul pop-up, menutup dengan fade-out singkat */
let logoTimer;
function openLogoPop() { clearTimeout(logoTimer); $('#modal-logo').classList.remove('closing'); showLayer('#modal-logo', true); }
function closeLogoPop() {
  const m = $('#modal-logo');
  if (!m.classList.contains('active') || m.classList.contains('closing')) return;
  m.classList.add('closing');
  logoTimer = setTimeout(() => { m.classList.remove('active', 'closing'); }, 220);
}

/** Kode IoT contoh (DUMMY). Nanti diganti konfigurasi perangkat sungguhan; "Putuskan sensor" mengembalikan ke kode ini. */
function dummyCode(kind, room) {
  const m = LINK_META[kind];
  return `// DUMMY — ${m.title}\n// Ganti dengan konfigurasi perangkat IoT sungguhan\n{\n  "device": "${m.dev}",\n  "room": "${room.id}",\n  "protocol": "mqtt",\n  "broker": "mqtt://ALAMAT_BROKER:1883",\n  "topic": "gedungc/${room.id}/${m.topic}"\n}`;
}

/* ----- Penyimpanan & penerapan konfigurasi ----- */
function saveRoomCfg() { DB.save('roomcfg', rooms.map((r) => { const o = { id: r.id }; CFG_FIELDS.forEach((f) => { if (r[f] !== undefined) o[f] = r[f]; }); return o; })); }
function persistRooms() { saveRoomCfg(); saveRooms(); Energy.save(); }

/** Objek ruangan baru: belum terhubung ke sensor IoT maupun kontrol; energi mulai dari 0 */
function makeRoom(c) {
  const watt = CONFIG.deviceWatt[c.type];
  return {
    id: c.id, name: c.name, type: c.type, floor: c.floor, code: c.code, short: c.short, since: c.since, keyV2: c.keyV2,
    lampW: watt.lamp, acW: watt.ac,
    presence: c.iot ? 'none' : 'lost', idleMinutes: c.iot ? 60 : 0, sinceMinutes: 0,
    lampOn: false, acOn: false, devOnMin: 0, emptyOnMinutes: 0,
    iot: !!c.iot, lampCtl: !!c.lampCtl, acCtl: !!c.acCtl,
    get controllable() { return lampOk(this) && acOk(this); },
    get kwhLamp() { return Energy.sum('lamp', this.id); },
    get kwhAc() { return Energy.sum('ac', this.id); },
  };
}

/** Dipanggil saat start: terapkan daftar ruangan hasil edit admin ke daftar bawaan */
function applyRoomCfg() {
  const cfg = DB.load('roomcfg', null);
  if (!Array.isArray(cfg) || !cfg.length) return;
  const byId = new Map(rooms.map((r) => [r.id, r]));
  const next = cfg.map((c) => {
    let r = byId.get(c.id);
    if (!r) { if (!CONFIG.deviceWatt[c.type]) return null; r = makeRoom(c); }
    CFG_FIELDS.forEach((f) => { if (c[f] !== undefined) r[f] = c[f]; });
    r.code = String(r.code).replace(/\.047 Gedung C$/, '.C');           // migrasi format key lama → "KUNCI.NOMOR.LANTAI.C"
    return r;
  }).filter(Boolean);
  // Migrasi ruangan manual dari versi lama (tanpa keyV2): tipe → Lainnya, kunci → format baru (maks 3 huruf, berakhiran L, unik)
  const taken = new Set(next.filter((r) => !(r.since && !r.keyV2)).map((r) => r.code.split('.')[0]));
  next.forEach((r) => {
    if (!r.since) return;
    if (r.keyV2) return;                                   // ruangan versi baru: tipe pilihan admin dipertahankan
    if (r.type !== 'Lainnya') { r.type = 'Lainnya'; r.lampW = CONFIG.deviceWatt.Lainnya.lamp; r.acW = CONFIG.deviceWatt.Lainnya.ac; }
    const m = /^[^.]+\.(\d+)\.(\d+)\.C$/.exec(r.code), prefix = manualKeyPrefix(r.name, taken);
    if (m && prefix) { r.code = `${prefix}.${m[1]}.${m[2]}.C`; r.short = `${prefix}.${+m[1]}`; taken.add(prefix); }
    r.keyV2 = true;
  });
  rooms.length = 0; rooms.push(...next);
}

/** Pilihan ruangan di filter rekap (admin) dan dashboard pimpinan */
function refreshRoomOptions() {
  const sel = $('#recap-room'), cur = sel.value;
  sel.innerHTML = '<option value="">Semua ruangan</option>' + rooms.map((r) => `<option value="${r.id}">${esc(r.name)}</option>`).join('');
  sel.value = rooms.some((r) => r.id === cur) ? cur : '';
}

/** Perangkat tanpa kontrol terhubung selalu OFF; ruangan tanpa sensor IoT berstatus N/A */
function enforceRoom(r) {
  if (r.presence === 'detected') r.noSeen = false;                  // sudah pernah mendeteksi aktivitas
  if (!r.iot) { r.presence = 'lost'; r.idleMinutes = 0; r.fault = null; r.faultAt = null; r.faultSrc = null; }   // sensor dicabut dari sistem: bukan gangguan lagi
  else if (sensorDown(r)) { r.presence = 'lost'; r.idleMinutes = 0; }
  if ((r.fault === 'lamp' && !r.lampCtl) || (r.fault === 'ac' && !r.acCtl)) { r.fault = null; r.faultAt = null; r.faultSrc = null; }
  if (!r.lampCtl) r.lampOn = false;
  if (!r.acCtl) r.acOn = false;
  if (!r.lampOn && !r.acOn) { r.devOnMin = 0; r.emptyOnMinutes = 0; }
}

/* ----- Pop-up daftar ruangan ----- */
function openRoomsEditor() { editor.list = true; editor.query = ''; showLayer('#modal-rooms', true); renderRoomsEditor(); }
function closeRoomsEditor() { closeRoomEdit(); editor.list = false; showLayer('#modal-rooms', false); }
function closeRoomEdit() { closeTerm(); editor.detailId = null; editor.adding = false; editor.nameDraft = null; editor.confirmDel = false; showLayer('#modal-room-confirm', false); showLayer('#modal-room-edit', false); }
function closeTerm() { editor.term = null; showLayer('#modal-term', false); }
function closeAllEditors() { closeRoomsEditor(); if (typeof closeAccEdit === 'function') closeAccEdit(); }
function closeTopEditor() {                                          // dipakai tombol Escape: tutup lapisan paling atas
  if (editor.term) { closeTerm(); renderRoomEdit(); return true; }
  if (editor.detailId || editor.adding) { closeRoomEdit(); return true; }
  if (editor.list) { closeRoomsEditor(); return true; }
  return false;
}

function renderRoomsEditor() {
  $('#modal-rooms-box').innerHTML = `
    <div class="modal-head">
      <div><h2>Edit ruangan</h2><p id="er-count"></p></div>
      <button class="close-btn" data-action="er-close" aria-label="Tutup">✕</button>
    </div>
    <div class="modal-body">
      <div class="er-toolbar">
        <input type="search" id="er-search" placeholder="Cari ruangan…" value="${esc(editor.query)}">
        <button class="btn" data-action="er-add">+ Tambah ruangan</button>
      </div>
      <ul class="er-list" id="er-list"></ul>
    </div>`;
  renderEditorList();
}

function renderEditorList() {
  if (!editor.list || !$('#er-list')) return;
  const q = editor.query.toLowerCase();
  const list = rooms.filter((r) => !q || `${r.name} ${r.code}`.toLowerCase().includes(q));
  $('#er-count').textContent = `${rooms.length} ruangan terdaftar`;
  $('#er-list').innerHTML = list.map((r) => `
    <li><button type="button" class="er-item" data-action="er-open" data-id="${r.id}">
      <span><b>${esc(r.name)}</b><small>${esc(codeText(r))}</small></span><span class="er-chev">›</span>
    </button></li>`).join('') || '<li class="er-empty">Tidak ada ruangan sesuai pencarian.</li>';
}

/* ----- Pop-up detail ruangan / form tambah ----- */
function renderRoomEdit() {
  const box = $('#modal-room-edit-box');
  if (editor.adding) {
    box.innerHTML = `
      <div class="modal-head"><div><h2>Tambah ruangan</h2></div>
        <button class="close-btn" data-action="er-back" aria-label="Tutup">✕</button></div>
      <div class="modal-body">
        <label class="er-label" for="er-new-name">Nama ruangan</label>
        <input id="er-new-name" class="er-input" maxlength="40" placeholder="Contoh: Ruang Kuliah 25" autocomplete="off">
        <label class="er-label" for="er-new-floor">Lantai</label>
        <select id="er-new-floor" class="er-input">${[1, 2, 3, 4, 5].map((f) => `<option value="${f}">Lantai ${f}</option>`).join('')}</select>
        <label class="er-label" for="er-new-type">Tipe</label>
        <select id="er-new-type" class="er-input"><option value="" selected disabled>Pilih tipe ruangan</option>${ROOM_TYPES.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>
        <p class="er-preview">Kode ruangan: <b id="er-preview">–</b></p>
        <div class="er-warn" role="alert"><b>⚠ Perhatian:</b> kode ruangan dibuat otomatis dari nama ruangan yang Anda input dan <b>tidak dapat diganti</b> setelah ruangan ditambahkan. Pilih nama ruangan dengan hati-hati!</div>
        <p class="note">Ruangan yang baru ditambahkan belum terhubung ke sensor IoT maupun sensor kontrol lampu dan AC. Sambungkan lewat menu edit ruangan setelah ditambahkan!</p>
        <div class="modal-actions"><button class="btn primary" data-action="er-add-ok">Tambah ruangan</button><button class="btn" data-action="er-back">Batal</button></div>
      </div>`;
    return;
  }
  const room = rooms.find((r) => r.id === editor.detailId);
  if (!room) { closeRoomEdit(); return; }
  const draft = editor.nameDraft !== null ? editor.nameDraft : room.name;
  const link = (kind) => {
    const m = LINK_META[kind], on = room[m.flag];
    return `<div class="er-link"><div><b>${m.title}</b><small>${on ? 'Terhubung' : 'Tidak terhubung'}</small></div>
      <button class="btn" data-action="er-term" data-kind="${kind}">${on ? 'Putuskan' : 'Sambungkan'}</button></div>`;
  };
  const del = editor.confirmDel
    ? `<div class="er-confirm"><p>Hapus <b>${esc(room.name)}</b> dari sistem? Ruangan hilang dari overview, status ruangan dan daftar anomali. Riwayat yang sudah tercatat tetap tersimpan.</p>
        <div class="modal-actions"><button class="btn danger" data-action="er-del-yes">Ya, hapus</button><button class="btn" data-action="er-del-no">Batal</button></div></div>`
    : `<button class="btn danger" data-action="er-del" ${rooms.length <= 1 ? 'disabled title="Minimal harus ada satu ruangan"' : ''}>Hapus ruangan</button>`;
  box.innerHTML = `
    <div class="modal-head"><div><h2>${esc(room.name)}</h2><p>${esc(roomSub(room))}</p></div>
      <button class="close-btn" data-action="er-back" aria-label="Tutup">✕</button></div>
    <div class="modal-body">
      <label class="er-label" for="er-name">Nama ruangan</label>
      <div class="er-name"><input id="er-name" class="er-input" maxlength="40" value="${esc(draft)}" autocomplete="off">
        <button class="btn" data-action="er-save-name">Simpan nama</button></div>
      <div class="er-links">${link('iot')}${link('lamp')}${link('ac')}</div>
      <div class="er-foot">${del}<button class="btn" data-action="er-back">Tutup</button></div>
    </div>`;
}

function saveRoomName() {
  const room = rooms.find((r) => r.id === editor.detailId);
  if (!room) return;
  const name = cleanName($('#er-name').value);
  if (!name) return showToast('Nama ruangan tidak boleh kosong');
  if (name === room.name) return showToast('Nama ruangan tidak berubah');
  if (nameTaken(name, room.id)) return showToast('Nama ruangan sudah dipakai');
  const old = room.name;
  room.name = name;
  addHistory(room, `Nama ruangan diubah dari ${old} menjadi ${name}`);
  editor.nameDraft = null;
  persistRooms(); refreshRoomOptions(); render(); renderEditorList(); renderRoomEdit();
  showToast('Nama ruangan disimpan');
}

/** Awalan kunci untuk ruangan manual (tipe Lainnya): maks 2 huruf dari nama + "L" = maks 3 huruf, dan tidak boleh sama
 *  dengan awalan kunci ruangan mana pun (`taken`). Urutan percobaan:
 *   dua kata   : inisial1+inisial2 → inisial1+huruf ke-2 kata 2 → inisial1+huruf ke-3 kata 2 → … → huruf ke-2 kata 1 + …
 *   satu kata  : inisial → inisial+huruf ke-2 → inisial+huruf ke-3 → …
 *   tanpa kata : R → R+A → R+B → …   (nama hanya angka)
 *  Ruang Janitor → RJL · Toilet → TL · "5" → RL. Kata ketiga dan seterusnya tidak dipakai (batas 3 huruf). */
function manualKeyPrefix(name, taken) {
  const words = name.split(/\s+/).filter((w) => /^\p{L}/u.test(w)).map((w) => Array.from(w).filter((ch) => /\p{L}/u.test(ch)).join('').toUpperCase());
  const [w1 = '', w2 = ''] = words, cands = [];
  const push = (x) => { if (x && !cands.includes(x)) cands.push(x); };
  const AZ = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  if (!w1) { push('R'); [...AZ].forEach((c) => push('R' + c)); }
  else if (w2) { [...w1].forEach((a) => [...w2].forEach((b) => push(a + b))); }
  else { push(w1[0]); [...w1].forEach((a, i) => [...w1].slice(i + 1).forEach((b) => push(a + b))); }
  const all = [...words.join('')];
  all.forEach((a) => all.forEach((b) => push(a + b)));                  // cadangan: kombinasi huruf apa pun dari nama
  [...AZ].forEach((a) => [...AZ].forEach((b) => push(a + b)));          // cadangan terakhir
  const hit = cands.find((x) => !taken.has(x + 'L'));
  return hit ? hit + 'L' : null;
}

/** Kode (primary key) ruangan manual: AWALAN.NOMOR.LANTAI.C — awalan dari manualKeyPrefix, nomor dari angka pada nama (tanpa angka → 01), lantai dua digit. */
function buildRoomKey(name, floor) {
  const taken = new Set(rooms.map((r) => r.code.split('.')[0]));
  const prefix = manualKeyPrefix(name, taken);
  if (!prefix) return null;
  const m = name.match(/\d+/), num = pad2(m ? +m[0] : 1);
  return { code: `${prefix}.${num}.${pad2(floor)}.C`, short: `${prefix}.${+num}` };
}

function updateKeyPreview() {
  const el = $('#er-preview');
  if (!el) return;
  const name = cleanName($('#er-new-name').value);
  const key = name ? buildRoomKey(name, +$('#er-new-floor').value) : null;
  el.textContent = key ? key.code : '–';
}

/** Tipe ruangan yang bisa dipilih saat menambah ruangan (menentukan daya lampu & AC, lihat CONFIG.deviceWatt) */
const ROOM_TYPES = [['Kelas', 'Kelas'], ['Sidang', 'Sidang'], ['Rapat', 'Rapat'], ['Perpustakaan', 'Perpustakaan'], ['Ballroom', 'Ballroom'], ['Lainnya', 'Lainnya']];

function createRoomFromForm() {
  const name = cleanName($('#er-new-name').value), floor = +$('#er-new-floor').value, type = $('#er-new-type').value;
  if (!name) return showToast('Nama ruangan tidak boleh kosong');
  if (!ROOM_TYPES.some(([v]) => v === type)) return showToast('Pilih tipe ruangan terlebih dahulu');
  if (nameTaken(name)) return showToast('Nama ruangan sudah dipakai');
  const key = buildRoomKey(name, floor);
  if (!key || rooms.some((r) => r.code === key.code)) return showToast('Kode ruangan tidak dapat dibuat, ubah nama ruangan');
  let id; do { id = 'X' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36); } while (rooms.some((r) => r.id === id));
  const room = makeRoom({ id, name, type, floor, code: key.code, short: key.short, since: Clock.dateKey(), keyV2: true, iot: false });   // tipe sesuai pilihan admin
  rooms.push(room);
  Energy.addRoom(id);
  syncAlert(room);
  addHistory(room, 'Ruangan baru ditambahkan ke sistem (belum terhubung ke sensor IoT dan kontrol lampu/AC)');
  room.prevSnap = snapRoom(room);
  persistRooms(); refreshRoomOptions(); render(); renderEditorList();
  editor.adding = false; editor.detailId = id; editor.nameDraft = null; editor.confirmDel = false;
  renderRoomEdit();
  showToast(`Ruangan ${name} ditambahkan (${key.code})`);
}

function deleteRoom(id) {
  const i = rooms.findIndex((r) => r.id === id);
  if (i < 0) return;
  if (rooms.length <= 1) return showToast('Minimal harus ada satu ruangan');
  const room = rooms[i];
  addHistory(room, 'Ruangan dihapus dari sistem');
  const gone = Schedule.list.filter((x) => x.room === id);           // jadwal ruangan ini ikut dihapus (tidak ada jadwal yatim)
  if (gone.length) { gone.forEach((x) => Schedule.remove(x.id)); addHistory(room, `${gone.length} jadwal ruangan ${room.name} ikut dihapus dari database jadwal`); }
  rooms.splice(i, 1);
  Energy.removeRoom(id);
  state.expanded.delete(id); state.notifOpen.delete(id);
  if (state.selectedId === id) closeModal();
  persistRooms(); refreshRoomOptions();
  closeRoomEdit(); renderEditorList(); render();
  showToast(`Ruangan ${room.name} dihapus`);
}

/* ----- Pop-up terminal (hubungan ke IoT) ----- */
function openTerm(roomId, kind) {
  const room = rooms.find((r) => r.id === roomId);
  if (!room) return;
  const m = LINK_META[kind];
  editor.term = { id: roomId, kind, log: [`$ terminal siap — ${m.title} · ${room.id}`, room[m.flag] ? '> status: TERHUBUNG' : '> status: TERPUTUS. Isi kode IoT lalu tekan Sambungkan.'] };
  showLayer('#modal-term', true);
  renderTerm();
}

function renderTerm() {
  const t = editor.term;
  if (!t) return;
  const room = rooms.find((r) => r.id === t.id);
  if (!room) { closeTerm(); return; }
  const m = LINK_META[t.kind], on = room[m.flag];
  $('#modal-term-box').innerHTML = `
    <div class="modal-head"><div><h2>Terminal · ${m.title}</h2><p>${esc(room.name)} · ${esc(codeText(room))}</p></div>
      <button class="close-btn" data-action="term-close" aria-label="Tutup">✕</button></div>
    <div class="modal-body">
      <div class="term">
        <div class="term-bar"><span class="term-dots"><i></i><i></i><i></i></span><span class="term-title">${room.id} ▸ ${m.title}</span>
          <b class="term-status ${on ? 'on' : 'off'}">${on ? 'TERHUBUNG' : 'TERPUTUS'}</b></div>
        <textarea id="term-code" class="term-code" spellcheck="false" aria-label="Kode IoT" ${on ? 'readonly' : ''}>${esc(room[m.code] || dummyCode(t.kind, room))}</textarea>
        <pre class="term-log" id="term-log">${t.log.map(esc).join('\n')}</pre>
      </div>
      <p class="note">Kode di atas masih kode dummy. Hubungkan terminal ini ke perangkat IoT sungguhan nanti; saat ini koneksi hanya disimulasikan. Tombol Putuskan sensor memformat ulang kode ke dummy.</p>
      <div class="modal-actions">
        <button class="btn primary" data-action="term-connect" ${on ? 'disabled' : ''}>Sambungkan</button>
        <button class="btn danger" data-action="term-disconnect" ${on ? '' : 'disabled'}>Putuskan sensor</button>
        <button class="btn" data-action="term-close">Tutup</button>
      </div>
    </div>`;
  const lg = $('#term-log'); lg.scrollTop = lg.scrollHeight;
}

/** Terapkan sambung/putus ke kondisi ruangan, lalu catat ke riwayat */
function setLink(room, kind, on) {
  const m = LINK_META[kind];
  room[m.flag] = on;
  if (kind === 'iot') {
    room.presence = on ? 'none' : 'lost'; room.idleMinutes = on ? 60 : 0; room.sinceMinutes = 0; room.emptyOnMinutes = 0;
    if (room.since) { room.iotAt = on ? Clock.now.getTime() : null; room.noSeen = on; }   // ruangan baru: mulai mendeteksi 5 menit setelah tersambung
  }
  enforceRoom(room);
  addHistory(room, on ? m.logOn : m.logOff);
  syncAlert(room);
  room.prevSnap = snapRoom(room);                                    // sudah tercatat, jangan dicatat ulang oleh pemantau perubahan
  persistRooms(); render(); renderRoomEdit();
}

function termConnect() {
  const t = editor.term, room = t && rooms.find((r) => r.id === t.id);
  if (!room) return;
  const m = LINK_META[t.kind], code = $('#term-code').value.trim();
  if (!code) { t.log.push('$ connect', '! gagal: kode IoT kosong'); renderTerm(); return; }
  room[m.code] = code;
  t.log.push(`$ connect --room ${room.id} --device ${m.dev}`, '> membaca konfigurasi … OK', `> ${m.title} terhubung (simulasi)`);
  setLink(room, t.kind, true);
  renderTerm();
  showToast(`${m.title} ${room.name} terhubung`);
}

function termDisconnect() {
  const t = editor.term, room = t && rooms.find((r) => r.id === t.id);
  if (!room) return;
  const m = LINK_META[t.kind];
  room[m.code] = '';                                                 // format: kembali ke kode dummy
  t.log.push(`$ disconnect --room ${room.id} --device ${m.dev}`, '> kode IoT diformat ulang ke kode dummy', `> ${m.title} terputus`);
  setLink(room, t.kind, false);
  renderTerm();
  showToast(`${m.title} ${room.name} diputus`);
}

function handleEditorAction(action, el) {
  if (!ROLES[state.role].canConfig) return;
  const id = el.dataset.id;
  if (action === 'edit-rooms') openRoomsEditor();
  else if (action === 'er-close') closeRoomsEditor();
  else if (action === 'er-add') { editor.adding = true; editor.detailId = null; showLayer('#modal-room-edit', true); renderRoomEdit(); $('#er-new-name').focus(); }
  else if (action === 'er-open') { editor.adding = false; editor.detailId = id; editor.nameDraft = null; editor.confirmDel = false; showLayer('#modal-room-edit', true); renderRoomEdit(); }
  else if (action === 'er-back') closeRoomEdit();
  else if (action === 'er-save-name') saveRoomName();
  else if (action === 'er-add-ok') {
    const nm = cleanName($('#er-new-name').value);
    if (!nm) return showToast('Nama ruangan tidak boleh kosong');
    if (nameTaken(nm)) return showToast('Nama ruangan sudah dipakai');
    if (!$('#er-new-type').value) return showToast('Pilih tipe ruangan terlebih dahulu');
    showLayer('#modal-room-confirm', true);
  }
  else if (action === 'er-confirm-no') showLayer('#modal-room-confirm', false);
  else if (action === 'er-confirm-yes') { showLayer('#modal-room-confirm', false); createRoomFromForm(); }
  else if (action === 'er-del') { editor.confirmDel = true; renderRoomEdit(); }
  else if (action === 'er-del-no') { editor.confirmDel = false; renderRoomEdit(); }
  else if (action === 'er-del-yes') deleteRoom(editor.detailId);
  else if (action === 'er-term') openTerm(editor.detailId, el.dataset.kind);
  else if (action === 'term-connect') termConnect();
  else if (action === 'term-disconnect') termDisconnect();
  else if (action === 'term-close') { closeTerm(); renderRoomEdit(); }
}

document.addEventListener('input', (e) => {
  if (e.target.id === 'er-search') { editor.query = e.target.value; renderEditorList(); }
  if (e.target.id === 'er-name') editor.nameDraft = e.target.value;
  if (e.target.id === 'er-new-name' || e.target.id === 'er-new-floor') updateKeyPreview();
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  if (e.target.id === 'er-name') { e.preventDefault(); saveRoomName(); }
  if (e.target.id === 'er-new-name') { e.preventDefault(); createRoomFromForm(); }
});


/* =============================================================
   9. START
   ============================================================= */
// Isi pilihan lantai pada filter
$('#filter-floor').innerHTML += [1, 2, 3, 4, 5].map((f) => `<option value="${f}">Lantai ${f}</option>`).join('');
applyRoomCfg();                                                     // jumlah/nama/koneksi ruangan hasil edit admin (Pengaturan → Edit ruangan)
refreshRoomOptions();

/* Kondisi ruangan: dipulihkan dari penyimpanan bila ada (agar riwayat, energi, dan status tetap satu cerita
   walau halaman dibuka ulang); jika baru pertama kali, kondisi awal acak dirapikan agar saling konsisten. */
const ROOM_FIELDS = ['presence', 'idleMinutes', 'sinceMinutes', 'lampOn', 'acOn', 'devOnMin', 'emptyOnMinutes', 'alertKind', 'alertMin', 'alertSince', 'iotAt', 'noSeen', 'fault', 'faultAt', 'faultAck', 'alertAt', 'faultSrc', 'wasteTimer', 'wastePause'];
function saveRooms() { const o = {}; rooms.forEach((r) => { o[r.id] = ROOM_FIELDS.map((f) => r[f]); }); DB.save('rooms', o); }
function restoreRooms() {
  const saved = DB.load('rooms', null);
  if (!saved) return false;
  const byId = new Map(rooms.map((r) => [r.id, r]));
  let entries;
  if (Array.isArray(saved)) {                                         // format lama: berurutan menurut daftar ruangan bawaan
    if (saved.length !== SEED_ORDER.length) return false;
    entries = saved.map((vals, i) => [SEED_ORDER[i], vals]);
  } else entries = Object.entries(saved);                             // format baru: per id ruangan
  entries.forEach(([id, vals]) => { const r = byId.get(id); if (r) ROOM_FIELDS.forEach((f, j) => { if (vals[j] !== undefined) r[f] = vals[j]; }); });
  return true;
}

/** Rapikan kondisi awal acak: durasi harus masuk akal terhadap status (mis. lama "kosong + perangkat ON" tidak boleh
 *  melebihi lama ruangan berstatus Empty, dan tidak boleh melebihi menit sejak jam buka 07.00). */
function normalizeRooms() {
  const since7 = Math.min(600, Math.max(0, Clock.now.getHours() * 60 + Clock.now.getMinutes() - 7 * 60));
  rooms.forEach((r) => {
    const on = r.lampOn || r.acOn, st = getStatus(r);
    if (st === 'empty') r.sinceMinutes = Math.max(0, r.idleMinutes);
    r.devOnMin = on ? Math.min(Math.max(r.devOnMin || 1, st === 'empty' ? r.idleMinutes : 1), since7) : 0;
    const nowMin = Clock.now.getHours() * 60 + Clock.now.getMinutes();
    const extra = extraEvents(r, Clock.now).filter((x) => nowMin >= x.s && nowMin < x.e);
    if (on && st === 'occupied' && extra.length) r.devOnMin = nowMin - Math.min(...extra.map((x) => x.s));   // aktivitas malam/akhir pekan: perangkat menyala sejak aktivitas mulai
    r.emptyOnMinutes = st === 'empty' && on ? Math.min(Math.max(r.emptyOnMinutes, 1), r.sinceMinutes + 1, r.devOnMin) : 0;
  });
}

/** Riwayat awal disusun dari kondisi ruangan sekarang (bukan contoh acak): kapan kegiatan mulai, perangkat menyala,
 *  ruangan jadi Empty, sensor putus, dan anomali terdeteksi, dengan waktu mundur sesuai durasi yang tercatat. */
function seedHistory() {
  const nowMin = Clock.now.getHours() * 60 + Clock.now.getMinutes(), since7 = Math.min(600, Math.max(0, nowMin - 7 * 60));
  const ev = [];
  rooms.forEach((r) => {
    const st = getStatus(r), sch = getSchedule(r), a = getAlert(r);
    if (sch && !sch.upcoming) ev.push([nowMin - toMinutes(sch.start), r, `Kegiatan terjadwal dimulai: ${sch.title}`]);
    if (r.lampOn) ev.push([r.devOnMin, r, 'Lampu menyala']);
    if (r.acOn) ev.push([r.devOnMin, r, 'AC menyala']);
    if (st === 'empty') ev.push([r.sinceMinutes, r, 'Status berubah ke Empty (sensor tidak lagi mendeteksi aktivitas)']);
    if (r.fault) ev.push([Math.max(0, Math.round((Clock.now - parseStamp(r.faultAt)) / 60000)), r, FAULT_META[r.fault].start]);
    if (a) ev.push([r.alertMin, r, `Anomali terdeteksi: ${ALERT_META[a.kind].label}`]);
  });
  ev.map(([off, r, msg]) => [Math.min(Math.max(off, 0), since7), r, msg])
    .sort((x, y) => y[0] - x[0])                      // terlama dulu (urutan sisip dipertahankan untuk menit yang sama)
    .forEach(([off, r, msg]) => addHistory(r, msg, off));
}

// Riwayat lama diberi nomor
state.history.forEach((h) => { if (!h.id) h.id = ++state.logSeq; state.logSeq = Math.max(state.logSeq, h.id); });

if (!restoreRooms()) normalizeRooms();
rooms.forEach((r) => {                   // data versi lama: gangguan/sensor putus hasil acak (bukan kejadian nyata) dibersihkan
  if (r.fault && !r.faultSrc) { r.fault = null; r.faultAt = null; }
  r.faultAck = undefined;
  if (r.iot && r.presence === 'lost' && !sensorDown(r)) { r.presence = 'none'; r.idleMinutes = state.idleLimit; }
});
rooms.forEach(enforceRoom);
closeIdleRooms();                        // dibuka di luar jam kerja: ruangan tanpa kegiatan malam tutup
Energy.init(rooms);                      // buku besar energi: muat hari ini, atau susun bagian yang sudah lewat dari model
rooms.forEach(syncAlert);                // mulai/lama anomali
if (!state.history.length && !DB.load('historyCleared', false)) seedHistory();   // riwayat yang sengaja dihapus tidak disusun ulang
state.logSeen = state.logSeq;

if (navigator.onLine === false) IoT.network(false);   // dibuka tanpa jaringan: kejadian nyata, langsung dicatat
scheduleMidnight();
simulateTick();                          // tampilkan data awal
setInterval(simulateTick, CONFIG.tickMs);


/* Keterangan tanggal di halaman Energi: kalender riil perangkat pengguna (bukan jam simulasi), diperbarui otomatis */
function updateEnergyDate() {
  const el = $('#energy-date');
  const txt = new Date().toLocaleDateString('id-ID', { timeZone: 'Asia/Jakarta', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  if (el) el.textContent = txt;
  if ($('#l-energy-date')) $('#l-energy-date').textContent = txt;   // halaman Energi Pimpinan
}
updateEnergyDate();
setInterval(updateEnergyDate, 30000);


/* Setelah animasi buka selesai, izinkan dropdown overview keluar dari kotak (overflow terlihat) */
document.addEventListener('transitionend', (e) => {
  if (e.target.id !== 'ov-body' || e.propertyName !== 'grid-template-rows') return;
  const wrap = $('#ov-wrap'); if (wrap && !wrap.classList.contains('collapsed')) wrap.classList.add('settled');
});

playEnter();   // animasi masuk saat halaman pertama dibuka


/* Database jadwal diubah di tab/jendela lain (mis. Admin di satu tab, dashboard Pimpinan di tab lain):
   muat ulang jadwal, perbarui status & anomali semua ruangan (tercatat di Riwayat), lalu gambar ulang. */
window.addEventListener('storage', (e) => {
  if (e.key !== 'sec.schedule' || !e.newValue) return;
  try { scheduleData.splice(0, scheduleData.length, ...JSON.parse(e.newValue)); } catch (err) { return; }
  rebuildSchedIndex();
  rooms.forEach((r) => { trackChanges(r); syncAlert(r); });
  saveRooms(); renderView();
  if (typeof sjRenderList === 'function') sjRenderList();
});

/* ---------- RESPONSIF: menu laci (tablet & ponsel) + dukungan sentuh ----------
   Layar <= 900px: sidebar menjadi laci yang dibuka tombol ☰ di header, ditutup lewat
   latar gelap, tombol Escape, atau setelah memilih menu. */
const NAV_MQ = window.matchMedia('(max-width: 900px)');
function setNavOpen(on) {
  on = !!on && NAV_MQ.matches;
  document.body.classList.toggle('nav-open', on);
  document.querySelectorAll('.menu-btn').forEach((b) => { b.setAttribute('aria-expanded', String(on)); b.setAttribute('aria-label', on ? 'Tutup menu' : 'Buka menu'); });
}
document.addEventListener('click', (e) => {
  const el = e.target.closest && e.target.closest('[data-action]');
  if (!el) return;
  const a = el.dataset.action;
  if (a === 'nav-toggle') setNavOpen(!document.body.classList.contains('nav-open'));
  else if (a === 'nav-close') setNavOpen(false);
  else if (el.closest('.sidebar') && a !== 'logo-view') setNavOpen(false);   // pilih menu → laci menutup
}, true);   // fase capture: dijalankan sebelum menu digambar ulang
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.body.classList.contains('nav-open')) setNavOpen(false); }, true);
(NAV_MQ.addEventListener ? NAV_MQ.addEventListener('change', () => setNavOpen(false)) : NAV_MQ.addListener(() => setNavOpen(false)));

/* Tooltip grafik di layar sentuh: ketuk titik/batang untuk melihat nilainya, ketuk tempat lain untuk menutup */
document.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse') return;
  const el = e.target.closest ? e.target.closest('[data-tip]') : null;
  if (!el) { chartTip.style.display = 'none'; return; }
  chartTip.textContent = el.dataset.tip;
  chartTip.style.display = 'block';
  const w = chartTip.offsetWidth;
  chartTip.style.left = Math.max(6, Math.min(e.clientX - w / 2, innerWidth - w - 6)) + 'px';
  chartTip.style.top = Math.max(6, e.clientY - 48) + 'px';
}, { passive: true });
