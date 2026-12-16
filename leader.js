'use strict';

/* =============================================================
   leader.js — DASHBOARD PIMPINAN (hanya melihat data, tanpa kontrol)
   Isi: Render halaman (Monitoring & Energi)
   Semua angka dibaca dari buku besar energi (Energy di data.js) — sumber yang sama dengan
   halaman Energi admin: hari ini = data live, hari lalu = arsip / model yang sama.
   ============================================================= */

/* ---------- 3. RENDER HALAMAN PIMPINAN ----------
   Dua menu: Monitoring (kondisi ruangan saat ini, hanya lihat) · Energi (rekap penggunaan listrik) */
const L_TABS = [['monitor', 'Monitoring', 'grid'], ['energy', 'Energi', 'bolt'], ['user', 'WhatsApp', 'user']];
let leaderTab = 'monitor';

function renderLeaderNav() {
  $('#l-nav').innerHTML = L_TABS.map(([t, label, ic]) =>
    `<button class="nav-item ${t === leaderTab ? 'active' : ''}" data-action="l-go" data-ltab="${t}">${icon(ic, 26)}${label}</button>`).join('');
  L_TABS.forEach(([t]) => { $(`#l-page-${t}`).hidden = t !== leaderTab; });
}

/** Pindah menu Pimpinan (dengan animasi masuk halaman yang sama seperti dashboard admin) */
function leaderGo(tab) {
  if (!L_TABS.some(([t]) => t === tab)) return;
  const changed = tab !== leaderTab;
  leaderTab = tab;
  renderLeader();
  if (changed) { window.scrollTo(0, 0); playEnter(false); }
}

function renderLeader() {
  renderLeaderNav();
  if (leaderTab === 'monitor') renderLeaderMonitor(); else if (leaderTab === 'energy') renderLeaderEnergy(); else renderLeaderUser();
}

/** Overview Pimpinan: isi & logika sama dengan Overview Admin (overviewHtml), tanpa dropdown ruangan dan tanpa fitur lipat */
function renderLeaderOverview() {
  const html = overviewHtml(false), box = $('#l-kpi');
  if (box.dataset.html !== html) {
    box.innerHTML = html; box.dataset.html = html;
    // warna pendar = warna angka itu sendiri (nilai rgb konkret agar transisi pendar mulus)
    box.querySelectorAll('.ov-peek').forEach((el) => el.style.setProperty('--glow', getComputedStyle(el).color));
    if (lPeekKey) showLeaderPeek(lPeekKey);
  }
}

/* Hover angka Overview → balon berisi nama-nama ruangan yang sesuai kondisi kartu.
   Kotak nama kecil tersusun dalam matriks maks. 5 kolom, urut sesuai urutan ruangan: kiri → kanan, lalu baris berikutnya. */
const lPeek = document.createElement('div');
lPeek.className = 'ov-peek-pop'; lPeek.hidden = true;
document.body.appendChild(lPeek);
let lPeekKey = null;
/** Jumlah kotak tiap baris untuk n ruangan.
 *  Aturan: maks. 5 kotak per baris; pilih jumlah kolom (5, 4, atau 3 — 1–2 hanya bila n kecil) yang menyisakan
 *  slot kosong PALING SEDIKIT pada matriks; bila sama, pilih kolom terbanyak (baris lebih sedikit).
 *  Semua baris penuh, sisa hanya di baris terakhir. Contoh: 6 → 3+3 · 7 → 4+3 · 9 → 3+3+3 · 13 → 5+5+3 ·
 *  17 → 3×5+2 · 21 → 3×7 · 22 → 4×5+2 · 30 → 5×6. Menyesuaikan otomatis saat jumlah ruangan bertambah. */
