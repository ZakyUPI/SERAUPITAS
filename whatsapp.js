'use strict';

/* =============================================================
   whatsapp.js — NOTIFIKASI WHATSAPP (Pengaturan → Database nomor WhatsApp, khusus Admin)
   · Database kontak: nama, nomor WA, dan 3 sakelar kategori anomali (Pemborosan / Di luar jadwal / Tidak terdeteksi).
   · Template pesan per kategori (Edit pesan notifikasi). Kosong = memakai template bawaan.
   · Setiap anomali yang muncul di "Anomali › Ruangan dengan anomali" dikirim SATU KALI ke semua kontak yang
     sakelar kategorinya ON. Status kirim tampil di kartu anomali dan tercatat di Riwayat.
   · Pengiriman: manual lewat tombol "Kirim via WhatsApp" (wa.me). Tidak ada server maupun token gateway.
   ============================================================= */

const WA_CONFIG = {
  siteUrl: '',                       // alamat sistem informasi SERA setelah di-hosting (kosong = alamat halaman yang sedang dibuka)
  testPhone: '',                     // nomor uji coba (boleh dikosongkan)
};

const WA_KINDS = [
  ['waste', 'Pemborosan'],
  ['offschedule', 'Penggunaan ruangan di luar jadwal'],
  ['disruption', 'Tidak terdeteksi'],
];

/* Template bawaan (juga menjadi placeholder di kotak "Edit pesan notifikasi").
   Variabel: {ruangan} {kode} {tanggal} {waktu} {status} {sensor} {lampu} {ac} {jadwal} {aktivitas_terakhir}
             {keterangan} {interval} {link} */
const WA_TEMPLATE_DEFAULT = {
  waste:
`*[SERA] Pemborosan Energi — {ruangan}*
{kode}
Terdeteksi: {tanggal}, {waktu} WIB

• Jenis anomali: Pemborosan
• Status ruangan: {status}
• Status sensor: {sensor}
• Lampu: {lampu} | AC: {ac}
• Jadwal: {jadwal}
• Aktivitas terakhir: {aktivitas_terakhir}

ℹ️ Tidak perlu tindakan segera. Sistem akan mematikan lampu dan AC secara otomatis {interval} menit setelah aktivitas terakhir bila ruangan tetap kosong.
Rekomendasi tindakan: cukup dipantau. Lampu dan AC dapat dimatikan lebih awal melalui sistem bila diperlukan.

Pantau di sistem: {link}`,
  offschedule:
`*[SERA] ⚠️ Penggunaan Ruangan di Luar Jadwal — {ruangan}*
{kode}
Terdeteksi: {tanggal}, {waktu} WIB

• Jenis anomali: Penggunaan ruangan di luar jadwal
• Status ruangan: {status}
• Status sensor: {sensor}
• Lampu: {lampu} | AC: {ac}
• Jadwal: {jadwal}
• Keterangan: {keterangan}

Rekomendasi tindakan: verifikasi tujuan penggunaan ruangan (izin/peminjaman ruangan). Bila tidak ada izin, minta ruangan dikosongkan lalu matikan lampu dan AC. Anomali ini TIDAK ditangani otomatis oleh sistem.

👉 Segera tinjau dan tindak lanjuti: {link}`,
  disruption:
`*[SERA] 🚨 PERLU TINDAKAN SEGERA — Tidak Terdeteksi / Gangguan — {ruangan}*
{kode}
Terdeteksi: {tanggal}, {waktu} WIB

• Jenis anomali: Tidak terdeteksi (gangguan sensor/kontrol)
• Status ruangan: {status}
• Status sensor: {sensor}
• Lampu: {lampu} | AC: {ac}
• Jadwal: {jadwal}
• Keterangan: {keterangan}

Rekomendasi tindakan: periksa sensor, kontrol lampu/AC, dan koneksi gateway di ruangan; cek kamera pengawas; matikan lampu dan AC secara manual bila ruangan kosong. Ruangan ini tidak dapat dipantau maupun dikendalikan otomatis sampai gangguan diperbaiki.

🔴 Buka sistem sekarang: {link}`,
};
// daftar variabel template (referensi pengembang)
const WA_MSG_MAX = 1500;   // [SEC] panjang maksimal pesan
const WA_VARS = ['ruangan', 'kode', 'tanggal', 'waktu', 'status', 'sensor', 'lampu', 'ac', 'jadwal', 'aktivitas_terakhir', 'keterangan', 'interval', 'link'];

