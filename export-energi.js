'use strict';

/* =============================================================
   export-energi.js — UNDUH REKAPITULASI ENERGI (.csv · .xlsx · .pdf), kertas A4
   Menu unduh: 1) pilih format → 2) pilih data TAHUN INI atau TAHUN LALU.
   TAHUN INI (dipotong pada saat diunduh):
     Sheet "Grafik"      : 7 hari · 1 bulan (kalender, per hari) · 3 bulan (jangkar hari ini, per minggu)
                           · 6 bulan (jangkar hari ini, per bulan) · 1 tahun (Januari–Desember, per bulan)
                           — logika sama persis dengan grafik di dashboard Energi Pimpinan (energySeries)
     Sheet "Data Harian" : baris = key setiap ruangan, kolom = 1 Januari s.d. 31 Desember, sel = kWh ruangan pada hari itu
   TAHUN LALU:
     Sheet "Grafik"         : 1 tahun (Januari–Desember, per bulan)
     Sheet "Grafik Bulanan" : 12 grafik harian, Januari s.d. Desember
     Sheet "Data Harian"    : 1 Januari s.d. 31 Desember tahun lalu
   Data tampilan dimulai ulang tiap 1 Januari 00.00 WIB; catatan sistem disimpan sampai 1 Januari dua tahun berikutnya,
   jadi yang bisa diunduh hanya tahun ini dan tahun lalu.
   Memakai pembuat ZIP/XML/PDF yang sama dengan export.js (tanpa library luar).
   ============================================================= */

const E_DAY = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const E_MON = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const ePad = (n) => String(n).padStart(2, '0');
const eKey = (d) => `${d.getFullYear()}-${ePad(d.getMonth() + 1)}-${ePad(d.getDate())}`;
const eDMY = (d) => `${ePad(d.getDate())}-${ePad(d.getMonth() + 1)}-${d.getFullYear()}`;
const eDM = (d) => `${ePad(d.getDate())}/${ePad(d.getMonth() + 1)}`;
const eDate = (y, m, d) => new Date(y, m, d);
const eDayDiff = (a, b) => Math.round((a - b) / 86400000);        // selisih hari kalender (aman terhadap DST perangkat)
const eR2 = (v) => Math.round(v * 100) / 100;

/** Ruangan yang ikut dihitung: ruangan bawaan sistem, dan ruangan baru (input manual) yang sudah bisa mengukur
 *  konsumsi energi, yaitu sudah tersambung ke perangkat (sensor IoT / kontrol lampu / kontrol AC). */
const energyMeasurable = (r) => !r.since || !!(r.iot || r.lampCtl || r.acCtl);

/** kWh satu ruangan pada tanggal t (lampu + AC), dibulatkan 2 desimal — angka yang sama dipakai di file rekap (.csv/.xlsx/.pdf)
 *  dan grafik tren di halaman Pimpinan. null = hari belum terjadi / ruangan belum terdaftar. */
function energyRoomDayKwh(r, t, today, base) {
  const ago = eDayDiff(today, t), dk = eKey(t);
  if (ago < 0) return null;                                            // belum terjadi
  if (r.since && dk < r.since) return null;                            // ruangan belum terdaftar pada hari itu
  const x = Energy.roomDay(r, ago);
  let v = (x.lamp || 0) + (x.ac || 0);
  if (base && base.date === dk) v -= base.kwh[r.id] || 0;             // hari rekap dihapus: hanya pemakaian setelah penghapusan
  return eR2(Math.max(0, v));
}

/** Total gedung pada tanggal t = jumlah nilai semua ruangan terukur (sama dengan baris "Total gedung" di file rekap).
 *  null = belum terjadi, atau sebelum rekap energi terakhir kali dihapus (data itu tidak dimuat lagi). */
function energyBuildingDayKwh(list, t, today, base) {
  if (base && eKey(t) < base.date) return null;
  return list.reduce((s, r) => { const v = energyRoomDayKwh(r, t, today, base); return v == null ? s : (s || 0) + v; }, null);
}

/* ---------- Periode grafik energi (dipakai dashboard Pimpinan DAN file rekap, logika sama persis) ----------
   7 hari  : 7 hari terakhir, per hari (hari ini = titik terakhir)
   1 bulan : KALENDER — bulan berjalan, tanggal 1 s.d. tanggal terakhir bulan itu, per hari (hari yang belum terjadi = kosong)
   3 bulan : 3 bulan ke belakang dengan HARI INI sebagai jangkar, per minggu (minggu terakhir berakhir hari ini)
   6 bulan : 6 bulan ke belakang dengan HARI INI sebagai jangkar, per bulan (periode bulanan berakhir pada tanggal hari ini)
   1 tahun : KALENDER — Januari s.d. Desember tahun berjalan, per bulan (bulan yang belum terjadi = kosong)
   Data tampilan dimulai ulang tiap 1 Januari 00.00 WIB: hari sebelum 1 Januari tahun berjalan tidak dihitung (kosong).
   Data sebelum rekap energi terakhir dihapus (Energy.recapBase) juga kosong. Semua tanggal memakai jam WIB (Clock). */