function peekRows(n, max = 5) {
  if (!n) return [];
  if (n <= max) return [n];
  const minCols = n >= 7 ? 3 : 2;
  let best = null;
  for (let c = max; c >= minCols; c--) {
    const empty = Math.ceil(n / c) * c - n;
    if (!best || empty < best.empty) best = { c, empty };
  }
  const rows = Math.ceil(n / best.c);
  return Array.from({ length: rows }, (_, i) => (i < rows - 1 ? best.c : n - best.c * (rows - 1)));
}
function showLeaderPeek(key) {
  const el = $(`#l-kpi [data-ov="${key}"]`);
  if (!el) { hideLeaderPeek(); return; }
  const list = overviewLists()[key] || [];
  lPeekKey = key;
  clearTimeout(lPeekFade); lPeek.classList.remove('fading');   // muncul lagi sebelum fade selesai → batalkan fade out
  // Tata letak matriks rapi (lihat peekRows): maks. 5 kolom, slot kosong sesedikit mungkin dan hanya di baris terakhir.
  // Urutan tetap sesuai urutan ruangan: kiri → kanan, lalu baris berikutnya.
  const rows = peekRows(list.length), cols = rows.length ? rows[0] : 1;
  lPeek.style.setProperty('--cols', cols);
  lPeek.style.removeProperty('--peek-fs');
  let k = 0;
  lPeek.innerHTML = list.length
    ? rows.map((cnt) => list.slice(k, (k += cnt)).map((r, i) => `<span${i === 0 ? ' style="grid-column-start:1"' : ''}>${esc(r.name)}</span>`).join('')).join('')
    : '<em>Tidak ada ruangan</em>';
  lPeek.hidden = false;
  // semua kotak nama selebar nama terpanjang → matriks rapi
  lPeek.style.gridTemplateColumns = 'repeat(var(--cols), max-content)';
  const wMax = Math.max(0, ...[...lPeek.querySelectorAll('span')].map((x) => x.offsetWidth));
  if (wMax) lPeek.style.gridTemplateColumns = `repeat(var(--cols), ${wMax}px)`;
  // Banyak ruangan (mis. setelah admin menambah ruangan) → balon dipadatkan agar tetap muat di layar:
  // huruf & kotak diperkecil bertahap (min. 7px), susunan baris tetap memakai peekRows()
  lPeek.style.fontSize = '';
  const room = Math.max(160, Math.max(el.getBoundingClientRect().top, innerHeight - el.getBoundingClientRect().bottom) - 24);
  for (let fs = 10; lPeek.offsetHeight > room && fs > 7; fs -= 0.5) {
    lPeek.style.setProperty('--peek-fs', `${fs - 0.5}px`);
    const wm = Math.max(0, ...[...lPeek.querySelectorAll('span')].map((x) => x.offsetWidth));
    lPeek.style.gridTemplateColumns = `repeat(var(--cols), ${wm}px)`;
  }
  const a = el.getBoundingClientRect(), w = lPeek.offsetWidth, h = lPeek.offsetHeight;
  let left = a.left + a.width / 2 - w / 2, top = a.bottom + 8;
  left = Math.max(8, Math.min(left, innerWidth - w - 8));
  if (top + h > innerHeight - 8) top = Math.max(8, a.top - h - 8);      // tidak muat di bawah → tampil di atas angka
  lPeek.style.left = `${left}px`; lPeek.style.top = `${top}px`;
}
let lPeekFade = 0;
function hideLeaderPeek() {                                   // kursor meninggalkan angka → balon fade out singkat
  lPeekKey = null;
  if (lPeek.hidden || lPeek.classList.contains('fading')) return;
  lPeek.classList.add('fading');
  clearTimeout(lPeekFade);
  lPeekFade = setTimeout(() => { lPeek.hidden = true; lPeek.classList.remove('fading'); }, 160);
}
let lPeekTouch = 0;   // waktu sentuhan terakhir: event mouse tiruan sesudah ketukan diabaikan
$('#l-kpi').addEventListener('mouseover', (e) => { if (Date.now() - lPeekTouch < 1000) return; const t = e.target.closest('[data-ov]'); if (t) showLeaderPeek(t.dataset.ov); });
$('#l-kpi').addEventListener('mouseout', (e) => { if (Date.now() - lPeekTouch < 1000) return; const t = e.target.closest('[data-ov]'); if (t && !t.contains(e.relatedTarget)) hideLeaderPeek(); });
window.addEventListener('scroll', hideLeaderPeek, { passive: true });
// layar sentuh: ketuk angka untuk membuka/menutup balon daftar ruangan, ketuk tempat lain untuk menutup
document.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse') return;
  lPeekTouch = Date.now();
  const t = e.target.closest && e.target.closest('#l-kpi [data-ov]');
  if (!t) { if (!e.target.closest('.ov-peek-pop')) hideLeaderPeek(); return; }
  if (lPeekKey === t.dataset.ov && !lPeek.hidden) hideLeaderPeek(); else showLeaderPeek(t.dataset.ov);
}, { passive: true });