/* ---------- Data (localStorage) ---------- */
const WA = {
  contacts: DB.load('waContacts', null) || [{
    id: 'wa1', name: 'Nomor uji coba', phone: WA_CONFIG.testPhone,
    kinds: { waste: true, offschedule: true, disruption: true },
  }],
  templates: DB.load('waTemplates', { waste: '', offschedule: '', disruption: '' }),
  sent: DB.load('waSent', {}),          // `${idRuangan}|${jenis}|${waktuMulai}` → { at, to: [{ name, phone, status }] }
  seq: DB.load('waSeq', 1),
};
const waSave = () => { DB.save('waContacts', WA.contacts); DB.save('waTemplates', WA.templates); DB.save('waSent', WA.sent); DB.save('waSeq', WA.seq); };
if (!DB.load('waContacts', null)) waSave();

/** 08xx / +62xx / 62xx → 62xx (format internasional untuk WhatsApp) */
const waIntl = (p) => { const d = String(p).replace(/\D/g, ''); return d.startsWith('0') ? `62${d.slice(1)}` : d; };
const waValid = (p) => { const d = waIntl(p); return /^62\d{8,13}$/.test(d); };
const waPretty = (p) => { const d = String(p).replace(/\D/g, ''); const l = d.startsWith('62') ? `0${d.slice(2)}` : d; return l.replace(/(\d{4})(\d{4})(\d+)/, '$1-$2-$3'); };
const waLink = () => WA_CONFIG.siteUrl || (/^https?:/.test(location.protocol) ? location.href.split('#')[0] : 'https://sera-upi.example (atur WA_CONFIG.siteUrl)');
const waTemplate = (kind) => (WA.templates[kind] || '').trim() || WA_TEMPLATE_DEFAULT[kind];

/* ---------- Isi pesan ---------- */
function waSensorText(r) {
  if (!r.iot) return 'Tidak terhubung (belum dipasang)';
  if (r.presence === 'lost') return `Terputus${r.fault === 'gateway' ? ' (gangguan jaringan/gateway)' : ''}`;
  return `Terhubung · ${r.presence === 'detected' ? 'ada orang terdeteksi' : 'tidak ada orang terdeteksi'}`;
}
function waMessage(r, kind) {
  const a = getAlert(r) || { text: '' }, sch = getSchedule(r), onoff = (v) => (v ? 'ON' : 'OFF');
  const ctl = (key, v) => (r[`${key}Ctl`] ? onoff(v) : `${onoff(v)} (kontrol tidak terhubung)`);
  const n = Clock.now;
  const vals = {
    ruangan: r.name, kode: codeText(r),
    tanggal: n.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
    waktu: r.alertSince || clockHM(n),
    status: STATUS_LABEL[getStatus(r)], sensor: waSensorText(r),
    lampu: ctl('lamp', r.lampOn), ac: ctl('ac', r.acOn),
    jadwal: sch ? `${sch.title} (${timeText(sch)})` : 'Tidak ada kegiatan terjadwal',
    aktivitas_terakhir: r.presence === 'lost' ? 'Tidak diketahui' : lastSeenText(r),
    keterangan: a.text, interval: state.idleLimit, link: waLink(),
  };
  return waTemplate(kind).replace(/\{(\w+)\}/g, (m, k) => (k in vals ? String(vals[k]) : m));
}

/* ---------- Pengiriman ---------- */
/* Tanpa server gateway: pesan disiapkan, lalu dikirim manual lewat tombol "Kirim via WhatsApp" (wa.me) */
async function waSendOne() { return 'uji'; }

/** Kirim notifikasi untuk setiap anomali aktif yang belum pernah dikirim (satu kali per kejadian anomali) */
function waSync() {
  if (Auth.current() !== 'admin') return;
  let changed = false;
  rooms.forEach((r) => {
    const a = getAlert(r);
    if (!a || r.alertKind !== a.kind || !r.alertAt) return;
    const key = `${r.id}|${a.kind}|${r.alertAt}`;
    if (WA.sent[key]) return;
    const to = WA.contacts.filter((c) => c.kinds[a.kind]);           // hanya kontak yang sakelar kategori ini ON
    const text = waMessage(r, a.kind);
    const rec = { at: Clock.stamp(), kind: a.kind, text, to: to.map((c) => ({ name: c.name, phone: c.phone, status: 'mengirim' })) };
    WA.sent[key] = rec; changed = true;
    if (to.length) addHistory(r, `Notifikasi WhatsApp ${ALERT_META[a.kind].label} dikirim ke ${to.length} kontak: ${to.map((c) => c.name).join(', ')}`);
    rec.to.forEach((t) => waSendOne(t.phone, text).then((st) => { t.status = st; waSave(); if (state.tab === 'notif') renderNotif(); }));
  });
  // simpan maksimal 600 catatan terakhir
  const keys = Object.keys(WA.sent);
  if (keys.length > 600) { keys.slice(0, keys.length - 600).forEach((k) => delete WA.sent[k]); changed = true; }
  if (changed) waSave();
}

