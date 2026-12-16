'use strict';

/* =============================================================
   data.js — LAPISAN DATA (dipisah dari logika tampilan di script.js)
   Isi: 1. Penyimpanan  2. Jam simulasi  3. Database jadwal  4. Rekap monitoring  5. Model kondisi ruangan  6. Buku besar energi
   Prototipe memakai localStorage browser (±5 MB, hanya di perangkat ini).
   Untuk produksi, ganti isi objek DB dengan pemanggilan API ke database
   server (mis. MySQL/PostgreSQL); bagian lain tidak perlu diubah.
   ============================================================= */

/* ---------- 1. PENYIMPANAN ---------- */
// Versi data: jika daftar ruangan berubah, jadwal/rekaman/riwayat lama (ruangan berbeda) dibuang agar tidak bentrok
(() => {
  try {
    if (localStorage.getItem('sec.dataVersion') !== '4') {
      ['schedule', 'monitoring', 'history', 'hourload', 'rooms', 'energy', 'daily'].forEach((k) => localStorage.removeItem('sec.' + k));
      localStorage.setItem('sec.dataVersion', '4');
    }
  } catch (e) { /* localStorage diblokir */ }
})();

const DB = {
  load(key, fallback) {
    try { const v = localStorage.getItem('sec.' + key); return v ? JSON.parse(v) : fallback; }
    catch (e) { return fallback; }
  },
  save(key, value) {
    try { localStorage.setItem('sec.' + key, JSON.stringify(value)); } catch (e) { /* penyimpanan penuh/diblokir */ }
  },
};

/* ---------- 2. JAM SISTEM (waktu nyata, WIB — Tasikmalaya, Jawa Barat) ----------
   Memakai jam internal perangkat yang dikonversi ke Asia/Jakarta (UTC+7), apa pun zona waktu perangkatnya.
   `now` adalah objek Date yang field jam/tanggalnya (getHours, getDate, …) sudah berisi waktu dinding WIB.
   Jam operasional gedung 07.00–17.00; di luar itu semua ruangan tutup (kosong, lampu & AC mati). */