/** Halaman Monitoring: ringkasan kondisi + tabel status tiap ruangan (tanpa tombol kontrol) */
function renderLeaderMonitor() {
  const st = rooms.map((r) => ({ r, status: getStatus(r), alert: getAlert(r), sch: getSchedule(r) }));
  renderLeaderOverview();

  $('#l-recap-info').textContent = `Rekaman sistem & sensor tersimpan tiap ${state.recapInterval} menit: ${Monitoring.rows.length} baris + ${Monitoring.events.length} kejadian`;
  syncDownloadMenu();
  const f = $('#lm-filter').value;
  const list = st.filter((x) => !f || (f === 'alert' ? x.alert : f === 'on' ? (x.r.lampOn || x.r.acOn) : x.status === f));
  $('#lm-count').textContent = `${list.length} dari ${rooms.length} ruangan ditampilkan · diperbarui setiap menit`;
  const dash = '<span class="muted">–</span>';
  const dev = (on) => `<span class="l-dev ${on ? 'on' : 'off'}">${on ? 'ON' : 'OFF'}</span>`;
  $('#lm-body').innerHTML = list.map(({ r, status, alert, sch }) => {
    const pillClass = alert && alert.kind === 'waste' ? 'anomaly' : !r.iot ? 'unlinked' : status;
    return `<tr class="${alert ? 'l-row-alert' : ''}">
      <td><b>${esc(r.name)}</b><small class="l-code">${esc(r.code)}</small></td>
      <td>${r.floor}</td>
      <td><span class="pill ${pillClass}">● ${STATUS_LABEL[status]}</span></td>
      <td>${sch ? `${esc(sch.title)}<small class="l-code">${timeText(sch)}${sch.upcoming ? ' · segera mulai' : ''}</small>` : dash}</td>
      <td>${dev(r.lampOn)}</td><td>${dev(r.acOn)}</td>
      <td>${alert ? `<span class="pill ${{ waste: 'anomaly', offschedule: 'offschedule', disruption: 'lost' }[alert.kind]}">${ALERT_META[alert.kind].label}</span>${r.alertSince ? `<span class="l-since" title="Anomali terdeteksi sejak ${esc(r.alertSince)}"><i class="l-since-size" aria-hidden="true">sejak ${esc(r.alertSince)}</i><span class="l-since-text">sejak ${esc(r.alertSince)}</span></span>` : ''}` : dash}</td></tr>`;
  }).join('') || `<tr><td colspan="7" class="muted">Tidak ada ruangan yang cocok dengan saringan.</td></tr>`;
}

/** Halaman Energi: "Energi dan Laporan" memakai fungsi yang sama persis dengan halaman Energi Admin (awalan id 'l-') */
function renderLeaderEnergy() {
  renderLeaderTrend();
  renderEnergy('l-');
}

/* ---------- Grafik tren: "Penggunaan energi gedung selama 1/3/6/12 bulan" ----------
   Angka per hari sama persis dengan file rekap energi (.xlsx): ruangan terukur, lampu + AC, mulai tanggal terdaftar,
   dan memperhitungkan penghapusan rekap. Hari lalu dibaca dari arsip/cache Energy, jadi render ulang tiap menit ringan;
   perhitungan pertama 12 bulan bisa ±1 detik, karena itu ditampilkan "Memuat…" lebih dulu. */
let leaderTrendRange = Number(DB.load('leaderTrendRange', 1)) || 1;
const L_TREND_UNIT = { hari: 'per hari', minggu: 'per minggu', bulan: 'per bulan' };

