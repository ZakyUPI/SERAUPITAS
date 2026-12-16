'use strict';

/* =============================================================
   export.js — UNDUH REKAPITULASI MONITORING (.csv · .xlsx · .pdf)
   Tabel mengikuti template referensi (format lebar):
     baris 1 : "Waktu" + nama ruangan (tiap ruangan melebar 6 kolom)
     baris 2 : Status | Kegiatan | Lampu | AC | Sensor | Anomali
     baris 3+: satu baris per waktu pencatatan
   Tampilan dirapikan: nilai berhuruf kapital yang konsisten, pemisah antarhari, kelompok ruangan bergaris tegas,
   warna penanda (Occupied, ON, N/A, anomali). Pembuat file ditulis sendiri (tanpa library luar) agar tetap jalan offline:
     · .xlsx  = ZIP berisi XML, kertas A4 landscape, 2 ruangan per halaman, judul kolom diulang tiap halaman
     · .pdf   = PDF 1.4 (Helvetica bawaan), kertas A4 landscape, 2 ruangan per blok, pita tanggal tiap hari
   ============================================================= */

/* Pilihan rentang unduhan rekap monitoring (logika sama dengan grafik energi):
   d1/d3/d5/d7 : 1/3/5/7 hari terakhir (sampai saat ini)
   m1          : KALENDER — bulan berjalan, tanggal 1 pukul 00.00 s.d. saat ini
   m3 / m6     : 3 / 6 bulan ke belakang dengan HARI INI sebagai jangkar
   y1          : KALENDER — 1 Januari tahun ini s.d. saat ini
   ly          : TAHUN LALU — 1 Januari s.d. 31 Desember tahun lalu
   Pilihan tahun ini (d1–y1) tidak memuat data sebelum 1 Januari tahun ini (data dimulai ulang tiap 1 Januari 00.00).
   Catatan sistem disimpan sampai 1 Januari dua tahun berikutnya, jadi tahun sebelum "tahun lalu" sudah tidak tersedia. */
const RECAP_PERIODS = { d1: '1 hari', d3: '3 hari', d5: '5 hari', d7: '7 hari', m1: '1 bulan', m3: '3 bulan', m6: '6 bulan', y1: '1 tahun', ly: 'Tahun lalu' };
function recapRange(period) {
  const now = new Date(Clock.now), y = now.getFullYear(), yearStart = new Date(y, 0, 1);
  const day0 = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  let start, end = now;
  if (period === 'ly') { start = new Date(y - 1, 0, 1); end = new Date(y - 1, 11, 31, 23, 59, 59); }
  else if (period === 'y1') start = yearStart;
  else if (period === 'm1') start = new Date(y, now.getMonth(), 1);
  else if (period === 'm3' || period === 'm6') { const t = day0(now); start = new Date(t.getFullYear(), t.getMonth() - (period === 'm3' ? 3 : 6), t.getDate() + 1); }
  else start = new Date(now.getTime() - (+String(period).slice(1) || 1) * 86400000);
  if (period !== 'ly' && start < yearStart) start = yearStart;          // tahun ini: mulai paling awal 1 Januari 00.00
  const days = Math.max(1, Math.ceil((end - start) / 86400000));
  const label = period === 'ly' ? `Tahun lalu (${y - 1})` : period === 'y1' ? `1 tahun (${y})` : RECAP_PERIODS[period] || period;
  return { start, end, days, label };
}
const RECAP_SUB = ['Status', 'Kegiatan', 'Lampu', 'AC', 'Sensor', 'Anomali'];
const ANOMALI_TEXT = { waste: 'Pemborosan', offschedule: 'Di luar jadwal', disruption: 'Tidak terdeteksi' };
const R_DAY = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const R_MON = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const R_DASH = '–';

// hash01() & modelState() ada di data.js (model kondisi ruangan yang sama dengan buku besar energi)

/** Kerapatan data per format. CSV/XLSX rapat; PDF lebih jarang supaya jumlah halaman tetap wajar.
 *  step = jarak menit antar pencatatan (jam kerja 07.00–17.00) · stride = jarak hari (7 = mingguan) */
function recapGranularity(days, format) {
  if (format === 'pdf') {
    if (days <= 3) return { step: 60, stride: 1 };
    if (days <= 7) return { step: 120, stride: 1 };
    if (days <= 31) return { step: 240, stride: 1 };
    return { step: 600, stride: days <= 186 ? 7 : 14 };          // 1 pencatatan (08.00) per minggu / per 2 minggu
  }
  return { step: days <= 7 ? 15 : days <= 31 ? 30 : days <= 186 ? 60 : 120, stride: 1 };
}
const granularityText = ({ step, stride }) =>
  stride > 1 ? `tiap ${stride} hari, pukul 08.00` : step >= 60 ? `tiap ${step / 60} jam` : `tiap ${step} menit`;

/** Susun tabel rekapan `days` hari terakhir (sampai jam simulasi sekarang).
 *  Rekaman asli diambil dari Monitoring; waktu sebelum rekaman pertama diisi data historis simulasi. */