/* ---------- Pop-up: Database nomor WhatsApp ---------- */
const wa = { open: false, edit: null, draft: null, confirm: null, msg: false };

function waOpen() {
  if (!ROLES[state.role].canConfig) { showToast('Hanya Admin Sistem yang dapat mengubah database nomor WhatsApp'); return; }
  wa.open = true; showLayer('#modal-wa', true); waRender();
}
function waClose() { wa.open = false; showLayer('#modal-wa', false); }

function waRender() {
  if (!wa.open) return;
  const sw = (c, k, label) => `<div class="wa-sw wa-sw-box"><span class="wa-fit">${label}</span>
      <button type="button" class="switch ${c.kinds[k] ? 'on' : 'off'}" role="switch" aria-checked="${!!c.kinds[k]}" aria-label="Notifikasi ${label} untuk ${esc(c.name)}" data-action="wa-toggle" data-id="${c.id}" data-kind="${k}"><i></i></button></div>`;
  $('#modal-wa-box').innerHTML = `
    <div class="modal-head">
      <div><h2>Database nomor WhatsApp</h2><p>${WA.contacts.length} kontak terdaftar</p></div>
      <button class="close-btn" data-action="wa-close" aria-label="Tutup">✕</button>
    </div>
    <div class="modal-body">
      <div class="wa-toolbar">
        <button class="btn" data-action="wa-msg">Edit pesan notifikasi</button>
        <button class="btn primary" data-action="wa-add">+ Tambah nomor</button>
      </div>
      <div class="wa-list">${WA.contacts.length ? WA.contacts.map((c) => `
        <div class="wa-card">
          <div class="wa-id"><b>${esc(c.name)}</b><span>${waPretty(c.phone)}</span></div>
          <div class="wa-sws">${WA_KINDS.map(([k, l]) => sw(c, k, l)).join('')}</div>
          <div class="wa-actions"><button class="btn small" data-action="wa-edit" data-id="${c.id}">Edit</button><button class="btn small danger" data-action="wa-del" data-id="${c.id}">Hapus</button></div>
        </div>`).join('') : '<p class="note">Belum ada nomor WhatsApp. Tambahkan nomor untuk menerima notifikasi anomali.</p>'}
      </div>
    </div>`;
  waFitLabels();
}
/** Keterangan sakelar selalu 1 baris: huruf dikecilkan otomatis bila tidak muat di kotaknya */
function waFitLabels() {
  document.querySelectorAll('#modal-wa .wa-fit').forEach((el) => {
    el.style.fontSize = '';
    let fs = parseFloat(getComputedStyle(el).fontSize);
    while (el.scrollWidth > el.clientWidth + 0.5 && fs > 8) { fs -= 0.25; el.style.fontSize = `${fs}px`; }
  });
}
window.addEventListener('resize', () => { if (wa.open) waFitLabels(); });