function renderLeaderTrend(deferred) {
  const box = $('#l-trend-chart');
  if (!box || $('#l-page-energy').hidden) return;
  const m = leaderTrendRange;
  $('#l-trend-range').value = String(m);
  $('#l-trend-title').textContent = `Penggunaan energi gedung selama ${m} bulan`;
  if (!deferred && !box.dataset.ready) {                            // pertama kali / ganti rentang: tampilkan dulu, hitung sesudahnya
    box.innerHTML = '<div class="l-trend-loading">Memuat data energi…</div>';
    box.dataset.ready = '1';
    setTimeout(() => renderLeaderTrend(true), 30);
    return;
  }
  const tr = buildEnergyTrend(m), P = tr.points;
  const vals = P.map((p) => p.value).filter((v) => v != null);
  const total = vals.reduce((a, b) => a + b, 0);
  const peakI = vals.length ? P.reduce((bi, p, i) => (p.value != null && (bi < 0 || p.value > P[bi].value) ? i : bi), -1) : -1;
  $('#l-trend-sub').textContent = `kWh ${L_TREND_UNIT[tr.unit]} · ${tr.nRooms} ruangan`;
  $('#l-trend-stats').innerHTML = `
    <div><span>Total penggunaan</span><b>${fmt1(total)} kWh</b></div>
    <div><span>Rata-rata ${L_TREND_UNIT[tr.unit]}</span><b>${vals.length ? fmt1(total / vals.length) : '–'} kWh</b></div>
    <div><span>Tertinggi</span><b>${peakI >= 0 ? `${fmt1(P[peakI].value)} kWh` : '–'}</b><small>${peakI >= 0 ? P[peakI].tip : ''}</small></div>
    <div><span>Estimasi emisi</span><b>${Math.round(total * CONFIG.emissionKgPerKwh)} kg CO₂</b></div>`;

  // ukuran SVG = ukuran kotak sebenarnya (teks tetap tajam, grafik memenuhi kartu)
  const W = Math.max(320, Math.round(box.clientWidth || 900)), H = Math.max(260, Math.round(box.clientHeight || 420));
  const L = 56, R = 34, T = 18, B = 34, n = P.length;
  const nice = (v) => { if (v <= 0) return 10; const e = 10 ** Math.floor(Math.log10(v)), f = v / e; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * e; };
  const vmax = Math.max(0, ...vals) * 1.08, tick = nice(vmax / 5), top = Math.max(tick, Math.ceil(vmax / tick) * tick);   // sumbu Y rapat ke data
  const x = (i) => L + (n === 1 ? (W - L - R) / 2 : i * (W - L - R) / (n - 1));
  const y = (v) => T + (1 - v / top) * (H - T - B);
  const grid = Array.from({ length: Math.round(top / tick) + 1 }, (_, k) => k * tick).map((lab) => {
    const gy = y(lab);
    return `<line x1="${L}" x2="${W - R}" y1="${gy}" y2="${gy}" class="lc-grid"/><text x="${L - 8}" y="${gy + 4}" text-anchor="end" class="lc-axis">${lab >= 1000 ? `${String(+(lab / 1000).toFixed(2)).replace('.', ',')}k` : Math.round(lab)}</text>`;
  }).join('');
  // garis hanya di slot yang sudah berisi data; slot kosong di kanan = ruang untuk data berikutnya
  const segs = []; let cur = [];
  P.forEach((p, i) => { if (p.value == null) { if (cur.length) segs.push(cur); cur = []; } else cur.push(i); });
  if (cur.length) segs.push(cur);
  const lines = segs.map((sg) => {
    const pts = sg.map((i) => `${x(i).toFixed(1)},${y(P[i].value).toFixed(1)}`).join(' ');
    return `<polygon points="${x(sg[0]).toFixed(1)},${y(0)} ${pts} ${x(sg[sg.length - 1]).toFixed(1)},${y(0)}" class="lc-area"/><polyline points="${pts}" class="lc-line"/>`;
  }).join('');
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((W - L - R) / 64))));   // label sumbu X tidak bertumpuk
  const step = n > 1 ? (W - L - R) / (n - 1) : W - L - R;
  const dotR = n > 60 ? 2.2 : n > 30 ? 3 : 4.5;
  const dots = P.map((p, i) => {
    const has = p.value != null, peak = i === peakI;
    const lab = (i % every === 0 || i === n - 1) && !(i !== n - 1 && n - 1 - i < every) ? `<text x="${x(i)}" y="${H - 10}" text-anchor="middle" class="lc-axis">${p.label}</text>` : '';
    return `<g class="lc-pt${peak ? ' peak' : ''}${has ? '' : ' empty'}"${has ? ` data-tip="${p.tip} · ${fmt1(p.value)} kWh"` : ''}>
      <rect x="${x(i) - step / 2}" y="${T}" width="${step}" height="${H - T - B}" fill="transparent"/>
      <line x1="${x(i)}" x2="${x(i)}" y1="${T}" y2="${y(0)}" class="lc-cursor"/>
      ${has ? `<circle cx="${x(i)}" cy="${y(p.value)}" r="${peak ? dotR + 1.5 : dotR}" class="lc-dot"/>` : ''}
    </g>${lab}`;
  }).join('');
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" class="linechart l-trend-svg" role="img" aria-label="Grafik garis penggunaan energi gedung selama ${m} bulan">${grid}${lines}${dots}</svg>`;
}