function buildRecapTable(period, format) {
  const rg = recapRange(period), days = rg.days;
  const { step, stride } = recapGranularity(days, format);
  const keepFrom = new Date(Clock.now.getFullYear() - 1, 0, 1).getTime();    // catatan tersimpan sejak 1 Januari tahun lalu
  const end = rg.end, start = new Date(Math.max(rg.start.getTime(), Monitoring.cutoff || 0, keepFrom));   // tidak memuat data sebelum rekapan terakhir dihapus
  const midnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const endDay = midnight(end);
  const dayDiff = (d) => Math.round((endDay - midnight(d)) / 86400000);
  const slots = step >= 600 ? [8 * 60] : Array.from({ length: Math.ceil(600 / step) }, (_, i) => 7 * 60 + i * step);
  const onGrid = (t) => slots.includes(t.getHours() * 60 + t.getMinutes()) && dayDiff(t) % stride === 0;
  const parse = (st) => { const [d, t] = st.split(' '), [y, mo, da] = d.split('-').map(Number), [h, mi] = t.split('.').map(Number); return new Date(y, mo - 1, da, h, mi); };

  const cells = new Map();                                    // waktu (ms) → Map(idRuangan → catatan)
  const put = (t, id, rec) => { const k = t.getTime(); if (!cells.has(k)) cells.set(k, new Map()); cells.get(k).set(id, rec); };

  Monitoring.rows.forEach(([stamp, id, st, title, lamp, ac, sensor, kind]) => {
    const t = parse(stamp);
    if (t >= start && t <= end && onGrid(t)) put(t, id, { st, title, lamp, ac, sensor, kind });
  });
  const firstReal = Monitoring.cutoff ? new Date(0) : Monitoring.rows.length ? parse(Monitoring.rows[0][0]) : end;   // setelah rekapan dihapus, tidak ada data simulasi pengisi

  // Data historis simulasi (hari kerja) untuk rentang sebelum rekaman pertama
  for (let day = midnight(start); day <= end; day.setDate(day.getDate() + 1)) {
    if ((isWeekend(day) && !hasWeekendEvent(day)) || dayDiff(day) % stride !== 0) continue;   // akhir pekan hanya jika ada kegiatan
    slots.forEach((m) => {
      const t = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, m);
      if (t < start || t >= firstReal) return;
      rooms.forEach((r) => {
        const ms = modelState(r, t);                             // kondisi yang sama dengan yang dipakai buku besar energi
        if (!ms.st) return;                                      // ruangan belum terdaftar pada waktu itu
        put(t, r.id, { st: ms.st, title: ms.sch ? ms.sch.title : "", lamp: +ms.lamp, ac: +ms.ac, sensor: ms.sensor, kind: ms.kind });
      });
    });
  }

  const pad = (n) => String(n).padStart(2, '0');
  const fmt = (d) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}.${pad(d.getMinutes())}`;
  const rows = [...cells.keys()].sort((a, b) => a - b).map((k) => {
    const t = new Date(k);
    return {
      t, time: fmt(t), iso: `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())} ${pad(t.getHours())}:${pad(t.getMinutes())}`,
      day: `${R_DAY[t.getDay()]}, ${t.getDate()} ${R_MON[t.getMonth()]} ${t.getFullYear()}`, hm: `${pad(t.getHours())}.${pad(t.getMinutes())}`,
      cells: rooms.map((r) => {
        const c = cells.get(k).get(r.id);
        if (!c) return { st: '', keg: '', lamp: '', ac: '', sensor: '', anom: '', kind: '', raw: '' };
        const s = findSchedule(r.id, t, CONFIG.scheduleLeadMin);
        return {
          raw: c.st,
          st: STATUS_LABEL[c.st] || c.st,
          keg: c.title ? (s && s.title === c.title ? `${c.title} - ${s.kelas}` : c.title) : R_DASH,
          lamp: c.lamp ? 'ON' : 'OFF', ac: c.ac ? 'ON' : 'OFF',
          sensor: c.sensor === 2 ? 'Tidak terhubung' : c.sensor ? 'Terhubung' : 'Terputus',
          anom: c.kind ? ANOMALI_TEXT[c.kind] : R_DASH, kind: c.kind,
        };
      }),
    };
  });
  const label = rg.label;
  // Riwayat kejadian (timestamp sama dengan halaman Riwayat & notifikasi Anomali), urut dari yang terlama
  const SENSOR_TXT = { 1: 'Terhubung', 0: 'Terputus', 2: 'Tidak terhubung' };
  const events = Monitoring.events
    .map((e) => ({ e, t: parse(e[0]) }))
    .filter(({ t }) => t >= start && t <= end)
    .sort((a, b) => a.t - b.t)
    .map(({ e, t }) => {
      const [, , name, key, msg, st, title, lamp, ac, sensor, kind] = e, has = st !== '' && st !== undefined && st !== null;
      return {
        t, time: fmt(t), iso: `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())} ${pad(t.getHours())}:${pad(t.getMinutes())}`,
        room: name || 'Sistem', key: key || R_DASH, msg, raw: has ? st : '',
        st: has ? (STATUS_LABEL[st] || st) : R_DASH, keg: has && title ? title : R_DASH,
        lamp: has && lamp !== null ? (lamp ? 'ON' : 'OFF') : R_DASH, ac: has && ac !== null ? (ac ? 'ON' : 'OFF') : R_DASH,
        sensor: has && sensor !== null && sensor !== undefined ? SENSOR_TXT[sensor] : R_DASH, anom: kind ? ANOMALI_TEXT[kind] : R_DASH, kind,
      };
    });
  return { events, rooms: rooms.map((r) => r.name), keys: rooms.map((r) => r.code), rows, label, start: fmt(start), end: fmt(end), interval: granularityText({ step, stride }) };
}

const rowValues = (row) => [row.iso, ...row.cells.flatMap((c) => [c.st, c.keg, c.lamp, c.ac, c.sensor, c.anom])];

/* ---------------------------- CSV ----------------------------
   Data mentah (mudah diolah ulang): waktu ISO "YYYY-MM-DD HH:MM", baris 1 = key + nama ruangan, baris 2 = sub kolom. */
function toCsv(tbl) {
  const q = (v) => { const t = String(v); return /[",\n;]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const head1 = ['Waktu', ...tbl.rooms.flatMap((n, i) => [`${n} (${tbl.keys[i]})`, '', '', '', '', ''])];
  const head2 = ['', ...tbl.rooms.flatMap(() => RECAP_SUB)];
  const ev = [[], ['RIWAYAT KEJADIAN (waktu sama dengan halaman Riwayat & notifikasi Anomali)'],
    ['Waktu', 'Ruangan', 'Key', 'Kejadian', 'Status', 'Kegiatan', 'Lampu', 'AC', 'Sensor', 'Anomali'],
    ...tbl.events.map((e) => [e.iso, e.room, e.key, e.msg, e.st, e.keg, e.lamp, e.ac, e.sensor, e.anom])];
  return '\uFEFF' + [head1, head2, ...tbl.rows.map(rowValues), ...ev].map((r) => r.map(q).join(',')).join('\r\n');
}

/* ---------------------------- XLSX ---------------------------- */
const xmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colName = (i) => { let n = i + 1, s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };

const CRC_TABLE = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (bytes) => { let c = 0xFFFFFFFF; for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };

/** Kompres data dengan deflate (bawaan browser) bila tersedia; jika tidak, disimpan apa adanya */
async function deflateRaw(bytes) {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch (e) { return null; }
}

/** Susun berkas ZIP (paket .xlsx) */
async function zipFiles(files) {
  const enc = new TextEncoder(), parts = [], central = [];
  let offset = 0;
  const u16 = (v) => [v & 255, (v >> 8) & 255], u32 = (v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
  for (const [name, text] of files) {
    const nameB = enc.encode(name), raw = enc.encode(text), crc = crc32(raw);
    const packed = await deflateRaw(raw), data = packed || raw, method = packed ? 8 : 0;
    const common = [...u16(20), ...u16(0x0800), ...u16(method), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(data.length), ...u32(raw.length), ...u16(nameB.length), ...u16(0)];
    parts.push(new Uint8Array([0x50, 0x4B, 3, 4, ...common]), nameB, data);
    central.push(new Uint8Array([0x50, 0x4B, 1, 2, ...u16(20), ...common, ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset)]), nameB);
    offset += 30 + nameB.length + data.length;
  }
  const cdSize = central.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array([0x50, 0x4B, 5, 6, 0, 0, 0, 0, ...u16(files.length), ...u16(files.length), ...u32(cdSize), ...u32(offset), 0, 0]);
  return new Blob([...parts, ...central, eocd], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

async function toXlsx(tbl) {
  const W = [11, 52, 7, 6, 15, 16];                                  // lebar sub kolom: Status, Kegiatan, Lampu, AC, Sensor, Anomali
  const nRooms = tbl.rooms.length, nCols = 1 + nRooms * 6, ROOMS_PER_PAGE = 2;
  const pad = (n) => String(n).padStart(2, '0');
  const serial = (d) => (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()) - Date.UTC(1899, 11, 30)) / 86400000;

  /* Registri gaya: setiap kombinasi font/isian/garis/format jadi satu xf (tanpa duplikat) */
  const fonts = [], fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'], borders = [], xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  const reg = (list, x) => { let i = list.indexOf(x); if (i < 0) { list.push(x); i = list.length - 1; } return i; };
  const FONT = (o = {}) => reg(fonts, `<font>${o.b ? '<b/>' : ''}<sz val="${o.sz || 9}"/><color rgb="FF${o.c || '262626'}"/><name val="Calibri"/></font>`);
  const FILL = (rgb) => (rgb ? reg(fills, `<fill><patternFill patternType="solid"><fgColor rgb="FF${rgb}"/><bgColor indexed="64"/></patternFill></fill>`) : 0);
  const BORDER = (left) => reg(borders, `<border><left style="${left ? 'medium' : 'thin'}"><color rgb="FF${left ? '5B6B7F' : 'D0D7E1'}"/></left><right style="thin"><color rgb="FFD0D7E1"/></right><top style="thin"><color rgb="FFD0D7E1"/></top><bottom style="thin"><color rgb="FFD0D7E1"/></bottom><diagonal/></border>`);
  FONT();                                                                  // font 0 = bawaan
  const xfCache = new Map();
  const XF = (o) => {
    const key = JSON.stringify(o);
    if (!xfCache.has(key)) {
      xfs.push(`<xf numFmtId="${o.num || 0}" fontId="${FONT(o.font)}" fillId="${FILL(o.fill)}" borderId="${BORDER(o.left)}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="${o.h || 'center'}" vertical="center"${o.wrap ? ' wrapText="1"' : ''}${o.indent ? ` indent="${o.indent}"` : ''}/></xf>`);
      xfCache.set(key, xfs.length - 1);
    }
    return xfCache.get(key);
  };
  const NAVY = '33475B', SUB = 'DCE6F2', ZEBRA = 'F4F7FB';
  const ANOM_FILL = { waste: 'FBE0DA', offschedule: 'FFF2C2', disruption: 'FFE3C8' };
  const ANOM_FONT = { waste: 'A1260D', offschedule: '7A5A00', disruption: '9A4A00' };

  const str = (r, c, v, s) => `<c r="${colName(c)}${r}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`;
  const blank = (r, c, s) => `<c r="${colName(c)}${r}" s="${s}"/>`;

  let rowsXml = '';
  const hTop = XF({ font: { b: 1, sz: 10, c: 'FFFFFF' }, fill: NAVY }), hTopL = XF({ font: { b: 1, sz: 10, c: 'FFFFFF' }, fill: NAVY, left: 1 });
  rowsXml += `<row r="1" ht="22" customHeight="1">${str(1, 0, 'Waktu', hTop)}${tbl.rooms.map((n, i) =>
    str(1, 1 + i * 6, `${n}  ·  ${tbl.keys[i]}`, hTopL) + [1, 2, 3, 4, 5].map((k) => blank(1, 1 + i * 6 + k, hTop)).join('')).join('')}</row>`;
  const hSub = XF({ font: { b: 1 }, fill: SUB }), hSubL = XF({ font: { b: 1 }, fill: SUB, left: 1 });
  rowsXml += `<row r="2" ht="18" customHeight="1">${blank(2, 0, hTop)}${tbl.rooms.map((_, i) => RECAP_SUB.map((h, k) => str(2, 1 + i * 6 + k, h, k ? hSub : hSubL)).join('')).join('')}</row>`;

  let dayIdx = -1, lastDay = '';
  tbl.rows.forEach((row, ri) => {
    const r = ri + 3;
    if (row.day !== lastDay) { dayIdx++; lastDay = row.day; }
    const z = dayIdx % 2 ? ZEBRA : null;                                   // selang-seling warna per hari
    let x = `<c r="A${r}" s="${XF({ num: 164, font: { b: 1 }, fill: z })}"><v>${serial(row.t)}</v></c>`;
    row.cells.forEach((c, i) => {
      const b = 1 + i * 6;
      const st = c.raw === 'occupied' ? { font: { b: 1, c: '1E7B34' } } : c.raw === 'lost' ? { font: { c: '7F7F7F' }, fill: 'EDEDED' } : { font: { c: '595959' } };
      const onoff = (v) => (v === 'ON' ? { font: { b: 1, c: '1E7B34' } } : { font: { c: '8C8C8C' } });
      const cellsDef = [
        [c.st, { fill: z, ...st, left: 1 }],
        [c.keg, { fill: z, h: 'left', indent: 1, font: c.keg === R_DASH ? { c: 'A6A6A6' } : {} }],
        [c.lamp, { fill: z, ...onoff(c.lamp) }],
        [c.ac, { fill: z, ...onoff(c.ac) }],
        [c.sensor, { fill: z, font: { c: c.sensor === 'Terhubung' ? '595959' : 'A1260D' } }],
        [c.anom, c.kind ? { fill: ANOM_FILL[c.kind], font: { b: 1, c: ANOM_FONT[c.kind] } } : { fill: z, font: { c: 'A6A6A6' } }],
      ];
      cellsDef.forEach(([v, o], k) => { x += v === '' ? blank(r, b + k, XF({ fill: z, left: k === 0 ? 1 : 0 })) : str(r, b + k, v, XF(o)); });
    });
    rowsXml += `<row r="${r}" ht="16" customHeight="1">${x}</row>`;
  });

  const merges = ['A1:A2', ...tbl.rooms.map((_, i) => `${colName(1 + i * 6)}1:${colName(6 + i * 6)}1`)];
  const cols = `<col min="1" max="1" width="22" customWidth="1"/>` +
    tbl.rooms.map((_, i) => W.map((w, k) => `<col min="${2 + i * 6 + k}" max="${2 + i * 6 + k}" width="${w}" customWidth="1"/>`).join('')).join('');
  const breaks = []; for (let n = ROOMS_PER_PAGE; n < nRooms; n += ROOMS_PER_PAGE) breaks.push(1 + n * 6);
  const lastRow = tbl.rows.length + 2;
  const hdr = xmlEsc('&L&"-,Bold"Rekapitulasi Monitoring · Smart Energy Regulation && Automation&RGedung C (Dewi Sartika)');
  const ftr = xmlEsc(`&LPeriode: ${tbl.label} (${tbl.start} s.d. ${tbl.end}) · data ${tbl.interval}&CHalaman &P dari &N&RData simulasi prototipe`);

  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="0"/></sheetPr>