const E_DAY_L = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const E_MON_L = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const eLong = (t) => `${E_DAY_L[t.getDay()]}, ${t.getDate()} ${E_MON_L[t.getMonth()]} ${t.getFullYear()}`;
const eAdd = (t, m, d) => eDate(t.getFullYear(), t.getMonth() + m, t.getDate() + d);
const eToday = () => { const n = Clock.now; return eDate(n.getFullYear(), n.getMonth(), n.getDate()); };
const ENERGY_PERIODS = {
  d7: { title: '7 hari terakhir', unit: 'hari', axis: 'Hari' },
  m1: { title: '1 bulan', unit: 'hari', axis: 'Tanggal' },
  month: { title: '1 bulan', unit: 'hari', axis: 'Tanggal' },
  m3: { title: '3 bulan', unit: 'minggu', axis: 'Minggu' },
  m6: { title: '6 bulan', unit: 'bulan', axis: 'Bulan' },
  y1: { title: '1 tahun', unit: 'bulan', axis: 'Bulan' },
};

/** Sumber angka harian gedung untuk satu "tahun data" (yr). Hari di luar tahun itu, sebelum rekap dihapus,
 *  atau yang belum terjadi = null. */
function energyDaySource(yr) {
  const today = eToday(), base = Energy.recapBase(), list = rooms.filter(energyMeasurable), memo = new Map();
  const day = (t) => {
    if (t.getFullYear() !== yr || t > today) return null;               // reset tahunan: hanya tahun data ini
    const k = eKey(t);
    if (!memo.has(k)) memo.set(k, energyBuildingDayKwh(list, t, today, base));
    return memo.get(k);
  };
  const range = (a, b) => {
    let s = null;
    for (let t = new Date(a); t <= b; t = eAdd(t, 0, 1)) { const v = day(t); if (v != null) s = (s || 0) + v; }
    return s == null ? null : eR2(s);
  };
  return { today, list, day, range };
}

/** Titik grafik untuk satu periode. kind: d7 | m1 | m3 | m6 | y1 (tahun berjalan) · 'month' (+opt.month 0–11, opt.year).
 *  Hasil: { kind, title, unit, axis, from, to, points:[{label, tip, value, future}], nRooms } */
function energySeries(kind, opt = {}) {
  const today = eToday(), yr = opt.year != null ? opt.year : today.getFullYear(), src = opt.src || energyDaySource(yr);
  const ty = today.getFullYear(), tm = today.getMonth();
  const P = ENERGY_PERIODS[kind] || ENERGY_PERIODS.m1;
  const dayPt = (t) => { const v = src.day(t); return { label: eDM(t), tip: eLong(t), value: v == null ? null : eR2(v), future: t > today }; };
  let points, from, to;
  if (kind === 'd7') {
    from = eAdd(today, 0, -6); to = today;
    points = Array.from({ length: 7 }, (_, k) => { const t = eAdd(from, 0, k); return { ...dayPt(t), label: `${E_DAY[t.getDay()]} ${eDM(t)}` }; });
  } else if (kind === 'm1' || kind === 'month') {                     // kalender: tgl 1 s.d. tgl terakhir bulan
    const y = kind === 'month' ? yr : ty, m = kind === 'month' ? opt.month : tm;
    from = eDate(y, m, 1); to = eDate(y, m + 1, 0);
    points = Array.from({ length: to.getDate() }, (_, k) => dayPt(eDate(y, m, k + 1)));
  } else if (kind === 'm3') {                                          // 3 bulan ke belakang, jangkar hari ini, per minggu
    // minggu utuh (7 hari) yang muat dalam 3 bulan terakhir; minggu terakhir berakhir hari ini
    const nW = Math.floor((eDayDiff(today, eAdd(today, -3, 1)) + 1) / 7);
    from = eAdd(today, 0, 1 - 7 * nW); to = today;
    points = Array.from({ length: nW }, (_, k) => {
      const w = nW - 1 - k, b = eAdd(today, 0, -7 * w), a = eAdd(b, 0, -6);
      return { label: `${eDM(a)}-${eDM(b)}`, tip: `${eLong(a)} – ${eLong(b)}`, value: src.range(a, b), future: false };
    });
  } else if (kind === 'm6') {                                          // 6 bulan ke belakang, jangkar hari ini, per bulan
    from = eAdd(today, -6, 1); to = today;
    points = Array.from({ length: 6 }, (_, k) => {
      const a = eAdd(today, k - 6, 1), b = eAdd(today, k - 5, 0);
      return { label: `${eDM(a)}-${eDM(b)}`, tip: `${eLong(a)} – ${eLong(b)}`, value: src.range(a, b), future: false };
    });
  } else {                                                             // y1: kalender Januari–Desember tahun data
    from = eDate(yr, 0, 1); to = eDate(yr, 11, 31);
    points = Array.from({ length: 12 }, (_, m) => {
      const a = eDate(yr, m, 1), b = eDate(yr, m + 1, 0);
      // satu titik = satu bulan kalender penuh (tgl 1 s.d. 28/29/30/31); label cukup nama bulan
      return { label: E_MON_L[m], tip: `${E_MON_L[m]} ${yr}${a <= today && b >= today ? ` (s.d. ${eDMY(today)})` : ''}`, value: a > today ? null : src.range(a, b), future: a > today };
    });
  }
  return { kind, title: P.title, unit: P.unit, axis: P.axis, from, to, points, nRooms: src.list.length };
}

/** Grafik tren dashboard Pimpinan: pilihan dropdown 1 / 3 / 6 / 12 bulan → m1 / m3 / m6 / y1 */
function buildEnergyTrend(months) {
  return energySeries({ 1: 'm1', 3: 'm3', 6: 'm6', 12: 'y1' }[months] || 'm1');
}