/* Form tambah / ubah kontak */
function waOpenForm(id) {
  const c = id ? WA.contacts.find((x) => x.id === id) : null;
  wa.edit = id || null;
  wa.draft = c ? JSON.parse(JSON.stringify(c)) : { name: '', phone: '', kinds: { waste: true, offschedule: true, disruption: true } };
  showLayer('#modal-wa-edit', true); waRenderForm();
  setTimeout(() => $('#wa-f-name') && $('#wa-f-name').focus(), 40);
}
function waCloseForm() { wa.edit = null; wa.draft = null; showLayer('#modal-wa-edit', false); }
function waRenderForm() {
  const d = wa.draft;
  $('#modal-wa-edit-box').innerHTML = `
    <div class="modal-head"><div><h2>${wa.edit ? 'Ubah nomor WhatsApp' : 'Tambah nomor WhatsApp'}</h2></div>
      <button class="close-btn" data-action="wa-form-close" aria-label="Tutup">✕</button></div>
    <div class="modal-body wa-form">
      <label class="er-label" for="wa-f-name">Nama kontak</label>
      <input id="wa-f-name" class="er-input" maxlength="60" value="${esc(d.name)}" placeholder="Contoh: Pak Budi (Teknisi Gedung C)">
      <label class="er-label" for="wa-f-phone">Nomor WhatsApp</label>
      <input id="wa-f-phone" class="er-input" inputmode="tel" maxlength="20" value="${esc(d.phone)}" placeholder="Contoh: 081234567890">
      <div class="wa-form-sws">${WA_KINDS.map(([k, l]) => `<div class="wa-sw"><span>${l}</span><button type="button" class="switch ${d.kinds[k] ? 'on' : 'off'}" role="switch" aria-checked="${!!d.kinds[k]}" data-action="wa-f-toggle" data-kind="${k}"><i></i></button></div>`).join('')}</div>
      <div id="wa-check" class="sj-check" role="status" aria-live="polite"></div>
      <div class="er-foot"><span></span><div class="sj-foot-btns"><button class="btn" data-action="wa-form-close">Batal</button><button class="btn primary" data-action="wa-save">${wa.edit ? 'Simpan perubahan' : 'Tambah nomor'}</button></div></div>
    </div>`;
}
function waSaveForm() {
  const d = wa.draft; if (!d) return;
  d.name = cleanText($('#wa-f-name').value, 60).replace(/[<>]/g, ''); d.phone = $('#wa-f-phone').value.replace(/[^\d+\s-]/g, '').trim();   // [SEC] sanitasi nama & nomor
  const err = !d.name ? 'Nama kontak wajib diisi.' : !waValid(d.phone) ? 'Nomor WhatsApp tidak valid. Gunakan format 08xx atau 62xx (10–15 digit).'
    : WA.contacts.some((c) => c.id !== wa.edit && waIntl(c.phone) === waIntl(d.phone)) ? 'Nomor ini sudah ada di database.' : '';
  if (err) { $('#wa-check').innerHTML = `<div class="sj-msg bad">${esc(err)}</div>`; return; }
  d.phone = waPretty(d.phone).replace(/-/g, '');
  if (wa.edit) {
    Object.assign(WA.contacts.find((c) => c.id === wa.edit), d);
    addHistory('Sistem', `Admin mengubah kontak WhatsApp ${d.name} (${waPretty(d.phone)})`);
    showToast('Kontak WhatsApp diperbarui');
  } else {
    WA.contacts.push({ ...d, id: `wa${++WA.seq}` });
    addHistory('Sistem', `Admin menambahkan kontak WhatsApp ${d.name} (${waPretty(d.phone)})`);
    showToast('Nomor WhatsApp ditambahkan');
  }
  waSave(); waCloseForm(); waRender();
}

/* Hapus: peringatan saja, tanpa kode verifikasi (sama dengan hapus jadwal) */
function waAsk(id) {
  const c = WA.contacts.find((x) => x.id === id); if (!c) return;
  wa.confirm = id;
  $('#modal-wa-confirm-box').innerHTML = `
    <h3>Hapus nomor WhatsApp</h3>
    <div class="er-warn" role="alert"><b>⚠ Peringatan:</b> Apakah anda yakin akan menghapus <b>${esc(c.name)}</b> (${waPretty(c.phone)}) dari database? Nomor ini tidak akan menerima notifikasi anomali lagi.</div>
    <div class="modal-actions"><button class="btn danger" data-action="wa-confirm-yes">Ya, saya yakin</button><button class="btn" data-action="wa-confirm-no">Batal</button></div>`;
  showLayer('#modal-wa-confirm', true);
}
function waConfirmClose() { wa.confirm = null; showLayer('#modal-wa-confirm', false); }
function waConfirmYes() {
  const i = WA.contacts.findIndex((c) => c.id === wa.confirm); if (i < 0) return waConfirmClose();
  const [c] = WA.contacts.splice(i, 1);
  addHistory('Sistem', `Admin menghapus kontak WhatsApp ${c.name} (${waPretty(c.phone)})`);
  waSave(); waConfirmClose(); waRender(); showToast('Nomor WhatsApp dihapus');
}