<dimension ref="A1:${colName(nCols - 1)}${lastRow}"/>
<sheetViews><sheetView workbookViewId="0" showGridLines="0" zoomScale="110"><pane xSplit="1" ySplit="2" topLeftCell="B3" activePane="bottomRight" state="frozen"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="16"/><cols>${cols}</cols><sheetData>${rowsXml}</sheetData>
<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>
<printOptions horizontalCentered="1"/><pageMargins left="0.35" right="0.35" top="0.6" bottom="0.6" header="0.25" footer="0.25"/>
<pageSetup paperSize="9" scale="61" orientation="landscape"/>
<headerFooter><oddHeader>${hdr}</oddHeader><oddFooter>${ftr}</oddFooter></headerFooter>
${breaks.length ? `<colBreaks count="${breaks.length}" manualBreakCount="${breaks.length}">${breaks.map((b) => `<brk id="${b}" max="1048575" man="1"/>`).join('')}</colBreaks>` : ''}
</worksheet>`;

  /* ---- Sheet 2: Riwayat Kejadian (timestamp sama dengan halaman Riwayat & notifikasi Anomali) ---- */
  const EV_HEAD = ['Waktu', 'Ruangan', 'Key', 'Kejadian', 'Status', 'Kegiatan', 'Lampu', 'AC', 'Sensor', 'Anomali'];
  const EV_W = [22, 22, 13, 78, 11, 40, 7, 6, 15, 16];
  const tone = (msg) => (/^(Gangguan|Kesalahan teknis|Anomali terdeteksi)|ditolak/.test(msg) ? { b: 1, c: 'A1260D' }
    : /^Anomali berakhir|kembali|pulih/.test(msg) ? { b: 1, c: '1E7B34' } : /admin|staf|Admin/.test(msg) ? { b: 1, c: '1F4E79' } : {});
  let ev = `<row r="1" ht="20" customHeight="1">${EV_HEAD.map((h, k) => str(1, k, h, XF({ font: { b: 1, sz: 10, c: 'FFFFFF' }, fill: NAVY, h: k === 3 || k === 1 || k === 5 ? 'left' : 'center', indent: k === 3 || k === 1 || k === 5 ? 1 : 0 }))).join('')}</row>`;
  let eDay = -1, eLast = '';
  tbl.events.forEach((e, i) => {
    const r = i + 2;
    if (e.time.slice(0, 10) !== eLast) { eDay++; eLast = e.time.slice(0, 10); }
    const z = eDay % 2 ? ZEBRA : null;
    const st = e.raw === 'occupied' ? { b: 1, c: '1E7B34' } : { c: '595959' };
    const onoff = (v) => (v === 'ON' ? { b: 1, c: '1E7B34' } : { c: '8C8C8C' });
    const cellsDef = [
      [e.room, { fill: z, h: 'left', indent: 1, font: { b: 1 } }], [e.key, { fill: z, font: { c: '595959' } }],
      [e.msg, { fill: z, h: 'left', indent: 1, font: tone(e.msg) }], [e.st, { fill: z, font: st }],
      [e.keg, { fill: z, h: 'left', indent: 1, font: e.keg === R_DASH ? { c: 'A6A6A6' } : {} }],
      [e.lamp, { fill: z, font: onoff(e.lamp) }], [e.ac, { fill: z, font: onoff(e.ac) }],
      [e.sensor, { fill: z, font: { c: e.sensor === 'Terputus' || e.sensor === 'Tidak terhubung' ? 'A1260D' : '595959' } }],
      [e.anom, e.kind ? { fill: ANOM_FILL[e.kind], font: { b: 1, c: ANOM_FONT[e.kind] } } : { fill: z, font: { c: 'A6A6A6' } }],
    ];
    ev += `<row r="${r}" ht="16" customHeight="1"><c r="A${r}" s="${XF({ num: 164, font: { b: 1 }, fill: z })}"><v>${serial(e.t)}</v></c>${cellsDef.map(([v, o], k) => str(r, k + 1, v, XF(o))).join('')}</row>`;
  });
  if (!tbl.events.length) ev += `<row r="2">${str(2, 0, 'Belum ada kejadian pada rentang ini.', XF({ h: 'left', font: { c: '7F7F7F' } }))}</row>`;
  const evLast = Math.max(2, tbl.events.length + 1);
  const evFtr = xmlEsc(`&LRiwayat kejadian · periode: ${tbl.label} (${tbl.start} s.d. ${tbl.end})&CHalaman &P dari &N&RData simulasi prototipe`);
  const sheetEv = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
<dimension ref="A1:J${evLast}"/>
<sheetViews><sheetView workbookViewId="0" showGridLines="0" zoomScale="110"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="16"/><cols>${EV_W.map((w, k) => `<col min="${k + 1}" max="${k + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${ev}</sheetData>
${tbl.events.length ? `<autoFilter ref="A1:J${evLast}"/>` : ''}
<printOptions horizontalCentered="1"/><pageMargins left="0.35" right="0.35" top="0.6" bottom="0.6" header="0.25" footer="0.25"/>
<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>
<headerFooter><oddHeader>${hdr}</oddHeader><oddFooter>${evFtr}</oddFooter></headerFooter>
</worksheet>`;

  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="[$-421]ddd, dd/mm/yyyy  hh.mm"/></numFmts>
<fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="${fills.length}">${fills.join('')}</fills><borders count="${borders.length}">${borders.join('')}</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

  const last = `$A$1:$${colName(nCols - 1)}$${lastRow}`;
  return zipFiles([
    ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
    ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Rekapitulasi Monitoring" sheetId="1" r:id="rId1"/><sheet name="Riwayat Kejadian" sheetId="2" r:id="rId3"/></sheets><definedNames>${tbl.events.length ? `<definedName name="_xlnm._FilterDatabase" localSheetId="1" hidden="1">'Riwayat Kejadian'!$A$1:$J$${evLast}</definedName>` : ''}<definedName name="_xlnm.Print_Area" localSheetId="0">'Rekapitulasi Monitoring'!${last}</definedName><definedName name="_xlnm.Print_Titles" localSheetId="0">'Rekapitulasi Monitoring'!$A:$A,'Rekapitulasi Monitoring'!$1:$2</definedName><definedName name="_xlnm.Print_Titles" localSheetId="1">'Riwayat Kejadian'!$1:$1</definedName></definedNames></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/></Relationships>`],
    ['xl/styles.xml', styles],
    ['xl/worksheets/sheet1.xml', sheet],
    ['xl/worksheets/sheet2.xml', sheetEv],
  ]);
}