/** Susun isi rekapitulasi energi untuk 'this' (tahun berjalan, dipotong saat diunduh) atau 'last' (tahun lalu, lengkap).
 *  Data harian: kalender 1 Januari s.d. 31 Desember tahun tersebut (hari yang belum terjadi = kosong).
 *  Tahun ini  : grafik 7 hari, 1 bulan, 3 bulan, 6 bulan, 1 tahun (logika = dashboard Pimpinan).
 *  Tahun lalu : grafik 1 tahun (per bulan) + 12 grafik bulanan Januari–Desember (per hari). */
function buildEnergyRecap(which = 'this') {
  const today = eToday(), yr = which === 'last' ? today.getFullYear() - 1 : today.getFullYear();
  const src = energyDaySource(yr), base = Energy.recapBase(), list = src.list;
  const days = [];
  for (let t = eDate(yr, 0, 1); t.getFullYear() === yr; t = eAdd(t, 0, 1)) days.push(t);
  const value = (r, t) => (t > today || (base && eKey(t) < base.date) ? null : energyRoomDayKwh(r, t, today, base));
  const matrix = list.map((r) => ({ key: r.code, name: r.name, vals: days.map((t) => value(r, t)) }));
  const total = days.map((_, i) => matrix.reduce((s, m) => (m.vals[i] == null ? s : (s || 0) + m.vals[i]), null));
  const asChart = (sr, name) => ({ title: `Penggunaan energi gedung ${name} (kWh per ${sr.unit})`, axis: sr.axis, unit: sr.unit,
    rows: sr.points.map((p) => ({ label: p.label, value: p.value })), period: `${eDMY(sr.from)} s.d. ${eDMY(sr.to)}` });
  let charts, monthCharts = [];
  if (which === 'last') {
    charts = [asChart(energySeries('y1', { year: yr, src }), `tahun ${yr}`)];
    monthCharts = Array.from({ length: 12 }, (_, m) => asChart(energySeries('month', { year: yr, month: m, src }), `${E_MON_L[m]} ${yr}`));
  } else {
    const name = { d7: '7 hari terakhir', m1: `${E_MON_L[today.getMonth()]} ${yr}`, m3: '3 bulan terakhir', m6: '6 bulan terakhir', y1: `tahun ${yr}` };
    charts = ['d7', 'm1', 'm3', 'm6', 'y1'].map((k) => asChart(energySeries(k, { src }), name[k]));
  }
  return {
    which, year: yr, days, matrix, total, charts, monthCharts,
    nRooms: list.length,
    period: `${eDMY(days[0])} s.d. ${eDMY(days[days.length - 1])}`,
    asOf: `${eDMY(today)} ${ePad(Clock.now.getHours())}.${ePad(Clock.now.getMinutes())} WIB`,
    hasData: total.some((v) => v != null),
  };
}

/* ---------------------------- CSV ----------------------------
   Bagian 1: data harian kalender (1 Januari – 31 Desember) per ruangan + total gedung.
   Bagian 2: data setiap grafik (tahun ini: 7 hari, 1 bulan, 3 bulan, 6 bulan, 1 tahun · tahun lalu: 1 tahun + 12 bulan). */