/* Edit pesan notifikasi: 3 bagian (1 per jenis anomali), kotak teks dengan template bawaan sebagai placeholder */
function waOpenMsg() { wa.msg = true; showLayer('#modal-wa-msg', true); waRenderMsg(); }
function waCloseMsg() { wa.msg = false; showLayer('#modal-wa-msg', false); }
function waRenderMsg() {
  $('#modal-wa-msg-box').innerHTML = `
    <div class="modal-head"><div><h2>Edit pesan notifikasi</h2><p>Kosongkan kotak untuk memakai template bawaan</p></div>
      <button class="close-btn" data-action="wa-msg-close" aria-label="Tutup">✕</button></div>
    <div class="modal-body wa-msg">
      ${WA_KINDS.map(([k, l]) => `
        <section class="wa-msg-sec">
          <div class="wa-msg-head"><h3>${l}</h3><button class="btn small" data-action="wa-msg-default" data-kind="${k}">Isi dengan template bawaan</button></div>
          <textarea id="wa-msg-${k}" class="er-input" rows="12" maxlength="${WA_MSG_MAX}" placeholder="${esc(WA_TEMPLATE_DEFAULT[k])}">${esc(WA.templates[k] || '')}</textarea>
        </section>`).join('')}
      <div class="er-foot"><span></span><div class="sj-foot-btns"><button class="btn" data-action="wa-msg-close">Batal</button><button class="btn primary" data-action="wa-msg-save">Simpan pesan</button></div></div>
    </div>`;
}
function waSaveMsg() {
  WA_KINDS.forEach(([k]) => { WA.templates[k] = cleanText($(`#wa-msg-${k}`).value, WA_MSG_MAX, true); });   // [SEC] sanitasi template
  waSave();
  addHistory('Sistem', 'Admin mengubah template pesan notifikasi WhatsApp');
  waCloseMsg(); showToast('Pesan notifikasi disimpan');
}

/** Escape: tutup lapisan WhatsApp paling atas. true jika ada yang ditutup. */
function waEscape() {
  if (wa.confirm) { waConfirmClose(); return true; }
  if (wa.draft) { waCloseForm(); return true; }
  if (wa.msg) { waCloseMsg(); return true; }
  if (wa.open) { waClose(); return true; }
  return false;
}

/* ---------- Event ---------- */
document.addEventListener('click', (e) => {
  if (e.target.id === 'modal-wa') return waClose();
  if (e.target.id === 'modal-wa-edit') return waCloseForm();
  if (e.target.id === 'modal-wa-confirm') return waConfirmClose();
  if (e.target.id === 'modal-wa-msg') return waCloseMsg();
  if (e.target.closest('#btn-wa-db')) return waOpen();
  const el = e.target.closest('[data-action^="wa-"]');
  if (!el) return;
  const { action, id, kind } = el.dataset;
  if (action === 'wa-close') waClose();
  else if (action === 'wa-add') waOpenForm(null);
  else if (action === 'wa-edit') waOpenForm(id);
  else if (action === 'wa-del') waAsk(id);
  else if (action === 'wa-confirm-yes') waConfirmYes();
  else if (action === 'wa-confirm-no') waConfirmClose();
  else if (action === 'wa-form-close') waCloseForm();
  else if (action === 'wa-save') waSaveForm();
  else if (action === 'wa-f-toggle') {
    wa.draft.name = $('#wa-f-name').value; wa.draft.phone = $('#wa-f-phone').value;
    wa.draft.kinds[kind] = !wa.draft.kinds[kind]; waRenderForm();
  } else if (action === 'wa-toggle') {
    const c = WA.contacts.find((x) => x.id === id); if (!c) return;
    c.kinds[kind] = !c.kinds[kind]; waSave(); waRender();
    addHistory('Sistem', `Admin ${c.kinds[kind] ? 'mengaktifkan' : 'menonaktifkan'} notifikasi WhatsApp ${ALERT_META[kind].label} untuk ${c.name}`);
  } else if (action === 'wa-msg') waOpenMsg();
  else if (action === 'wa-msg-close') waCloseMsg();
  else if (action === 'wa-msg-save') waSaveMsg();
  else if (action === 'wa-msg-default') { const t = $(`#wa-msg-${kind}`); t.value = WA_TEMPLATE_DEFAULT[kind]; t.focus(); }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.closest && e.target.closest('.wa-form') && e.target.tagName === 'INPUT') { e.preventDefault(); waSaveForm(); }
});

// Periksa anomali baru tiap 5 detik (anomali dari sensor/simulasi/kontrol manual) + sekali saat halaman dibuka
setTimeout(waSync, 500);
setInterval(waSync, 5000);