/* ---------------------------- PDF ---------------------------- */
// Lebar karakter Helvetica / Helvetica-Bold (per 1000 satuan) untuk ASCII 32–126
const PDF_W = [
  [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584],
  [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584],
];
const pdfClean = (s) => String(s).replace(/[–—·•]/g, '-').replace(/[^\x20-\x7E]/g, '?');
const pdfWidth = (s, size, bold) => [...pdfClean(s)].reduce((w, ch) => w + PDF_W[bold ? 1 : 0][ch.charCodeAt(0) - 32], 0) * size / 1000;
const pdfEsc = (s) => pdfClean(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

/** Pecah teks menjadi baris-baris yang muat dalam lebar `w` (maks `maxLines`, sisanya dipotong dengan ..) */
function pdfWrap(text, w, size, maxLines = 3) {
  const words = pdfClean(text).split(/\s+/).filter(Boolean), lines = [];
  let cur = '';
  const fits = (t) => pdfWidth(t, size, false) <= w;
  words.forEach((word) => {
    let piece = word;
    while (!fits(piece) && piece.length > 1) {                          // kata lebih panjang dari sel: potong per karakter
      let n = piece.length - 1; while (n > 1 && !fits(piece.slice(0, n))) n--;
      if (cur) { lines.push(cur); cur = ''; }
      lines.push(piece.slice(0, n)); piece = piece.slice(n);
    }
    if (!cur) cur = piece; else if (fits(`${cur} ${piece}`)) cur += ` ${piece}`; else { lines.push(cur); cur = piece; }
  });
  if (cur) lines.push(cur);
  if (lines.length > maxLines) { lines.length = maxLines; lines[maxLines - 1] = lines[maxLines - 1].replace(/.{0,2}$/, '..'); }
  return lines.length ? lines : [''];
}

function toPdf(tbl) {
  const PW = 842, PH = 595, MX = 26, TOP = 30, BOT = 30;                 // A4 landscape (pt)
  const FS = 6.8, LH = 8.2, PADY = 2.4, ROW_MIN = 12.5, BAND = 13;
  const ROOMS_PER_BLOCK = 2, BASE = [36, 112, 22, 20, 44, 52];             // lebar dasar sub kolom per ruangan
  const TIME_W = 34;
  const C = {                                                              // warna (RGB 0–1)
    navy: '0.20 0.28 0.36', sub: '0.86 0.90 0.95', band: '0.91 0.94 0.97', zebra: '0.975 0.98 0.99', grid: '0.80 0.83 0.87', sep: '0.36 0.42 0.50',
    text: '0.15 0.15 0.15', muted: '0.55 0.55 0.55', green: '0.12 0.48 0.20', red: '0.63 0.15 0.05', white: '1 1 1', na: '0.93 0.93 0.93',
  };
  const ANOM = { waste: ['0.98 0.88 0.85', '0.63 0.15 0.05'], offschedule: ['1 0.95 0.76', '0.48 0.35 0'], disruption: ['1 0.89 0.78', '0.60 0.29 0'] };
  const pages = [];
  const nBlocks = Math.ceil(tbl.rooms.length / ROOMS_PER_BLOCK);
  let ops, y;

  const num = (n) => (+n.toFixed(2)).toString();
  const box = (x, yTop, w, h, fill) => ops.push(`${fill} rg ${num(x)} ${num(PH - yTop - h)} ${num(w)} ${num(h)} re f`);
  const hline = (x1, x2, yy, col = C.grid, w = 0.4) => ops.push(`${col} RG ${w} w ${num(x1)} ${num(PH - yy)} m ${num(x2)} ${num(PH - yy)} l S`);
  const vline = (x, y1, y2, col = C.grid, w = 0.4) => ops.push(`${col} RG ${w} w ${num(x)} ${num(PH - y1)} m ${num(x)} ${num(PH - y2)} l S`);
  const text = (s, x, yBase, size, bold, col = C.text) => ops.push(`BT ${col} rg /${bold ? 'F2' : 'F1'} ${size} Tf ${num(x)} ${num(PH - yBase)} Td (${pdfEsc(s)}) Tj ET`);
  const centered = (s, x, w, yBase, size, bold, col) => text(s, x + (w - pdfWidth(s, size, bold)) / 2, yBase, size, bold, col);
  const right = (s, xr, yBase, size, bold, col) => text(s, xr - pdfWidth(s, size, bold), yBase, size, bold, col);

  function newPage(block) {
    ops = []; pages.push(ops);
    const idx = [block * ROOMS_PER_BLOCK, block * ROOMS_PER_BLOCK + 1].filter((i) => i < tbl.rooms.length);
    text('Rekapitulasi Monitoring - Smart Energy Regulation & Automation', MX, TOP, 12, true);
    right('Gedung C (Dewi Sartika)', PW - MX, TOP, 8.5, false, C.muted);
    text(`Periode: ${tbl.label} (${tbl.start} s.d. ${tbl.end}) - data ${tbl.interval}`, MX, TOP + 12, 7.8, false, C.muted);
    right(`Blok ${block + 1} dari ${nBlocks}:  ${idx.map((i) => tbl.rooms[i]).join(' & ')}`, PW - MX, TOP + 12, 7.8, true);
    y = TOP + 22;
  }

  function header(block, widths) {
    const n = widths.length / 6, h1 = 15, h2 = 13, total = TIME_W + widths.reduce((a, b) => a + b, 0);
    box(MX, y, total, h1, C.navy); box(MX, y + h1, total, h2, C.sub); box(MX, y, TIME_W, h1 + h2, C.navy);
    centered('Jam', MX, TIME_W, y + (h1 + h2) / 2 + 2.6, 7.4, true, C.white);
    let x = MX + TIME_W;
    for (let i = 0; i < n; i++) {
      const gi = block * ROOMS_PER_BLOCK + i, gw = widths.slice(i * 6, i * 6 + 6).reduce((a, b) => a + b, 0);
      centered(`${tbl.rooms[gi]}  -  ${tbl.keys[gi]}`, x, gw, y + 10.4, 7.6, true, C.white);
      let cx = x;
      RECAP_SUB.forEach((sub, k) => { const w = widths[i * 6 + k]; centered(sub, cx, w, y + h1 + 9, FS, true); if (k) vline(cx, y + h1, y + h1 + h2); cx += w; });
      vline(x, y, y + h1 + h2, C.white, 1.2);
      x += gw;
    }
    y += h1 + h2;
    return total;
  }

  function band(label, total) {
    box(MX, y, total, BAND, C.band);
    text(label, MX + 5, y + 9.2, 7.4, true, C.navy);
    hline(MX, MX + total, y + BAND, C.sep, 0.6);
    y += BAND;
  }

  if (!tbl.rows.length) { newPage(0); text('Tidak ada data pada rentang waktu ini.', MX, y + 20, 10, false); }
  for (let block = 0; block < nBlocks && tbl.rows.length; block++) {
    const nIn = Math.min(ROOMS_PER_BLOCK, tbl.rooms.length - block * ROOMS_PER_BLOCK);
    const scale = (PW - 2 * MX - TIME_W) / (BASE.reduce((a, b) => a + b, 0) * ROOMS_PER_BLOCK);   // lebar kolom sama di semua blok
    const widths = Array.from({ length: nIn }, () => BASE.map((w) => w * scale)).flat();
    newPage(block);
    let total = header(block, widths), lastDay = '', zebra = false;

    tbl.rows.forEach((row) => {
      const vals = row.cells.slice(block * ROOMS_PER_BLOCK, block * ROOMS_PER_BLOCK + nIn);
      const wrapped = vals.map((c, i) => [c.st, c.keg, c.lamp, c.ac, c.sensor, c.anom].map((v, k) => pdfWrap(v, widths[i * 6 + k] - 5, FS, k === 1 ? 2 : 1)));
      const lines = Math.max(1, ...wrapped.flat().map((l) => l.length));
      const rh = Math.max(ROW_MIN, lines * LH + PADY * 2);
      const newDay = row.day !== lastDay;
      if (y + rh + (newDay ? BAND : 0) > PH - BOT) {                       // halaman penuh → halaman baru, judul kolom & tanggal diulang
        newPage(block); total = header(block, widths);
        band(newDay ? row.day : `${row.day} (lanjutan)`, total); lastDay = row.day; zebra = false;
      } else if (newDay) { band(row.day, total); lastDay = row.day; zebra = false; }

      if (zebra) box(MX, y, total, rh, C.zebra);
      zebra = !zebra;
      const mid = y + rh / 2 + 2.4;
      text(row.hm, MX + 6, mid, FS, true);
      let x = MX + TIME_W;
      vals.forEach((c, i) => {
        vline(x, y, y + rh, C.sep, 1);
        [c.st, c.keg, c.lamp, c.ac, c.sensor, c.anom].forEach((v, k) => {
          const w = widths[i * 6 + k];
          let col = C.text, bold = false;
          if (k === 0) { if (c.raw === 'occupied') { col = C.green; bold = true; } else if (c.raw === 'lost') { box(x, y, w, rh, C.na); col = C.muted; } else col = C.muted; }
          if (k === 1 && v === R_DASH) col = C.muted;
          if (k === 2 || k === 3) { if (v === 'ON') { col = C.green; bold = true; } else col = C.muted; }
          if (k === 4) col = v === 'Terhubung' ? C.muted : C.red;
          if (k === 5) { if (c.kind) { box(x, y, w, rh, ANOM[c.kind][0]); col = ANOM[c.kind][1]; bold = true; } else col = C.muted; }
          if (k) vline(x, y, y + rh);
          const ls = wrapped[i][k], top = y + (rh - ls.length * LH) / 2 + LH - 2;
          ls.forEach((l, li) => (k === 1 ? text(l, x + 4, top + li * LH, FS, bold, col) : centered(l, x, w, top + li * LH, FS, bold, col)));
          x += w;
        });
      });
      vline(MX, y, y + rh); vline(MX + total, y, y + rh);
      hline(MX, MX + total, y + rh);
      y += rh;
    });
  }

  /* ---- Riwayat kejadian: waktu sama dengan halaman Riwayat & notifikasi Anomali ---- */
  {
    const HEAD = ['Jam', 'Ruangan', 'Key', 'Kejadian', 'Status', 'Kegiatan', 'Lampu', 'AC', 'Sensor', 'Anomali'];
    const BW = [30, 74, 52, 236, 40, 118, 26, 22, 52, 62], k = (PW - 2 * MX) / BW.reduce((a, b) => a + b, 0), EW = BW.map((w) => w * k);
    const total = PW - 2 * MX;
    const evPage = () => {
      ops = []; pages.push(ops);
      text('Rekapitulasi Monitoring - Riwayat Kejadian', MX, TOP, 12, true);
      right('Gedung C (Dewi Sartika)', PW - MX, TOP, 8.5, false, C.muted);
      text(`Periode: ${tbl.label} (${tbl.start} s.d. ${tbl.end}) - waktu sama dengan halaman Riwayat & notifikasi Anomali`, MX, TOP + 12, 7.8, false, C.muted);
      right(`${tbl.events.length} kejadian`, PW - MX, TOP + 12, 7.8, true);
      y = TOP + 22;
      box(MX, y, total, 16, C.navy);
      let x = MX; HEAD.forEach((h, i) => { (i === 1 || i === 3 || i === 5 ? text(h, x + 4, y + 11, 7.2, true, C.white) : centered(h, x, EW[i], y + 11, 7.2, true, C.white)); x += EW[i]; });
      y += 16;
    };
    const tone = (m) => (/^(Gangguan|Kesalahan teknis|Anomali terdeteksi)|ditolak/.test(m) ? [C.red, true] : /^Anomali berakhir|kembali|pulih/.test(m) ? [C.green, true] : /admin|staf/i.test(m) ? [C.navy, true] : [C.text, false]);
    evPage();
    if (!tbl.events.length) text('Belum ada kejadian pada rentang ini.', MX, y + 16, 9, false, C.muted);
    let lastDay = '', zebra = false;
    tbl.events.forEach((e) => {
      const day = `${R_DAY[e.t.getDay()]}, ${e.t.getDate()} ${R_MON[e.t.getMonth()]} ${e.t.getFullYear()}`;
      const vals = [`${String(e.t.getHours()).padStart(2, '0')}.${String(e.t.getMinutes()).padStart(2, '0')}`, e.room, e.key, e.msg, e.st, e.keg, e.lamp, e.ac, e.sensor, e.anom];
      const wr = vals.map((v, i) => pdfWrap(v, (EW[i] - 6) * (i === 3 && tone(v)[1] ? 0.9 : 1), FS, i === 3 ? 3 : i === 5 || i === 1 ? 2 : 1));   // teks tebal lebih lebar → ruang dikurangi
      const rh = Math.max(ROW_MIN, Math.max(...wr.map((l) => l.length)) * LH + PADY * 2), newDay = day !== lastDay;
      if (y + rh + (newDay ? BAND : 0) > PH - BOT) { evPage(); band(newDay ? day : `${day} (lanjutan)`, total); lastDay = day; zebra = false; }
      else if (newDay) { band(day, total); lastDay = day; zebra = false; }
      if (zebra) box(MX, y, total, rh, C.zebra);
      zebra = !zebra;
      let x = MX;
      vals.forEach((v, i) => {
        let col = C.text, bold = false;
        if (i === 0) bold = true;
        if (i === 2 || i === 4 || i === 6 || i === 7) col = C.muted;
        if (i === 4 && e.raw === 'occupied') { col = C.green; bold = true; }
        if ((i === 6 || i === 7) && v === 'ON') { col = C.green; bold = true; }
        if (i === 8 && (v === 'Terputus' || v === 'Tidak terhubung')) col = C.red;
        if (i === 3) [col, bold] = tone(v);
        if (i === 9) { if (e.kind) { box(x, y, EW[i], rh, ANOM[e.kind][0]); col = ANOM[e.kind][1]; bold = true; } else col = C.muted; }
        if (v === R_DASH) col = C.muted;
        if (i) vline(x, y, y + rh);
        const ls = wr[i], top = y + (rh - ls.length * LH) / 2 + LH - 2;
        ls.forEach((l, li) => (i === 1 || i === 3 || i === 5 ? text(l, x + 4, top + li * LH, FS, bold, col) : centered(l, x, EW[i], top + li * LH, FS, bold, col)));
        x += EW[i];
      });
      vline(MX, y, y + rh); vline(MX + total, y, y + rh); hline(MX, MX + total, y + rh);
      y += rh;
    });
  }

  // Footer + nomor halaman
  pages.forEach((p, i) => {
    ops = p;
    text('Smart Energy Regulation & Automation - data simulasi prototipe', MX, PH - 14, 7, false, C.muted);
    right(`Halaman ${i + 1} dari ${pages.length}`, PW - MX, PH - 14, 7, false, C.muted);
  });

  // Susun berkas PDF
  const objs = [];
  const add = (body) => { objs.push(body); return objs.length; };
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add(`<< /Type /Pages /Kids [${pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  pages.forEach((p, i) => {
    const stream = p.join('\n');
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`);
    add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });
  const info = add('<< /Title (Rekapitulasi Monitoring Smart Energy) /Producer (Smart Energy Regulation & Automation) >>');
  let out = '%PDF-1.4\n'; const offsets = [];
  objs.forEach((b, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${b}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new Blob([out], { type: 'application/pdf' });
}

/* ---------------------------- Unduh ---------------------------- */
async function downloadRecap(period, format) {
  if (!ROLES[state.role].canDownload) { showToast('Ditolak: peran tidak berwenang'); return; }
  if (!['csv', 'xlsx', 'pdf'].includes(format)) { showToast('Pilih format file terlebih dahulu'); return; }
  const tbl = buildRecapTable(period, format);
  if (!tbl.rows.length) {                                        // pesan sesuai penyebab sebenarnya
    const rg = recapRange(period), cut = Monitoring.cutoff ? new Date(Monitoring.cutoff) : null;
    showToast(cut && cut >= rg.start ? 'Data tidak tersedia karena dihapus oleh admin' : 'Data belum tersedia');
    return;
  }
  const blob = format === 'csv' ? new Blob([toCsv(tbl)], { type: 'text/csv;charset=utf-8' }) : format === 'xlsx' ? await toXlsx(tbl) : toPdf(tbl);
  const d = Clock.now, p2 = (n) => String(n).padStart(2, '0');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `rekap-monitoring-smart-energy-${tbl.label.replace(/[()]/g, '').replace(/\s+/g, '-').toLowerCase()}-${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}.${format}`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  showToast(`Rekapitulasi monitoring ${tbl.label} (.${format}) diunduh · ${tbl.rows.length} baris waktu`);
}