function energyToCsv(rec) {
  const q = (v) => { const t = v == null ? '' : String(v); return /[",\n;]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const n = rec.days.length;
  const rows = [
    ['Ruangan (key)', `Waktu (tanggal) · ${rec.period}`, ...Array(n - 1).fill('')],
    ['', ...rec.days.map(eDMY)],
    ...rec.matrix.map((m) => [m.key, ...m.vals.map((v) => (v == null ? '' : v.toFixed(2)))]),
    ['Total gedung', ...rec.total.map((v) => (v == null ? '' : v.toFixed(2)))],
  ];
  [...rec.charts, ...rec.monthCharts].forEach((g) => {
    rows.push([], [`${g.title} · ${g.period}`], [g.axis, 'kWh'], ...g.rows.map((p) => [p.label, p.value == null ? '' : p.value.toFixed(2)]));
  });
  return '﻿' + rows.map((r) => r.map(q).join(',')).join('\r\n');
}

/* ---------------------------- XLSX ----------------------------
   Tahun ini : Sheet "Grafik" (7 hari, 1 bulan, 3 bulan, 6 bulan, 1 tahun) + "Data Harian" (1 Jan – 31 Des)
   Tahun lalu: Sheet "Grafik" (1 tahun) + "Grafik Bulanan" (12 grafik harian Jan–Des) + "Data Harian" */
async function energyToXlsx(rec) {
  const DATA = 'Data Harian';
  const chartSheets = rec.which === 'last'
    ? [{ name: 'Grafik', charts: rec.charts, head: `Rekapitulasi Energi Tahun ${rec.year} · grafik tahunan` },
      { name: 'Grafik Bulanan', charts: rec.monthCharts, head: `Rekapitulasi Energi Tahun ${rec.year} · grafik harian tiap bulan (Januari–Desember)` }]
    : [{ name: 'Grafik', charts: rec.charts, head: `Rekapitulasi Energi Tahun ${rec.year} · Smart Energy Regulation & Automation` }];
  const str = (r, c, v, s) => `<c r="${colName(c)}${r}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`;
  const numc = (r, c, v, s) => (v == null ? `<c r="${colName(c)}${r}" s="${s}"/>` : `<c r="${colName(c)}${r}" s="${s}"><v>${v}</v></c>`);
  const serial = (d) => Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(1899, 11, 30)) / 86400000);
  const row = (r, cells, ht) => `<row r="${r}"${ht ? ` ht="${ht}" customHeight="1"` : ''}>${cells}</row>`;
  const SPAN = 18;

  /* ---- Grafik garis (DrawingML) ---- */
  const txPr = (sz, b) => `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${sz}"${b ? ' b="1"' : ''}><a:solidFill><a:srgbClr val="404040"/></a:solidFill></a:defRPr></a:pPr><a:endParaRPr lang="id-ID"/></a:p></c:txPr>`;
  const axTitle = (t) => `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="900" b="0"/></a:pPr><a:r><a:rPr lang="id-ID" sz="900" b="0"/><a:t>${xmlEsc(t)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>`;
  const chartXml = (ch, ref) => {
    const n = ch.rows.length;
    const cat = ch.rows.map((p, i) => `<c:pt idx="${i}"><c:v>${xmlEsc(p.label)}</c:v></c:pt>`).join('');
    const val = ch.rows.map((p, i) => (p.value == null ? '' : `<c:pt idx="${i}"><c:v>${p.value}</c:v></c:pt>`)).join('');
    const dense = n > 16;                                   // grafik harian sebulan: tanpa label nilai, label tanggal berselang
    const skip = n > 45 ? 7 : 2;
    const dl = dense
      ? '<c:dLbls><c:showLegendKey val="0"/><c:showVal val="0"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/></c:dLbls>'
      : `<c:dLbls><c:numFmt formatCode="${n > 7 ? '#,##0' : '#,##0.0'}" sourceLinked="0"/><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>${txPr(800)}<c:dLblPos val="t"/><c:showLegendKey val="0"/><c:showVal val="1"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/></c:dLbls>`;
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<c:roundedCorners val="0"/><c:chart>
<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1100" b="1"/></a:pPr><a:r><a:rPr lang="id-ID" sz="1100" b="1"/><a:t>${xmlEsc(ch.title)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>
<c:autoTitleDeleted val="0"/><c:plotArea><c:layout/>
<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>
<c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:v>Total kWh</c:v></c:tx>
<c:spPr><a:ln w="${dense ? 19050 : 28575}" cap="rnd"><a:solidFill><a:srgbClr val="C00000"/></a:solidFill><a:round/></a:ln></c:spPr>
<c:marker><c:symbol val="circle"/><c:size val="${dense ? 4 : 6}"/><c:spPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:ln w="19050"><a:solidFill><a:srgbClr val="C00000"/></a:solidFill></a:ln></c:spPr></c:marker>
${dl}
<c:cat><c:strRef><c:f>${ref.cat}</c:f><c:strCache><c:ptCount val="${n}"/>${cat}</c:strCache></c:strRef></c:cat>
<c:val><c:numRef><c:f>${ref.val}</c:f><c:numCache><c:formatCode>0.00</c:formatCode><c:ptCount val="${n}"/>${val}</c:numCache></c:numRef></c:val>
<c:smooth val="0"/></c:ser>
<c:marker val="1"/><c:axId val="5001"/><c:axId val="5002"/></c:lineChart>
<c:catAx><c:axId val="5001"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/>${axTitle(ch.axis)}<c:numFmt formatCode="General" sourceLinked="1"/><c:majorTickMark val="out"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/><c:spPr><a:ln w="9525"><a:solidFill><a:srgbClr val="A6A6A6"/></a:solidFill></a:ln></c:spPr>${txPr(800)}<c:crossAx val="5002"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/>${dense ? `<c:tickLblSkip val="${skip}"/><c:tickMarkSkip val="${skip}"/>` : ''}<c:noMultiLvlLbl val="0"/></c:catAx>
<c:valAx><c:axId val="5002"/><c:scaling><c:orientation val="minMax"/><c:min val="0"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:majorGridlines><c:spPr><a:ln w="6350"><a:solidFill><a:srgbClr val="E0E0E0"/></a:solidFill></a:ln></c:spPr></c:majorGridlines>${axTitle('kWh')}<c:numFmt formatCode="#,##0" sourceLinked="0"/><c:majorTickMark val="out"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr><a:ln><a:noFill/></a:ln></c:spPr>${txPr(800)}<c:crossAx val="5001"/><c:crosses val="autoZero"/><c:crossBetween val="between"/></c:valAx>
</c:plotArea><c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart>
<c:spPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:ln w="9525"><a:solidFill><a:srgbClr val="D9D9D9"/></a:solidFill></a:ln></c:spPr>
</c:chartSpace>`;
  };

  /* ---- Sheet grafik: tabel kecil sumber data + grafik di sebelahnya (tinggi bagian menyesuaikan jumlah baris) ---- */
  let chartNo = 0;
  const files = [], sheetXml = [];
  chartSheets.forEach((cs, si) => {
    let r1 = '';
    r1 += row(1, str(1, 0, cs.head, 5), 24);
    r1 += row(2, str(2, 0, `Gedung C (Dewi Sartika) · Data tahun ${rec.year}: ${rec.period} · Data s.d. ${rec.asOf}`, 6));
    r1 += row(3, str(3, 0, `${rec.nRooms} ruangan dihitung (termasuk ruangan baru yang sudah tersambung perangkat) · sel kosong = belum terjadi / belum ada data`, 6));
    const refs = [];
    let top = 5;
    cs.charts.forEach((ch, i) => {
      r1 += row(top, str(top, 0, `Grafik ${i + 1} · ${ch.period} · data per ${ch.unit}`, 9), 18);
      r1 += row(top + 1, str(top + 1, 0, ch.axis, 1) + str(top + 1, 1, 'kWh', 1));
      ch.rows.forEach((p, k) => { const rr = top + 2 + k; r1 += row(rr, str(rr, 0, p.label, 3) + numc(rr, 1, p.value, 2)); });
      refs.push({ cat: `'${cs.name}'!$A$${top + 2}:$A$${top + 1 + ch.rows.length}`, val: `'${cs.name}'!$B$${top + 2}:$B$${top + 1 + ch.rows.length}`, top, no: ++chartNo });
      top += Math.max(SPAN, ch.rows.length + 2) + 1;
    });
    const hdr = xmlEsc(`&L&"-,Bold"Rekapitulasi Energi ${rec.year}&RGedung C (Dewi Sartika)`);
    const ftr = xmlEsc(`&LData tahun ${rec.year}: ${rec.period}&CHalaman &P dari &N&RData simulasi prototipe`);
    sheetXml.push(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
<dimension ref="A1:L${top}"/><sheetViews><sheetView workbookViewId="0" showGridLines="0"${si === 0 ? ' tabSelected="1"' : ''}/></sheetViews><sheetFormatPr defaultRowHeight="15"/>
<cols><col min="1" max="1" width="24" customWidth="1"/><col min="2" max="2" width="11" customWidth="1"/><col min="3" max="3" width="2" customWidth="1"/><col min="4" max="12" width="9.5" customWidth="1"/></cols>
<sheetData>${r1}</sheetData>
<printOptions horizontalCentered="1"/><pageMargins left="0.4" right="0.4" top="0.6" bottom="0.6" header="0.25" footer="0.25"/>
<pageSetup paperSize="9" orientation="portrait" fitToWidth="1" fitToHeight="0"/>
<headerFooter><oddHeader>${hdr}</oddHeader><oddFooter>${ftr}</oddFooter></headerFooter>
<drawing r:id="rId1"/></worksheet>`);
    const anchor = (ref, k) => `<xdr:twoCellAnchor editAs="oneCell"><xdr:from><xdr:col>3</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${ref.top}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>12</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${ref.top + SPAN - 1}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>
<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${k + 2}" name="Grafik ${k + 1}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="rId${k + 1}"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`;
    files.push([`xl/drawings/drawing${si + 1}.xml`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${refs.map(anchor).join('')}</xdr:wsDr>`]);
    files.push([`xl/drawings/_rels/drawing${si + 1}.xml.rels`, eRels(refs.map((ref, k) => eRel(`rId${k + 1}`, 'chart', `../charts/chart${ref.no}.xml`)).join(''))]);
    files.push([`xl/worksheets/_rels/sheet${si + 1}.xml.rels`, eRels(eRel('rId1', 'drawing', `../drawings/drawing${si + 1}.xml`))]);
    cs.charts.forEach((ch, k) => files.push([`xl/charts/chart${refs[k].no}.xml`, chartXml(ch, refs[k])]));
  });

  /* ---- Sheet Data Harian: kalender 1 Januari – 31 Desember (Room × tanggal) ---- */
  const days = rec.days, nD = days.length, lastCol = colName(nD);
  let r2 = '';
  r2 += row(1, str(1, 0, 'Ruangan (key)', 1) + str(1, 1, `Waktu (tanggal) · data tahun ${rec.year}: ${rec.period}`, 10) + days.slice(1).map((_, k) => `<c r="${colName(k + 2)}1" s="10"/>`).join(''), 20);
  r2 += row(2, `<c r="A2" s="1"/>` + days.map((t, k) => numc(2, k + 1, serial(t), 4)).join(''), 20);
  rec.matrix.forEach((m, i) => { const rr = 3 + i; r2 += row(rr, str(rr, 0, m.key, 3) + m.vals.map((v, k) => numc(rr, k + 1, v, 2)).join('')); });
  const tr = 3 + rec.matrix.length, firstData = 3, lastData = tr - 1;
  r2 += row(tr, str(tr, 0, 'Total gedung', 7) + rec.total.map((v, k) => {
    const c = colName(k + 1);
    return v == null || !rec.matrix.length ? `<c r="${c}${tr}" s="8"/>` : `<c r="${c}${tr}" s="8"><f>SUM(${c}${firstData}:${c}${lastData})</f><v>${eR2(v)}</v></c>`;
  }).join(''));
  const hdr2 = xmlEsc(`&L&"-,Bold"Rekapitulasi Energi Harian per Ruangan (kWh) · ${rec.year}&RGedung C (Dewi Sartika)`);
  const ftr2 = xmlEsc(`&LData tahun ${rec.year}: ${rec.period} · data s.d. ${rec.asOf}&CHalaman &P dari &N&RData simulasi prototipe`);
  sheetXml.push(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:${lastCol}${tr}"/>
<sheetViews><sheetView workbookViewId="0"><pane xSplit="1" ySplit="2" topLeftCell="B3" activePane="bottomRight" state="frozen"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="15"/><cols><col min="1" max="1" width="15" customWidth="1"/><col min="2" max="${nD + 1}" width="12.5" customWidth="1"/></cols>
<sheetData>${r2}</sheetData>
<mergeCells count="2"><mergeCell ref="A1:A2"/><mergeCell ref="B1:${lastCol}1"/></mergeCells>
<pageMargins left="0.4" right="0.4" top="0.6" bottom="0.6" header="0.25" footer="0.25"/>
<pageSetup paperSize="9" orientation="landscape" fitToWidth="0" fitToHeight="1"/>
<headerFooter><oddHeader>${hdr2}</oddHeader><oddFooter>${ftr2}</oddFooter></headerFooter></worksheet>`);

  const fill = (rgb) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${rgb}"/><bgColor indexed="64"/></patternFill></fill>`;
  const xf = (o) => `<xf numFmtId="${o.num || 0}" fontId="${o.font || 0}" fillId="${o.fill || 0}" borderId="${o.border ? 1 : 0}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="${o.h || 'center'}" vertical="center"${o.wrap ? ' wrapText="1"' : ''}/></xf>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="2"><numFmt numFmtId="164" formatCode="0.00"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/></numFmts>
<fonts count="4"><font><sz val="9"/><name val="Calibri"/></font><font><b/><sz val="10"/><name val="Calibri"/></font><font><b/><sz val="14"/><color rgb="FFC00000"/><name val="Calibri"/></font><font><i/><sz val="9"/><color rgb="FF595959"/><name val="Calibri"/></font></fonts>
<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fill('DCE6F2')}${fill('EDEDED')}</fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FF9AA3AD"/></left><right style="thin"><color rgb="FF9AA3AD"/></right><top style="thin"><color rgb="FF9AA3AD"/></top><bottom style="thin"><color rgb="FF9AA3AD"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="11"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
${xf({ font: 1, fill: 2, border: 1 })}${xf({ num: 164, border: 1 })}${xf({ border: 1, h: 'left' })}${xf({ num: 165, font: 1, fill: 2, border: 1 })}${xf({ font: 2, h: 'left' })}${xf({ font: 3, h: 'left' })}${xf({ font: 1, fill: 3, border: 1, h: 'left' })}${xf({ num: 164, font: 1, fill: 3, border: 1 })}${xf({ font: 1, h: 'left' })}${xf({ font: 1, fill: 2, border: 1, h: 'left' })}
</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

  const CT = 'application/vnd.openxmlformats-officedocument';
  const names = [...chartSheets.map((c) => c.name), DATA], nS = names.length, dataIdx = nS - 1;
  return zipFiles([
    ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${CT}.spreadsheetml.sheet.main+xml"/>${names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${CT}.spreadsheetml.worksheet+xml"/>`).join('')}<Override PartName="/xl/styles.xml" ContentType="${CT}.spreadsheetml.styles+xml"/>${chartSheets.map((_, i) => `<Override PartName="/xl/drawings/drawing${i + 1}.xml" ContentType="${CT}.drawing+xml"/>`).join('')}${Array.from({ length: chartNo }, (_, i) => `<Override PartName="/xl/charts/chart${i + 1}.xml" ContentType="${CT}.drawingml.chart+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', eRels(eRel('rId1', 'officeDocument', 'xl/workbook.xml'))],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><definedNames><definedName name="_xlnm.Print_Titles" localSheetId="${dataIdx}">'${DATA}'!$A:$A,'${DATA}'!$1:$2</definedName></definedNames></workbook>`],
    ['xl/_rels/workbook.xml.rels', eRels(names.map((_, i) => eRel(`rId${i + 1}`, 'worksheet', `worksheets/sheet${i + 1}.xml`)).join('') + eRel(`rId${nS + 1}`, 'styles', 'styles.xml'))],
    ['xl/styles.xml', styles],
    ...sheetXml.map((x, i) => [`xl/worksheets/sheet${i + 1}.xml`, x]),
    ...files,
  ]);
}
const eRel = (id, type, target) => `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/>`;
const eRels = (body) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${body}</Relationships>`;

/* ---------------------------- PDF ----------------------------
   Halaman 1 (A4 tegak): 3 grafik garis. Halaman berikutnya (A4 mendatar): data harian per ruangan,
   16 tanggal per halaman (kolom key ruangan diulang di tiap halaman). */
function energyToPdf(rec) {
  const pages = [];                                   // { w, h, ops[] }
  let ops, PH;
  const num = (n) => (+n.toFixed(2)).toString();
  const newPage = (w, h) => { ops = []; PH = h; pages.push({ w, h, ops }); };
  const text = (s, x, yBase, size, bold, gray) => ops.push(`BT ${gray ? '0.35 g' : '0 g'} /${bold ? 'F2' : 'F1'} ${size} Tf ${num(x)} ${num(PH - yBase)} Td (${pdfEsc(s)}) Tj ET`);
  const textR = (s, xr, yBase, size, bold, gray) => text(s, xr - pdfWidth(s, size, bold), yBase, size, bold, gray);
  const textC = (s, x, w, yBase, size, bold, gray) => text(s, x + (w - pdfWidth(s, size, bold)) / 2, yBase, size, bold, gray);
  const rect = (x, yTop, w, h, fill, stroke = '0.62 G 0.4 w') => ops.push(`${fill ? fill + ' rg ' : ''}${stroke} ${num(x)} ${num(PH - yTop - h)} ${num(w)} ${num(h)} re ${fill ? 'B' : 'S'}`);
  const line = (x1, y1, x2, y2, stroke) => ops.push(`${stroke} ${num(x1)} ${num(PH - y1)} m ${num(x2)} ${num(PH - y2)} l S`);
  const fmt = (v) => (v == null ? '' : v.toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
  const niceMax = (v) => { if (v <= 0) return 10; const p = 10 ** Math.floor(Math.log10(v)), f = v / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p; };

  /* ---- Halaman grafik ---- */
  const PW1 = 595, PH1 = 842, MX = 40;
  const pageHead = (title, sub) => {
    newPage(PW1, PH1);
    text(title, MX, 46, 14, true);
    text(`Gedung C (Dewi Sartika) - Data tahun ${rec.year}: ${rec.period} - Data s.d. ${rec.asOf}`, MX, 62, 8.5, false, true);
    text(sub || `${rec.nRooms} ruangan dihitung (termasuk ruangan baru yang sudah tersambung perangkat). Titik kosong = belum terjadi / belum ada data.`, MX, 74, 8.5, false, true);
  };

  function chart(ch, top, height) {
    const x0 = MX, w = PW1 - 2 * MX;
    rect(x0, top, w, height, null, '0.85 G 0.6 w');
    text(ch.title, x0 + 12, top + 18, 10, true);
    const px = x0 + 48, pw = w - 48 - 18, py = top + 34, ph = height - 34 - 40;
    const vals = ch.rows.map((p) => p.value).filter((v) => v != null);
    const max = niceMax(Math.max(0, ...vals) * 1.12), ticks = 5;
    for (let i = 0; i <= ticks; i++) {                                     // garis bantu + label sumbu Y
      const y = py + ph - (ph * i) / ticks;
      line(px, y, px + pw, y, i ? '0.88 G 0.5 w' : '0.55 G 0.8 w');
      textR((max * i / ticks).toLocaleString('id-ID', { maximumFractionDigits: 1 }), px - 5, y + 2.5, 7, false, true);
    }
    text('kWh', x0 + 10, py - 6, 7, true, true);
    const n = ch.rows.length, step = pw / n, X = (i) => px + step * (i + 0.5), Y = (v) => py + ph - (v / max) * ph;
    const dense = n > 16, every = n > 45 ? 7 : dense ? 2 : 1;           // grafik harian sebulan: label tanggal berselang, nilai hanya titik tertinggi
    ch.rows.forEach((p, i) => {                                            // label sumbu X
      if (i % every) return;
      const lbl = p.label, w = step * every, size = pdfWidth(lbl, 6.6, false) > w - 2 ? 5.6 : 6.6;
      textC(lbl, X(i) - w / 2, w, py + ph + 13, size, false, true);
    });
    textC(ch.axis, px, pw, py + ph + 28, 7.5, true, true);
    let path = '', open = false;                                           // garis (terputus bila ada data kosong)
    ch.rows.forEach((p, i) => {
      if (p.value == null) { open = false; return; }
      path += `${num(X(i))} ${num(PH - Y(p.value))} ${open ? 'l' : 'm'} `; open = true;
    });
    if (path) ops.push(`0.75 0 0 RG 1.8 w 1 J 1 j ${path}S`);
    const peak = vals.length ? Math.max(...vals) : null;
    ch.rows.forEach((p, i) => {                                            // titik + nilai (grafik padat: hanya nilai tertinggi)
      if (p.value == null) return;
      const cx = X(i), cy = PH - Y(p.value), r = dense ? 1.4 : 2.6, k = r * 0.5523;
      ops.push(`1 g 0.75 0 0 RG 1.2 w ${num(cx + r)} ${num(cy)} m ${num(cx + r)} ${num(cy + k)} ${num(cx + k)} ${num(cy + r)} ${num(cx)} ${num(cy + r)} c ${num(cx - k)} ${num(cy + r)} ${num(cx - r)} ${num(cy + k)} ${num(cx - r)} ${num(cy)} c ${num(cx - r)} ${num(cy - k)} ${num(cx - k)} ${num(cy - r)} ${num(cx)} ${num(cy - r)} c ${num(cx + k)} ${num(cy - r)} ${num(cx + r)} ${num(cy - k)} ${num(cx + r)} ${num(cy)} c B`);
      if (!dense || p.value === peak) textC(dense ? `Tertinggi ${fmt(p.value)}` : fmt(p.value), cx - 40, 80, Y(p.value) - 6, 6.4, true);
    });
    if (!vals.length) textC('Belum ada data pada rentang ini', px, pw, py + ph / 2, 9, false, true);
  }
  // Tahun ini : hal. 1 = 7 hari, 1 bulan, 3 bulan · hal. 2 = 6 bulan, 1 tahun
  // Tahun lalu: hal. 1 = 1 tahun · hal. 2–4 = grafik harian Januari–Desember (4 per halaman)
  const CH = 236;
  if (rec.which === 'last') {
    pageHead(`Rekapitulasi Energi Tahun ${rec.year}`);
    chart(rec.charts[0], 92, 330);
    const v = rec.total.filter((x) => x != null), tot = v.reduce((a2, b2) => a2 + b2, 0);
    text(`Total ${rec.year}: ${fmt(tot)} kWh   -   Rata-rata per hari: ${v.length ? fmt(tot / v.length) : '-'} kWh   -   Tertinggi per hari: ${v.length ? fmt(Math.max(...v)) : '-'} kWh`, MX, 442, 8.5, true);
    const H4 = 170;
    for (let pg = 0; pg < 3; pg++) {
      pageHead(`Grafik Harian per Bulan ${rec.year} (${E_MON_L[pg * 4]} - ${E_MON_L[pg * 4 + 3]})`, 'kWh per hari untuk setiap bulan kalender.');
      rec.monthCharts.slice(pg * 4, pg * 4 + 4).forEach((ch, k) => chart(ch, 92 + k * (H4 + 10), H4));
    }
  } else {
    pageHead(`Rekapitulasi Energi Tahun ${rec.year} - Smart Energy Regulation & Automation`);
    rec.charts.slice(0, 3).forEach((ch, i) => chart(ch, 92 + i * (CH + 14), CH));
    pageHead(`Rekapitulasi Energi Tahun ${rec.year} - 6 Bulan & 1 Tahun`);
    rec.charts.slice(3).forEach((ch, i) => chart(ch, 92 + i * (CH + 14), CH));
  }

  /* ---- Halaman data harian ---- */
  const PW2 = 842, PH2 = 595, M2 = 28, KEY_W = 74, PER = 16;
  const colW = (PW2 - 2 * M2 - KEY_W) / PER, RH = 12.5, HEAD = 28, FS = 6.8;
  const rowsAll = [...rec.matrix.map((m) => ({ key: m.key, vals: m.vals })), { key: 'Total gedung', vals: rec.total, total: true }];
  const top0 = 58, perPageRows = Math.max(1, Math.floor((PH2 - top0 - HEAD - 36) / RH));
  const days = rec.days, nColPages = Math.ceil(days.length / PER), nRowPages = Math.ceil(rowsAll.length / perPageRows);
  for (let cp = 0; cp < nColPages; cp++) {
    const ds = days.slice(cp * PER, cp * PER + PER);
    for (let rp = 0; rp < nRowPages; rp++) {
      newPage(PW2, PH2);
      text('Rekapitulasi Energi Harian per Ruangan (kWh)', M2, 30, 11, true);
      textR(`Data tahun ${rec.year} - tanggal ${eDMY(ds[0])} s.d. ${eDMY(ds[ds.length - 1])}`, PW2 - M2, 30, 7.5, false, true);
      text(`Data s.d. ${rec.asOf} - sel kosong = hari belum terjadi / ruangan belum terdaftar`, M2, 42, 7, false, true);
      let y = top0;
      rect(M2, y, KEY_W, HEAD, '0.86 0.90 0.95'); textC('Ruangan (key)', M2, KEY_W, y + 17, FS, true);
      ds.forEach((t, k) => {
        const x = M2 + KEY_W + k * colW;
        rect(x, y, colW, HEAD, '0.86 0.90 0.95');
        textC(E_DAY[t.getDay()], x, colW, y + 11, FS, true); textC(eDMY(t), x, colW, y + 21, 6.2, false);
      });
      y += HEAD;
      rowsAll.slice(rp * perPageRows, rp * perPageRows + perPageRows).forEach((r) => {
        const fill = r.total ? '0.93 0.93 0.93' : null;
        rect(M2, y, KEY_W, RH, fill); text(r.key, M2 + 3, y + 8.6, FS, !!r.total);
        ds.forEach((t, k) => {
          const x = M2 + KEY_W + k * colW, v = r.vals[cp * PER + k];
          rect(x, y, colW, RH, fill); if (v != null) textC(v.toFixed(2), x, colW, y + 8.6, FS, !!r.total);
        });
        y += RH;
      });
    }
  }

  // Footer + nomor halaman
  pages.forEach((p, i) => {
    ops = p.ops; PH = p.h;
    text('Smart Energy Regulation & Automation - data simulasi prototipe', 28, p.h - 16, 7, false, true);
    textR(`Halaman ${i + 1} dari ${pages.length}`, p.w - 28, p.h - 16, 7, false, true);
  });

  const objs = [], add = (b) => { objs.push(b); return objs.length; };
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add(`<< /Type /Pages /Kids [${pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  pages.forEach((p, i) => {
    const stream = p.ops.join('\n');
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${p.w} ${p.h}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`);
    add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });
  const info = add('<< /Title (Rekapitulasi Energi Smart Energy) /Producer (Smart Energy Regulation & Automation) >>');
  let out = '%PDF-1.4\n'; const offsets = [];
  objs.forEach((b, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${b}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new Blob([out], { type: 'application/pdf' });
}

/* ---------------------------- Unduh ---------------------------- */
async function downloadEnergyRecap(format, which = 'this') {
  if (!ROLES[state.role].canDownload) { showToast('Ditolak: peran tidak berwenang'); return; }
  if (!['csv', 'xlsx', 'pdf'].includes(format)) { showToast('Pilih format file terlebih dahulu'); return; }
  showToast('Menyusun rekapitulasi energi…');
  await new Promise((r) => setTimeout(r, 30));                       // beri waktu toast tampil sebelum perhitungan
  const rec = buildEnergyRecap(which === 'last' ? 'last' : 'this');
  if (!rec.matrix.length) { showToast('Belum ada ruangan yang dapat mengukur konsumsi energi'); return; }
  if (!rec.hasData) {                                               // pesan sesuai penyebab sebenarnya
    const base = Energy.recapBase();
    showToast(base && base.date > `${rec.year}-01-01` ? 'Data tidak tersedia karena dihapus oleh admin' : 'Data belum tersedia');
    return;
  }
  const blob = format === 'csv' ? new Blob([energyToCsv(rec)], { type: 'text/csv;charset=utf-8' }) : format === 'xlsx' ? await energyToXlsx(rec) : energyToPdf(rec);
  const d = Clock.now, a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `rekap-energi-smart-energy-${rec.year}${rec.which === 'last' ? '' : `-sd-${d.getFullYear()}${ePad(d.getMonth() + 1)}${ePad(d.getDate())}`}.${format}`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  showToast(`Rekapitulasi energi ${rec.which === 'last' ? 'tahun lalu' : 'tahun ini'} ${rec.year} (.${format}) diunduh · ${rec.nRooms} ruangan`);
}