const Clock = (() => {
  const p = (n) => String(n).padStart(2, '0');
  const wib = () => { const w = new Date(Date.now() + 7 * 3600000); return new Date(w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate(), w.getUTCHours(), w.getUTCMinutes(), w.getUTCSeconds()); };
  return {
    get now() { return wib(); },
    advance() { /* jam berjalan sendiri mengikuti waktu nyata */ },
    /** Cap waktu "YYYY-MM-DD HH.MM"; offsetMin = mundur sekian menit (dipakai untuk riwayat awal) */
    stamp(offsetMin = 0) { const d = new Date(wib().getTime() - offsetMin * 60000); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}`; },
    dateKey() { return this.stamp().slice(0, 10); },
    isOpen() { const n = wib(), m = n.getHours() * 60 + n.getMinutes(); return m >= 7 * 60 && m < 17 * 60; },
  };
})();

/* ---------- 3. DATABASE JADWAL ----------
   Satu baris = satu kegiatan: { id, room, day (0=Minggu … 6=Sabtu), start, end, title, code, sks, lecturer, lecturer2, kelas, prodi }
   Isi awal: jadwal asli UPI Tasikmalaya semester 2026-1 untuk Gedung C (Dewi Sartika) → jadwal-gedung-c.js.
   Admin dapat menambah / mengubah / menghapus lewat Pengaturan → Edit database jadwal (Schedule di bawah). */
const SCHEDULE_SRC = `upi-${JADWAL_SOURCE.semester}`;
let scheduleData = DB.load('schedule', null);
if (!scheduleData || DB.load('scheduleSrc', '') !== SCHEDULE_SRC) {     // pertama kali / masih data contoh lama → pakai jadwal asli
  scheduleData = JADWAL_AWAL.map((x) => ({ ...x }));
  DB.save('schedule', scheduleData); DB.save('scheduleSrc', SCHEDULE_SRC); DB.save('scheduleLib', 1);
}
if (!DB.load('scheduleLib', 0)) {                                     // database yang sudah ada: tambahkan layanan perpustakaan sekali, perubahan admin tetap utuh
  JADWAL_PERPUSTAKAAN.forEach((x) => { if (!scheduleData.some((y) => y.id === x.id)) scheduleData.push({ ...x }); });
  DB.save('schedule', scheduleData); DB.save('scheduleLib', 1);
}

const toMinutes = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

/** Kegiatan yang sedang berlangsung di ruangan pada waktu `date`.
 *  leadMin = jadwal dianggap "segera mulai" sekian menit sebelum jam mulai. Hasil null jika tidak ada. */
function findSchedule(roomId, date, leadMin = 0) {
  const minutes = date.getHours() * 60 + date.getMinutes();
  const s = scheduleData.find((x) => x.room === roomId && x.day === date.getDay() &&
    minutes >= toMinutes(x.start) - leadMin && minutes < toMinutes(x.end));
  return s ? { ...s, upcoming: minutes < toMinutes(s.start) } : null;
}

/* ---------- 4. REKAP MONITORING ----------
   Baris: [waktu, idRuangan, status, namaKegiatan, lampu(1/0), ac(1/0), sensor(1/0), jenisAnomali]
   Rekaman disimpan untuk tahun ini dan tahun lalu; dihapus otomatis 1 Januari dua tahun setelahnya (purge). Disimpan maksimal `max` baris (yang terlama dibuang agar localStorage tidak penuh). */
const Monitoring = {
  max: 6000,
  rows: DB.load('monitoring', []),
  cutoff: DB.load('monitoringCutoff', 0),                        // waktu (ms) terakhir kali rekapan dihapus; data sebelum itu tidak dimunculkan lagi
  /** Hapus otomatis: catatan sistem disimpan untuk tahun ini dan tahun lalu saja. Data suatu tahun dihapus pada
   *  1 Januari 00.00 WIB dua tahun setelahnya (mis. data 2025 dihapus 1 Januari 2027), agar database tidak berat. */
  purge() {
    const limit = `${Clock.now.getFullYear() - 1}-01-01 00.00`;
    const keep = this.rows.filter((r) => r[0] >= limit);          // format waktu "YYYY-MM-DD HH.MM" → bisa dibandingkan sebagai teks
    if (keep.length !== this.rows.length) { this.rows = keep; DB.save('monitoring', this.rows); }
    const ev = this.events.filter((e) => e[0] >= limit);
    if (ev.length !== this.events.length) { this.events = ev; DB.save('monitoringEvents', this.events); }
  },
  /* Kejadian (sama dengan log Riwayat, timestamp sama persis): anomali muncul/berakhir, gangguan & pemulihannya,
     perubahan otomatis, dan intervensi admin. Baris: [waktu, idRuangan, namaRuangan, key, kejadian, status, kegiatan, lampu, ac, sensor, anomali] */
  events: DB.load('monitoringEvents', []),
  maxEvents: 5000,
  addEvent(e) {
    this.events.push(e);
    this.purge();
    if (this.events.length > this.maxEvents) this.events.splice(0, this.events.length - this.maxEvents);
    DB.save('monitoringEvents', this.events);
  },
  /** Hapus seluruh rekaman. Rekapan unduhan hanya memuat data setelah titik ini (data simulasi lama tidak dibangkitkan ulang). */
  clear() {
    this.rows = []; this.events = []; this.cutoff = Clock.now.getTime();
    DB.save('monitoring', this.rows); DB.save('monitoringEvents', this.events); DB.save('monitoringCutoff', this.cutoff);
  },
  add(newRows) {
    this.rows.push(...newRows);
    this.purge();
    if (this.rows.length > this.max) this.rows.splice(0, this.rows.length - this.max);
    DB.save('monitoring', this.rows);
  },
};


/* ---------- 5. MODEL KONDISI RUANGAN (untuk waktu yang sudah lewat) ----------
   Satu fungsi deterministik: kondisi ruangan pada waktu `t` yang belum/tidak terekam langsung.
   DIPAKAI BERSAMA oleh (a) rekap unduhan (export.js) dan (b) buku besar energi di bawah,
   sehingga lampu/AC "ON" pada rekap = kWh yang tercatat pada grafik energi pada jam yang sama. */
function hash01(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 10000) / 10000;
}

const schedIndex = {};                                   // "idRuangan|hari" → daftar kegiatan (menit mulai/selesai)
function rebuildSchedIndex() {
  Object.keys(schedIndex).forEach((k) => delete schedIndex[k]);
  scheduleData.forEach((x) => { (schedIndex[`${x.room}|${x.day}`] = schedIndex[`${x.room}|${x.day}`] || []).push({ ...x, s: toMinutes(x.start), e: toMinutes(x.end) }); });
}
rebuildSchedIndex();

/** Operasi database jadwal (dipakai editor jadwal di script.js). Setiap perubahan langsung disimpan & dipakai seluruh sistem. */
const Schedule = {
  DAYS: ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'],
  get list() { return scheduleData; },
  get(id) { return scheduleData.find((x) => x.id === id); },
  save() { DB.save('schedule', scheduleData); rebuildSchedIndex(); },
  /** Jadwal lain di ruangan & hari yang sama yang waktunya bertabrakan dengan `item` */
  conflicts(item) {
    const s = toMinutes(item.start), e = toMinutes(item.end);
    return scheduleData.filter((x) => x.id !== item.id && x.room === item.room && x.day === item.day && s < toMinutes(x.end) && toMinutes(x.start) < e);
  },
  add(item) { const it = { ...item, id: `J${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}` }; scheduleData.push(it); this.save(); return it; },
  update(id, patch) { const it = this.get(id); if (!it) return null; Object.assign(it, patch); this.save(); return it; },
  remove(id) { const i = scheduleData.findIndex((x) => x.id === id); if (i < 0) return null; const [it] = scheduleData.splice(i, 1); this.save(); return it; },
  /** Kembalikan ke data induk (file yang terakhir dimasukkan admin) + jadwal perpustakaan (konstanta) */
  reset() { scheduleData.length = 0; jadwalAwal().forEach((x) => scheduleData.push({ ...x })); this.save(); },
  /** Ganti data induk dengan isi file baru (data induk lama ditimpa & dihapus), lalu database = data induk baru + perpustakaan */
  setInduk(file, items) {
    DB.save('jadwalInduk', { file, items: items.filter((x) => !LIB_ROOMS.includes(x.room)), at: Clock.stamp() });
    this.reset();
  },
};

/** Kegiatan akhir pekan di Gedung C (kadang ada, bukan rutin, bukan pula jarang): ditentukan deterministik per tanggal.
 *  ±40% hari Sabtu/Minggu ada kegiatan khusus. Urutan frekuensi: Ballroom paling sering → beberapa ruang kuliah
 *  (rata-rata ±2 ruang dari 24 pada hari aktif) → ruang sidang → ruang rapat. Perpustakaan tutup: tidak ada konsumsi energi. */
const WEEKEND_P = { Kelas: 0.08, Sidang: 0.1, Rapat: 0.12, Ballroom: 0.3, Perpustakaan: 0, Lainnya: 0 };
const WEEKEND_WINDOWS = [[8 * 60, 12 * 60], [9 * 60, 15 * 60], [13 * 60, 16 * 60]];
const isWeekend = (d) => d.getDay() === 0 || d.getDay() === 6;
function weekendEvent(room, t) {
  const dk = `${t.getFullYear()}-${t.getMonth() + 1}-${t.getDate()}`;
  if (hash01(`WD|${dk}`) >= 0.4) return null;
  if (hash01(`WR|${room.id}|${dk}`) >= (WEEKEND_P[room.type] || 0)) return null;
  const [s, e] = WEEKEND_WINDOWS[Math.floor(hash01(`WT|${room.id}|${dk}`) * 3)];
  const hm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  return { room: room.id, start: hm(s), end: hm(e), s, e };   // tanpa nama kegiatan: bukan jadwal resmi
}
/** Apakah ada ruangan berkegiatan pada tanggal akhir pekan ini? */
/** Kegiatan malam (setelah jam kerja 17.00 sampai 21.00 / 23.00 / 24.00): kadang ada, di hari kerja maupun akhir pekan.
 *  Logikanya sama dengan kegiatan akhir pekan: deterministik per tanggal, bukan rutin, bukan pula jarang
 *  (±30% hari ada kegiatan malam). Ballroom paling sering, lalu ruang kuliah, ruang rapat, ruang sidang. Perpustakaan tutup. */
const LATE_P = { Kelas: 0.05, Sidang: 0.04, Rapat: 0.1, Ballroom: 0.25, Perpustakaan: 0, Lainnya: 0 };
const LATE_WINDOWS = [[17 * 60, 21 * 60], [18 * 60, 23 * 60], [19 * 60, 24 * 60]];
function lateEvent(room, t) {
  const dk = `${t.getFullYear()}-${t.getMonth() + 1}-${t.getDate()}`;
  if (hash01(`LD|${dk}`) >= 0.3) return null;
  if (hash01(`LR|${room.id}|${dk}`) >= (LATE_P[room.type] || 0)) return null;
  const [s, e] = LATE_WINDOWS[Math.floor(hash01(`LT|${room.id}|${dk}`) * 3)];
  const hm = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  return { room: room.id, start: hm(s), end: hm(e), s, e };   // tanpa nama kegiatan: bukan jadwal resmi
}
/** Aktivitas di luar jam/hari kerja pada tanggal t (akhir pekan + malam). Kegiatannya TIDAK diberi nama dan TIDAK dihitung sebagai jadwal:
 *  energinya tetap dihitung; ruangan terisi → "Penggunaan ruangan di luar jadwal", kosong tetapi lampu/AC menyala → "Pemborosan". */
const extraEvents = (room, t) => [isWeekend(t) ? weekendEvent(room, t) : null, lateEvent(room, t)].filter(Boolean);
const hasWeekendEvent = (d) => rooms.some((r) => weekendEvent(r, d));
/** Apakah ruangan sedang ada aktivitas di luar jam/hari kerja (tanpa nama kegiatan)? leadMin = menit sebelum mulai */
function hasOffHoursActivity(roomId, date, leadMin = 0) {
  const room = typeof rooms !== 'undefined' ? rooms.find((r) => r.id === roomId) : null;
  const m = date.getHours() * 60 + date.getMinutes();
  return !!room && extraEvents(room, date).some((x) => m >= x.s - leadMin && m < x.e);
}

/** @returns {{st:'occupied'|'empty'|'lost', sch:object|null, lamp:boolean, ac:boolean, sensor:0|1, kind:string}}
 *  Kondisi bertahan per blok 30 menit (sensor per 60 menit) agar tidak berkedip tiap menit. */
function modelState(room, t) {
  const ymd = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  if (room.since && ymd < room.since) return { st: '', sch: null, lamp: false, ac: false, sensor: 1, kind: '' };   // ruangan belum terdaftar pada tanggal itu
  const min = t.getHours() * 60 + t.getMinutes();
  const dk = `${t.getFullYear()}-${t.getMonth() + 1}-${t.getDate()}`;
  const items = schedIndex[`${room.id}|${t.getDay()}`] || [];                         // jadwal resmi (termasuk kelas Sabtu/Minggu & malam)
  const extra = extraEvents(room, t);                                                  // aktivitas di luar jam/hari kerja (tanpa nama)
  const sch = items.find((x) => min >= x.s && min < x.e) || null;                 // kegiatan terjadwal tepat pada waktu t
  if (!room.iot) return { st: 'lost', sch, lamp: false, ac: false, sensor: 2, kind: 'disruption' };   // sensor IoT tidak terhubung: Tidak terdeteksi (sensor = 2)
  const b0 = Math.floor(min / 30) * 30;
  const schB = items.find((x) => b0 >= x.s && b0 < x.e) || extra.find((x) => b0 >= x.s && b0 < x.e) || null;   // jadwal/aktivitas pada awal blok (menentukan peluang terisi)
  const act = !!sch || extra.some((x) => min >= x.s && min < x.e);
  if ((isWeekend(t) || min < 7 * 60 || min >= 17 * 60) && !act && !schB) return { st: 'empty', sch: null, lamp: false, ac: false, sensor: 1, kind: room.controllable ? '' : 'disruption' };   // akhir pekan / di luar jam kerja tanpa kegiatan: ruangan tutup, perangkat mati
  const blk = `${room.id}|${dk}|${Math.floor(min / 30)}`;
  const lost = false;                                               // sensor putus tidak dibuat acak: gangguan hanya dari kejadian nyata (IoT di script.js)
  const here = hash01(`P|${blk}`) < (schB ? 0.9 : 0.07);            // ada jadwal → hampir selalu terisi
  const a = hash01(`A|${blk}`), b = hash01(`B|${blk}`);
  const lampRaw = lost ? a < 0.5 : here ? a < 0.93 : a < 0.12;
  const lamp = lampRaw && !!room.lampCtl, ac = lampRaw && b < 0.88 && !!room.acCtl;   // perangkat tanpa kontrol terhubung selalu OFF
  const st = lost ? 'lost' : here ? 'occupied' : 'empty';
  const kind = lost || !room.controllable ? 'disruption'                      // sensor putus / kontrol tidak bisa diakses: Tidak terdeteksi
    : st === 'empty' && (lamp || ac) ? 'waste'
    : st === 'occupied' && !sch ? 'offschedule' : '';
  return { st, sch, lamp, ac, sensor: lost ? 0 : 1, kind };
}

/* ---------- 6. BUKU BESAR ENERGI (sumber tunggal semua angka kWh) ----------
   Per ruangan, per jam (00–23), terpisah lampu & AC, plus dua catatan peristiwa:
     waste = kWh terpakai saat ruangan Empty tetapi lampu/AC menyala   (= kejadian "Pemborosan")
     off   = kWh terpakai saat ruangan terisi tanpa jadwal            (= "Penggunaan di luar jadwal")
   Hari ini : bagian yang sudah lewat sebelum aplikasi dibuka diisi dari model di atas (disesuaikan dengan kondisi
              ruangan saat ini), selanjutnya ditambah tiap menit simulasi dari kondisi ruangan yang sebenarnya.
   Hari lalu: hasil arsip hari simulasi yang sudah selesai; jika belum ada arsip → dihitung dari model yang sama.
   Dihitung 24 jam: jam kerja 07.00–17.00 + aktivitas di luar jam/hari kerja (malam/akhir pekan, tanpa nama kegiatan). Akhir pekan umumnya tutup, tetapi kadang ada kegiatan (weekendEvent) sehingga tidak selalu 0 kWh. */
const Energy = (() => {
  const OPEN = 0, STEP = 5;                              // seluruh 24 jam dihitung: aktivitas di luar jam/hari kerja juga memakai energi
  const dayKey = (d) => { const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
  const blank = (date) => ({ date, lamp: {}, ac: {}, waste: {}, off: {} });
  let L = blank(Clock.dateKey());
  let daily = DB.load('daily', {});                       // arsip hari selesai: { 'YYYY-MM-DD': { idRuangan: [lampu, ac, waste, off] } }
  const cache = new Map();                                 // hasil model hari lalu
  const PW = {};                                           // daya SAAT INI per ruangan (kW) + jenis kondisinya: dasar proyeksi sisa jam berjalan
  const sumArr = (a) => (a ? a.reduce((s, v) => s + v, 0) : 0);
  const r4 = (v) => Math.round(v * 1e4) / 1e4;

  /** Integrasi model 07.00 → toMin untuk satu ruangan pada tanggal `date`.
   *  ov (opsional, hari ini saja): selaraskan dengan kondisi ruangan saat ini (lama perangkat menyala / lama kosong-menyala). */
  function integrate(room, date, toMin, ov) {
    const lamp = Array(24).fill(0), ac = Array(24).fill(0);
    let waste = 0, off = 0;
    const t = new Date(date);
    toMin = Math.min(toMin, 24 * 60);
    for (let m = OPEN; m < toMin; m += STEP) {
      const w = Math.min(STEP, toMin - m);
      t.setHours(Math.floor(m / 60), m % 60, 0, 0);
      const s = modelState(room, t);
      let l = s.lamp, a = s.ac, st = s.st;
      if (ov) {
        if (m >= toMin - ov.devOn) { if (ov.lamp) l = true; if (ov.ac) a = true; }
        if (ov.emptyOn && m >= toMin - ov.emptyOn) st = 'empty';
      }
      const kwhL = l ? room.lampW * w / 60000 : 0, kwhA = a ? room.acW * w / 60000 : 0;
      lamp[Math.floor(m / 60)] += kwhL; ac[Math.floor(m / 60)] += kwhA;
      if (st === 'empty' && room.controllable) waste += kwhL + kwhA;   // sama dengan aturan anomali: Pemborosan hanya bila perangkat bisa dikontrol
      else if (st === 'occupied' && !s.sch && room.controllable) off += kwhL + kwhA;
    }
    return { lamp, ac, waste, off };
  }

  const E = {
    get date() { return L.date; },

    /** Panggil sekali setelah daftar ruangan & kondisinya siap */
    init(rooms) {
      const saved = DB.load('energy', null);
      const nowMin = Clock.now.getHours() * 60 + Clock.now.getMinutes();
      if (saved && saved.date === Clock.dateKey()) {
        L = saved;
        rooms.forEach((r) => {                               // ruangan yang belum tercatat: baru ditambahkan → mulai 0; lainnya → susun dari model
          if (L.lamp[r.id]) return;
          if (r.since) { E.addRoom(r.id); return; }
          const x = integrate(r, Clock.now, nowMin, { devOn: r.devOnMin || 0, lamp: r.lampOn, ac: r.acOn, emptyOn: r.emptyOnMinutes || 0 });
          L.lamp[r.id] = x.lamp; L.ac[r.id] = x.ac; L.waste[r.id] = x.waste; L.off[r.id] = x.off;
        });
        return;
      }
      if (saved && saved.date && saved.date < Clock.dateKey() && !daily[saved.date]) {   // dashboard ditutup lewat tengah malam: arsipkan buku hari terakhir
        const rec = {};
        Object.keys(saved.lamp || {}).forEach((id) => { rec[id] = [r4(sumArr(saved.lamp[id])), r4(sumArr(saved.ac[id])), r4(saved.waste[id] || 0), r4(saved.off[id] || 0)]; });
        daily[saved.date] = rec; DB.save('daily', daily); cache.clear();
      }
      L = blank(Clock.dateKey());
      rooms.forEach((r) => {
        const x = integrate(r, Clock.now, nowMin, { devOn: r.devOnMin || 0, lamp: r.lampOn, ac: r.acOn, emptyOn: r.emptyOnMinutes || 0 });
        L.lamp[r.id] = x.lamp; L.ac[r.id] = x.ac; L.waste[r.id] = x.waste; L.off[r.id] = x.off;
      });
    },

    /** Ruangan baru: buku besar hari ini mulai dari 0 */
    addRoom(id) { L.lamp[id] = Array(24).fill(0); L.ac[id] = Array(24).fill(0); L.waste[id] = 0; L.off[id] = 0; },
    /** Ruangan dihapus: buang dari buku besar hari ini (angka gedung ikut menyesuaikan) */
    removeRoom(id) { delete L.lamp[id]; delete L.ac[id]; delete L.waste[id]; delete L.off[id]; delete PW[id]; },

    /** Simpan daya saat ini tiap ruangan (panggil tiap menit, setelah kondisi ruangan diperbarui). cls(r) → { empty, occupied, scheduled }.
     *  Dipakai untuk proyeksi: bila kondisi (mis. anomali pemborosan / penggunaan di luar jadwal dengan lampu & AC menyala) bertahan
     *  sampai akhir jam ini, energinya langsung tampak pada jam berjalan dan total hari ini, tidak menunggu menit demi menit terkumpul. */
    setPower(rooms, cls) {
      rooms.forEach((r) => {
        const c = cls(r);
        PW[r.id] = { lamp: r.lampOn ? r.lampW / 1000 : 0, ac: r.acOn ? r.acW / 1000 : 0, kind: c.empty ? 'waste' : (c.occupied && !c.scheduled) ? 'off' : '' };
      });
    },
    /** Proyeksi sisa jam berjalan (kWh) bila kondisi sekarang bertahan sampai pergantian jam */
    proj(id) {
      const p = PW[id];
      if (!p) return { lamp: 0, ac: 0, waste: 0, off: 0 };
      const h = (60 - Clock.now.getMinutes()) / 60, lamp = p.lamp * h, ac = p.ac * h, t = lamp + ac;
      return { lamp, ac, waste: p.kind === 'waste' ? t : 0, off: p.kind === 'off' ? t : 0 };
    },

    /** Tambah energi 1 menit simulasi (panggil SEBELUM jam maju). cls(r) → { empty, occupied, scheduled } */
    tick(rooms, cls) {
      const h = Clock.now.getHours();
      rooms.forEach((r) => {
        const kl = r.lampOn ? r.lampW / 60000 : 0, ka = r.acOn ? r.acW / 60000 : 0;
        L.lamp[r.id][h] += kl; L.ac[r.id][h] += ka;
        const c = cls(r);
        if (c.empty) L.waste[r.id] += kl + ka;
        else if (c.occupied && !c.scheduled) L.off[r.id] += kl + ka;
      });
    },

    /** Pergantian hari: arsipkan hari ini, mulai buku baru */
    rollover(rooms) {
      const rec = {};
      rooms.forEach((r) => { rec[r.id] = [r4(sumArr(L.lamp[r.id])), r4(sumArr(L.ac[r.id])), r4(L.waste[r.id]), r4(L.off[r.id])]; });
      daily[L.date] = rec;
      Object.keys(daily).sort().slice(0, -60).forEach((k) => delete daily[k]);       // simpan 60 hari terakhir
      DB.save('daily', daily);
      L = blank(Clock.dateKey());
      rooms.forEach((r) => { L.lamp[r.id] = Array(24).fill(0); L.ac[r.id] = Array(24).fill(0); L.waste[r.id] = 0; L.off[r.id] = 0; });
    },

    /* ----- REKAPITULASI ENERGI (unduhan .csv/.xlsx/.pdf · export-energi.js) -----
       Rekap berjalan per siklus 1 tahun kalender, dimulai dari `recapStart` (YYYY-MM-DD).
       Awal pemakaian: 1 Januari tahun berjalan. Setelah dihapus: hari penghapusan.
       Setelah 1 tahun, siklus berikutnya dimulai otomatis (rekap baru yang kosong), sama seperti rekapitulasi monitoring. */
    recapStart() {
      let s = DB.load('energyRecapStart', null);
      if (!s) { s = `${Clock.now.getFullYear()}-01-01`; DB.save('energyRecapStart', s); }
      return s;
    },
    /** kWh yang sudah terpakai pada hari penghapusan, sebelum rekap dihapus (dikurangkan dari hari itu) */
    recapBase() { return DB.load('energyRecapBase', null); },
    /** Hapus rekapitulasi energi: rekap dimulai ulang dari saat ini. Data sebelumnya tidak dimuat lagi di file rekap.
     *  (Grafik dashboard hari ini tetap memakai buku besar energi.) */
    clear(rooms) {
      const today = Clock.dateKey(), kwh = {};
      rooms.forEach((r) => { const x = E.roomDay(r, 0); kwh[r.id] = r4(x.lamp + x.ac); });
      DB.save('energyRecapStart', today); DB.save('energyRecapBase', { date: today, kwh });
    },

    save() {
      const rnd = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Array.isArray(v) ? v.map(r4) : r4(v)]));
      DB.save('energy', { date: L.date, lamp: rnd(L.lamp), ac: rnd(L.ac), waste: rnd(L.waste), off: rnd(L.off) });
    },

    /* ----- pembacaan HARI INI ----- */
    sum(kind, id) { return sumArr(L[kind][id]) + E.proj(id)[kind]; },    // 'lamp' | 'ac' (tercatat + proyeksi sisa jam berjalan)
    waste(id) { return (L.waste[id] || 0) + E.proj(id).waste; },
    off(id) { return (L.off[id] || 0) + E.proj(id).off; },
    /** kWh ruangan pada jam h (null jika jam itu belum terjadi) */
    roomHour(id, h) { const cur = Clock.now.getHours(); if (h > cur) return null; const p = h === cur ? E.proj(id) : null; return L.lamp[id][h] + L.ac[id][h] + (p ? p.lamp + p.ac : 0); },
    /** Beban gedung per jam 00–23 (kWh); null = belum terjadi */
    hourly(rooms) {
      const cur = Clock.now.getHours();
      return Array.from({ length: 24 }, (_, h) => h > cur ? null : rooms.reduce((s, r) => { const p = h === cur ? E.proj(r.id) : null; return s + L.lamp[r.id][h] + L.ac[r.id][h] + (p ? p.lamp + p.ac : 0); }, 0));
    },

    /* ----- pembacaan HARI LALU ----- */
    /** Energi satu ruangan pada hari ke-`ago` sebelum hari ini (0 = hari ini). → { lamp, ac, waste, off } (kWh) */
    roomDay(room, ago) {
      if (ago === 0) { const p = E.proj(room.id); return { lamp: sumArr(L.lamp[room.id]) + p.lamp, ac: sumArr(L.ac[room.id]) + p.ac, waste: L.waste[room.id] + p.waste, off: L.off[room.id] + p.off }; }
      const d = new Date(Clock.now); d.setDate(d.getDate() - ago);
      const dk = dayKey(d);
      if (room.since && dk < room.since) return { lamp: 0, ac: 0, waste: 0, off: 0 };   // ruangan belum terdaftar pada hari itu
      if (daily[dk] && daily[dk][room.id]) { const [lamp, ac, waste, off] = daily[dk][room.id]; return { lamp, ac, waste, off }; }
      const ck = `${room.id}|${dk}`;
      if (!cache.has(ck)) {
        const x = integrate(room, d, 24 * 60);
        cache.set(ck, { lamp: sumArr(x.lamp), ac: sumArr(x.ac), waste: x.waste, off: x.off });
      }
      return cache.get(ck);
    },
  };
  return E;
})();