$('#l-trend-range').value = String(leaderTrendRange);
$('#l-trend-title').textContent = `Penggunaan energi gedung selama ${leaderTrendRange} bulan`;
$('#l-trend-range').addEventListener('change', (e) => {
  leaderTrendRange = Number(e.target.value) || 1;
  DB.save('leaderTrendRange', leaderTrendRange);
  delete $('#l-trend-chart').dataset.ready;
  chartTip.style.display = 'none';                                  // balon lama tidak tertinggal saat rentang diganti
  renderLeaderTrend();
});
let lTrendResize = 0;
window.addEventListener('resize', () => { clearTimeout(lTrendResize); lTrendResize = setTimeout(() => renderLeaderTrend(true), 120); });

['lm-filter'].forEach((id) => $(`#${id}`).addEventListener('input', renderLeader));


/* ---------- Halaman Pimpinan: WhatsApp ----------
   Pemantauan nomor WhatsApp (database dari Pengaturan Admin): hanya lihat. */
function renderLeaderUser() { renderLeaderWa(); }

function renderLeaderWa() {
  const list = DB.load('waContacts', null) || (typeof WA !== 'undefined' ? WA.contacts : []);   // data terbaru dari Admin
  $('#l-wa-count').textContent = `${list.length} kontak terdaftar`;
  const html = list.length ? list.map((c) => `
    <div class="wa-card wa-card-view">
      <div class="wa-id"><b>${esc(c.name)}</b><span>${waPretty(c.phone)}</span></div>
      <div class="wa-sws">${WA_KINDS.map(([k, l]) => `<div class="wa-sw wa-sw-box"><span class="wa-fit">${l}</span><span class="wa-ind ${c.kinds[k] ? 'on' : 'off'}" role="img" aria-label="${l}: ${c.kinds[k] ? 'ON' : 'OFF'}">${c.kinds[k] ? 'ON' : 'OFF'}</span></div>`).join('')}</div>
    </div>`).join('') : '<p class="note">Belum ada nomor WhatsApp yang terdaftar.</p>';
  const box = $('#l-wa-list');
  if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
  box.querySelectorAll('.wa-fit').forEach((el) => {             // keterangan selalu 1 baris (sama seperti di Admin)
    el.style.fontSize = '';
    let fs = parseFloat(getComputedStyle(el).fontSize);
    while (el.scrollWidth > el.clientWidth + 0.5 && fs > 8) { fs -= 0.25; el.style.fontSize = `${fs}px`; }
  });
}

window.addEventListener('resize', () => { if (leaderTab === 'user' && !$('#l-page-user').hidden) renderLeaderWa(); });

// Realtime: perubahan database nomor WhatsApp (tambah / hapus / ubah / sakelar kategori) oleh Admin di tab/jendela lain
// langsung tampil di halaman Pimpinan tanpa refresh (event 'storage' dari localStorage).
window.addEventListener('storage', (e) => {
  if (e.key === 'sec.waContacts' || e.key === null) {
    if (typeof WA !== 'undefined') WA.contacts = DB.load('waContacts', WA.contacts);   // samakan salinan di memori
    if (state.role === 'pimpinan' && leaderTab === 'user') renderLeaderWa();
  }
});
