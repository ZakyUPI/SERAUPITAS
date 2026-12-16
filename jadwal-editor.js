'use strict';

/* =============================================================
   jadwal-editor.js — EDIT DATABASE JADWAL (Pengaturan → Edit database jadwal, khusus Admin)
   Daftar jadwal per hari · cari & saring ruangan · tambah / ubah / hapus · cek bentrok · pulihkan data awal.
   Setiap perubahan langsung disimpan (Schedule di data.js), dipakai seluruh sistem (status ruangan, anomali,
   energi, rekap), dan dicatat di Riwayat & Rekap.
   ============================================================= */

const sj = { open: false, day: null, room: '', q: '', editId: null, adding: false, confirm: null, draft: null, imp: null };
const SJ_DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];                         // Senin … Sabtu, Minggu
const sjHM = (t) => t.replace(':', '.');
const sjRoom = (id) => rooms.find((r) => r.id === id);
const sjRoomName = (id) => (sjRoom(id) || { name: `${id} (ruangan tidak ada)` }).name;
const sjNowIn = (x) => {                                              // sedang berlangsung sekarang?
  const n = Clock.now, m = n.getHours() * 60 + n.getMinutes();
  return x.day === n.getDay() && m >= toMinutes(x.start) && m < toMinutes(x.end);
};
const sjDesc = (x) => `${x.title}${x.kelas ? ` (${x.kelas})` : ''} · ${Schedule.DAYS[x.day]} ${sjHM(x.start)}–${sjHM(x.end)} di ${sjRoomName(x.room)}`;

/* ---------- Jendela utama ---------- */
function sjOpen() {
  if (!ROLES[state.role].canConfig) { showToast('Hanya Admin Sistem yang dapat mengubah database jadwal'); return; }
  Object.assign(sj, { open: true, day: Clock.now.getDay(), room: '', q: '', editId: null, adding: false, confirm: null });
  showLayer('#modal-sched', true);
  sjRender();
  setTimeout(() => $('#sj-search') && $('#sj-search').focus(), 40);
}
function sjClose() { sj.open = false; showLayer('#modal-sched', false); }

function sjRender() {
  const all = Schedule.list, roomsUsed = new Set(all.map((x) => x.room));
  $('#modal-sched-box').innerHTML = `
    <div class="modal-head">
      <div><h2>Database jadwal</h2><p>${esc(JADWAL_SOURCE.gedung)} · <b id="sj-total"></b></p></div>
      <button class="close-btn" data-action="sj-close" aria-label="Tutup">✕</button>
    </div>
    <div class="modal-body">
      <div class="sj-toolbar">
        <input type="search" id="sj-search" placeholder="Cari mata kuliah, kelas, atau dosen…" value="${esc(sj.q)}" autocomplete="off">
        <select id="sj-room" aria-label="Saring ruangan">
          <option value="">Semua ruangan</option>
          ${rooms.map((r) => `<option value="${r.id}" ${sj.room === r.id ? 'selected' : ''}>${esc(r.name)}${roomsUsed.has(r.id) ? '' : ' (belum ada jadwal)'}</option>`).join('')}
        </select>
        <button class="btn primary" data-action="sj-add">+ Tambah jadwal</button>
      </div>
      <div class="sj-days" role="tablist" id="sj-days"></div>
      <div class="sj-list" id="sj-list"></div>
      <div class="sj-foot">
        <span>Data induk: ${esc(jadwalInduk().file)}</span>
        <div class="sj-foot-btns"><button class="btn small" data-action="sj-import">Masukan data induk</button><button class="btn small" data-action="sj-reset">Pulihkan data induk</button></div>
      </div>
    </div>`;
  sjRenderList();
}

/** Daftar jadwal (dipanggil ulang saat cari/saring tanpa menggambar ulang kolom input) */
function sjRenderList() {
  if (!sj.open || !$('#sj-list')) return;
  const q = sj.q.trim().toLowerCase();
  const match = (x) => (!sj.room || x.room === sj.room) &&
    (!q || `${x.title} ${x.code} ${x.kelas} ${x.lecturer} ${x.lecturer2} ${x.prodi}`.toLowerCase().includes(q));
  const base = Schedule.list.filter(match);
  const count = (d) => base.filter((x) => x.day === d).length;
  $('#sj-total').textContent = `${Schedule.list.length} jadwal`;
  $('#sj-days').innerHTML = [...SJ_DAY_ORDER.map((d) => [d, Schedule.DAYS[d]]), ['all', 'Semua']].map(([d, label]) => {
    const n = d === 'all' ? base.length : count(d), on = String(sj.day) === String(d);
    return `<button type="button" role="tab" aria-selected="${on}" class="sj-day ${on ? 'on' : ''} ${n ? '' : 'empty'}" data-action="sj-day" data-day="${d}">${label}<i>${n}</i>${d === Clock.now.getDay() ? '<small>hari ini</small>' : ''}</button>`;
  }).join('');

  const list = base.filter((x) => sj.day === 'all' || x.day === +sj.day)
    .sort((a, b) => (sj.day === 'all' ? SJ_DAY_ORDER.indexOf(a.day) - SJ_DAY_ORDER.indexOf(b.day) : 0) || toMinutes(a.start) - toMinutes(b.start) || sjRoomName(a.room).localeCompare(sjRoomName(b.room), 'id', { numeric: true }));
  let lastDay = null;
  $('#sj-list').innerHTML = list.map((x) => {
    const head = sj.day === 'all' && x.day !== lastDay ? `<div class="sj-group">${Schedule.DAYS[x.day]}</div>` : '';
    lastDay = x.day;
    const r = sjRoom(x.room), live = sjNowIn(x);
    return `${head}<div class="sj-item ${live ? 'live' : ''}">
      <div class="sj-time">${sjHM(x.start)} - ${sjHM(x.end)}</div>
      <div class="sj-main">
        <b>${esc(x.title)}${live ? '<em class="sj-live">● Berlangsung</em>' : ''}</b>
        <small>${[x.code, x.sks ? `${x.sks} sks` : '', x.kelas, x.prodi].filter(Boolean).map(esc).join(' · ')}</small>
        <small class="sj-dosen">${esc([x.lecturer, x.lecturer2].filter(Boolean).join(' · ') || 'Dosen belum diisi')}</small>
      </div>
      <span class="sj-room" title="${esc(r ? r.code : x.room)}">${esc(r ? r.name : x.room)}</span>
      <div class="sj-act">
        <button class="btn small" data-action="sj-edit" data-id="${x.id}">Ubah</button>
        <button class="btn small danger" data-action="sj-del" data-id="${x.id}" aria-label="Hapus jadwal ${esc(x.title)}">Hapus</button>
      </div>
    </div>`;
  }).join('') || `<div class="sj-empty">${q || sj.room ? 'Tidak ada jadwal yang cocok dengan pencarian/saringan.' : 'Belum ada jadwal pada hari ini.'}<br><button class="btn small" data-action="sj-add">+ Tambah jadwal</button></div>`;
}

/* ---------- Form tambah / ubah ---------- */
function sjOpenForm(id) {
  const x = id ? Schedule.get(id) : null;
  sj.editId = id || null; sj.adding = !id;
  sj.draft = x ? { ...x } : { title: '', code: '', sks: '', room: sj.room || '', day: sj.day === 'all' ? 1 : +sj.day, start: '07:00', end: '08:40', kelas: '', prodi: '', lecturer: '', lecturer2: '' };
  showLayer('#modal-sched-edit', true);
  sjRenderForm();
  setTimeout(() => $('#sj-f-title') && $('#sj-f-title').focus(), 40);
}
function sjCloseForm() { sj.editId = null; sj.adding = false; sj.draft = null; showLayer('#modal-sched-edit', false); }

function sjRenderForm() {
  const d = sj.draft, opt = (v, cur, label) => `<option value="${v}" ${String(v) === String(cur) ? 'selected' : ''}>${label}</option>`;
  $('#modal-sched-edit-box').innerHTML = `
    <div class="modal-head"><div><h2>${sj.adding ? 'Tambah jadwal' : 'Ubah jadwal'}</h2><p>${sj.adding ? 'Jadwal baru langsung dipakai seluruh sistem' : esc(sjDesc(d))}</p></div>
      <button class="close-btn" data-action="sj-form-close" aria-label="Tutup">✕</button></div>
    <div class="modal-body sj-form">
      <label class="er-label" for="sj-f-title">Judul / mata kuliah <span class="sj-req">*</span></label>
      <input id="sj-f-title" class="er-input" maxlength="90" value="${esc(d.title)}" placeholder="Contoh: Pemasaran Digital">
      <div class="er-two">
        <div><label class="er-label" for="sj-f-code">Kode mata kuliah</label><input id="sj-f-code" class="er-input" maxlength="12" value="${esc(d.code || '')}" placeholder="Contoh: BD231"></div>
        <div><label class="er-label" for="sj-f-sks">SKS</label><input id="sj-f-sks" class="er-input" type="number" min="0" max="12" value="${esc(d.sks || '')}" placeholder="0–12"></div>
      </div>
      <div class="er-two">
        <div><label class="er-label" for="sj-f-room">Ruangan <span class="sj-req">*</span></label>
          <select id="sj-f-room" class="er-input">${opt('', d.room, 'Pilih ruangan…')}${rooms.map((r) => opt(r.id, d.room, esc(r.name))).join('')}</select></div>
        <div><label class="er-label" for="sj-f-day">Hari <span class="sj-req">*</span></label>
          <select id="sj-f-day" class="er-input">${SJ_DAY_ORDER.map((n) => opt(n, d.day, Schedule.DAYS[n])).join('')}</select></div>
      </div>
      <div class="er-two">
        <div><label class="er-label" for="sj-f-start">Jam mulai <span class="sj-req">*</span></label><input id="sj-f-start" class="er-input" type="time" step="300" value="${d.start}"></div>
        <div><label class="er-label" for="sj-f-end">Jam selesai <span class="sj-req">*</span></label><input id="sj-f-end" class="er-input" type="time" step="300" value="${d.end}"></div>
      </div>
      <div class="er-two">
        <div><label class="er-label" for="sj-f-kelas">Kelas</label><input id="sj-f-kelas" class="er-input" maxlength="40" value="${esc(d.kelas || '')}" placeholder="Contoh: A SMT 3 - BD"></div>
        <div><label class="er-label" for="sj-f-prodi">Program studi</label><input id="sj-f-prodi" class="er-input" maxlength="70" value="${esc(d.prodi || '')}" placeholder="Contoh: Bisnis Digital - S1"></div>
      </div>
      <label class="er-label" for="sj-f-lect">Dosen pengampu</label>
      <input id="sj-f-lect" class="er-input" maxlength="80" value="${esc(d.lecturer || '')}" placeholder="Dosen 1">
      <input id="sj-f-lect2" class="er-input sj-gap" maxlength="80" value="${esc(d.lecturer2 || '')}" placeholder="Dosen 2 (opsional)">
      <div id="sj-check" class="sj-check" role="status" aria-live="polite"></div>
      <div class="er-foot">
        ${sj.adding ? '<span></span>' : `<button class="btn danger" data-action="sj-del" data-id="${d.id}">Hapus jadwal</button>`}
        <div class="sj-foot-btns"><button class="btn" data-action="sj-form-close">Batal</button><button class="btn primary" id="sj-save" data-action="sj-save">${sj.adding ? 'Tambah jadwal' : 'Simpan perubahan'}</button></div>
      </div>
    </div>`;
  sjCheck();
}

/** Baca isian form → objek jadwal */
function sjReadForm() {
  const v = (id) => ($(`#${id}`) ? $(`#${id}`).value : '');
  const clean = (t, n) => String(t).replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
  return {
    title: clean(v('sj-f-title'), 90), code: clean(v('sj-f-code'), 12).toUpperCase(), sks: v('sj-f-sks') === '' ? '' : Math.max(0, Math.min(12, +v('sj-f-sks') || 0)),
    room: v('sj-f-room'), day: +v('sj-f-day'), start: v('sj-f-start'), end: v('sj-f-end'),
    kelas: clean(v('sj-f-kelas'), 40), prodi: clean(v('sj-f-prodi'), 70), lecturer: clean(v('sj-f-lect'), 80), lecturer2: clean(v('sj-f-lect2'), 80),
  };
}

/** Validasi + cek bentrok secara langsung; tombol simpan aktif hanya jika valid */
function sjCheck() {
  const f = sjReadForm(), box = $('#sj-check'), btn = $('#sj-save');
  if (!box) return null;
  const errs = [];
  if (!f.title) errs.push('Judul / mata kuliah wajib diisi.');
  if (!f.room) errs.push('Pilih ruangan.');
  if (!/^\d\d:\d\d$/.test(f.start) || !/^\d\d:\d\d$/.test(f.end)) errs.push('Isi jam mulai dan jam selesai.');
  else if (toMinutes(f.end) <= toMinutes(f.start)) errs.push('Jam selesai harus setelah jam mulai.');
  let clash = [];
  if (!errs.length) clash = Schedule.conflicts({ ...f, id: sj.editId });
  if (errs.length) box.innerHTML = `<div class="sj-msg warn">${errs.map(esc).join('<br>')}</div>`;
  else if (clash.length) box.innerHTML = `<div class="sj-msg bad"><b>⚠ Bentrok jadwal</b> — ${esc(sjRoomName(f.room))} sudah dipakai pada ${Schedule.DAYS[f.day]}:<ul>${clash.map((c) => `<li>${sjHM(c.start)}–${sjHM(c.end)} · ${esc(c.title)}${c.kelas ? ` (${esc(c.kelas)})` : ''}</li>`).join('')}</ul>Ubah ruangan, hari, atau jam.</div>`;
  else box.innerHTML = `<div class="sj-msg ok">✓ ${esc(sjRoomName(f.room))} kosong pada ${Schedule.DAYS[f.day]} ${sjHM(f.start)}–${sjHM(f.end)} · durasi ${durText(toMinutes(f.end) - toMinutes(f.start))}</div>`;
  const ok = !errs.length && !clash.length;
  if (btn) btn.disabled = !ok;
  return ok ? f : null;
}

/** Jadwal berubah → status ruangan terkait langsung diperbarui (kegiatan mulai/selesai & anomali tercatat di Riwayat) */
function sjApply(roomIds) {
  [...new Set(roomIds)].map(sjRoom).filter(Boolean).forEach((r) => { trackChanges(r); syncAlert(r); });
  saveRooms(); render(); sjRenderList();
}

function sjSave() {
  const f = sjCheck();
  if (!f) return;
  if (sj.adding) {
    const it = Schedule.add(f);
    addHistory(sjRoom(it.room) || 'Sistem', `Admin menambah jadwal: ${sjDesc(it)}`);
    sj.day = it.day; sjCloseForm(); sjApply([it.room]);
    showToast('Jadwal ditambahkan');
  } else {
    const old = { ...Schedule.get(sj.editId) };
    const changes = [];
    if (old.title !== f.title) changes.push(`judul "${old.title}" → "${f.title}"`);
    if (old.room !== f.room) changes.push(`ruangan ${sjRoomName(old.room)} → ${sjRoomName(f.room)}`);
    if (old.day !== f.day) changes.push(`hari ${Schedule.DAYS[old.day]} → ${Schedule.DAYS[f.day]}`);
    if (old.start !== f.start || old.end !== f.end) changes.push(`waktu ${sjHM(old.start)}–${sjHM(old.end)} → ${sjHM(f.start)}–${sjHM(f.end)}`);
    ['code', 'sks', 'kelas', 'prodi', 'lecturer', 'lecturer2'].forEach((k) => { if (String(old[k] || '') !== String(f[k] || '')) changes.push({ code: 'kode', sks: 'SKS', kelas: 'kelas', prodi: 'prodi', lecturer: 'dosen 1', lecturer2: 'dosen 2' }[k]); });
    if (!changes.length) { sjCloseForm(); showToast('Tidak ada perubahan'); return; }
    const it = Schedule.update(sj.editId, f);
    addHistory(sjRoom(it.room) || 'Sistem', `Admin mengubah jadwal ${it.title}${it.kelas ? ` (${it.kelas})` : ''}: ${changes.join(', ')}`);
    sjCloseForm(); sjApply([old.room, it.room]);
    showToast('Perubahan jadwal disimpan');
  }
}

/* ---------- Konfirmasi hapus / pulihkan ---------- */
function sjAsk(kind, id) {
  sj.confirm = { kind, id };
  const x = id ? Schedule.get(id) : null;
  // Sama dengan langkah 1 tombol hapus lain di Pengaturan (peringatan), tanpa kode verifikasi
  $('#modal-sched-confirm-box').innerHTML = kind === 'del' ? `
    <h3>Hapus jadwal</h3>
    <div class="er-warn" role="alert"><b>⚠ Peringatan:</b> Apakah anda yakin akan menghapus jadwal <b>${esc(x.title)}</b>${x.kelas ? ` (${esc(x.kelas)})` : ''} · ${Schedule.DAYS[x.day]} ${sjHM(x.start)}–${sjHM(x.end)} di ${esc(sjRoomName(x.room))}? Jadwal yang sudah dihapus akan hilang dari database dan ruangan tidak lagi dianggap terjadwal pada waktu tersebut.</div>
    <div class="modal-actions"><button class="btn danger" data-action="sj-confirm-yes">Ya, saya yakin</button><button class="btn" data-action="sj-confirm-no">Batal</button></div>` : `
    <h3>${kind === 'import' ? 'Ganti data induk' : 'Pulihkan data induk'}</h3>
    <div class="er-warn" role="alert"><b>⚠ Peringatan:</b> ${kind === 'import'
      ? 'Apakah anda yakin? Database sebelumnya akan digantikan dengan yang baru.'
      : 'Apakah anda yakin akan memulihkan database jadwal? Semua perubahan pada database akan dibatalkan dan database akan kembali menggunakan data dari data induk.'}</div>
    <div class="modal-actions"><button class="btn danger" data-action="sj-confirm-yes">Ya, saya yakin</button><button class="btn" data-action="sj-confirm-no">Batal</button></div>`;
  showLayer('#modal-sched-confirm', true);
}
function sjConfirmClose() { sj.confirm = null; showLayer('#modal-sched-confirm', false); }
function sjConfirmYes() {
  const c = sj.confirm; if (!c) return;
  if (c.kind === 'del') {
    const it = Schedule.remove(c.id);
    if (it) { addHistory(sjRoom(it.room) || 'Sistem', `Admin menghapus jadwal: ${sjDesc(it)}`); sjConfirmClose(); if (sj.editId === c.id) sjCloseForm(); sjApply([it.room]); showToast('Jadwal dihapus'); }
  } else if (c.kind === 'import') {
    const imp = sj.imp;
    Schedule.setInduk(imp.file, imp.items);                     // data induk lama ditimpa & dihapus; perpustakaan tetap (konstanta)
    addHistory('Sistem', `Admin memasukkan data induk jadwal baru: ${imp.file} (${imp.items.length} jadwal)`);
    sjConfirmClose(); sjCloseImport(); sjApply(rooms.map((r) => r.id)); sjRender();
    showToast(`Data induk diganti: ${imp.items.length} jadwal dari ${imp.file}`);
  } else {
    Schedule.reset();
    addHistory('Sistem', `Admin memulihkan database jadwal ke data induk (${jadwalInduk().file})`);
    sjConfirmClose(); sjApply(rooms.map((r) => r.id)); sjRender(); showToast('Database jadwal dipulihkan ke data induk');
  }
}

/** Escape: tutup lapisan jadwal paling atas. true jika ada yang ditutup. */
function sjEscape() {
  if (sj.confirm) { sjConfirmClose(); return true; }
  if (sj.imp) { sjCloseImport(); return true; }
  if (sj.draft) { sjCloseForm(); return true; }
  if (sj.open) { sjClose(); return true; }
  return false;
}

/* ---------- Event ---------- */
document.addEventListener('click', (e) => {
  if (e.target.id === 'modal-sched') return sjClose();                       // klik di luar kotak
  if (e.target.id === 'modal-sched-edit') return sjCloseForm();
  if (e.target.id === 'modal-sched-confirm') return sjConfirmClose();
  if (e.target.closest('#btn-edit-schedule-db')) return sjOpen();
  const el = e.target.closest('[data-action^="sj-"]');
  if (!el) return;
  const { action, id, day } = el.dataset;
  if (action === 'sj-close') sjClose();
  else if (action === 'sj-day') { sj.day = day === 'all' ? 'all' : +day; sjRenderList(); }
  else if (action === 'sj-add') sjOpenForm(null);
  else if (action === 'sj-edit') sjOpenForm(id);
  else if (action === 'sj-del') sjAsk('del', id);
  else if (action === 'sj-reset') sjAsk('reset');
  else if (action === 'sj-import') sjOpenImport();
  else if (action === 'sj-imp-close') sjCloseImport();
  else if (action === 'sj-imp-confirm') { if (sj.imp && sj.imp.items && sj.imp.items.length) sjAsk('import'); }
  else if (action === 'sj-imp-pick') $('#sj-imp-file').click();
  else if (action === 'sj-confirm-yes') sjConfirmYes();
  else if (action === 'sj-confirm-no') sjConfirmClose();
  else if (action === 'sj-form-close') sjCloseForm();
  else if (action === 'sj-save') sjSave();
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'sj-search') { sj.q = e.target.value; sjRenderList(); }
  else if (e.target.id === 'sj-room') { sj.room = e.target.value; sjRenderList(); }
  else if (e.target.closest && e.target.closest('.sj-form')) sjCheck();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.closest && e.target.closest('.sj-form') && e.target.tagName === 'INPUT') { e.preventDefault(); sjSave(); }
});


/* =============================================================
   MASUKAN DATA INDUK (file .csv)
   Hanya file .csv yang diterima (file lain ditolak: "Format file tidak didukung"). CSV dipilih karena mudah dibuat
   dan dibaca di Excel / Google Sheets (Simpan sebagai → CSV) maupun oleh sistem. Pemisah koma atau titik koma.
   Tidak perlu template: kolom dikenali dari judulnya (sinonim, mis. ruang/ruangan/nama ruang, hari, jam/mulai/selesai,
   mata kuliah/kegiatan, dosen, kelas, prodi) atau ditebak dari isinya bila judul tidak dikenali. Jam boleh satu kolom
   rentang ("07:00 - 08:40") atau dua kolom (mulai, selesai). Ruangan dikenali dari id (K-01), nama (Ruang Kuliah 01),
   kode ruangan sistem, atau kode ruang kampus; baris ruangan lain di luar Gedung C dilewati.
   Baris untuk ruang perpustakaan diabaikan: jadwal perpustakaan adalah konstanta di kode (jadwal-gedung-c.js).
   ============================================================= */
const SJ_TPL_COLS = ['ruangan', 'hari', 'mulai', 'selesai', 'mata_kuliah', 'kode_mk', 'sks', 'dosen', 'dosen_2', 'kelas', 'prodi'];
const SJ_DAY_NAMES = ['minggu', 'senin', 'selasa', 'rabu', 'kamis', 'jumat', 'sabtu'];

function sjParseCsvText(text) {
  text = text.replace(/^﻿/, '');
  const head10 = text.split(/\r?\n/).slice(0, 10).join('\n');          // pemisah ditebak dari 10 baris awal (bisa ada baris judul)
  const delim = (head10.match(/;/g) || []).length > (head10.match(/,/g) || []).length ? ';' : ',';
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}
const sjTime = (v) => { const m = String(v || '').trim().match(/^(\d{1,2})[:.](\d{2})$/); if (!m || +m[1] > 24 || +m[2] > 59) return null; return `${m[1].padStart(2, '0')}:${m[2]}`; };
const sjDayIdx = (v) => {
  const t = String(v || '').trim().toLowerCase().replace("jum'at", 'jumat').replace(/[^a-z0-9]/g, '');
  if (/^[0-6]$/.test(t)) return +t;
  const i = SJ_DAY_NAMES.indexOf(t); if (i >= 0) return i;
  const en = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].findIndex((d) => d === t || d.slice(0, 3) === t);
  if (en >= 0) return en;
  const id = ['min', 'sen', 'sel', 'rab', 'kam', 'jum', 'sab'].indexOf(t);
  return id < 0 ? null : id;
};
const sjTitleCase = (t) => String(t).toLowerCase().replace(/(^|[\s(/-])([a-zà-ÿ])/g, (m, a, b) => a + b.toUpperCase())
  .replace(/\b(Dan|Di|Ke|Dari|Untuk|Yang|Pada|Dalam|Atau)\b/g, (w, x, off) => (off ? w.toLowerCase() : w)).replace(/\b(Sd|Ipa|Ips|Pkn|Ict|Tik|Bk|Paud|Pgsd|Ape|Aud|Ii|Iii|Iv|Smp|Sma|Ppl|Kkn)\b/g, (w) => w.toUpperCase())
  .replace(/\bPpkn\b/g, 'PPKn').replace(/\b(\d)([a-z])\b/g, (m, d, l) => d + l.toUpperCase());   // singkatan umum tetap huruf besar
/** Kenali ruangan dari teks bebas: id (K-01), nama ruangan, kode ruangan sistem, kode ruang kampus (22.4C.02.015),
 *  atau pola "Ruang Kuliah NN" / "Ruang Sidang N" di dalam teks yang lebih panjang */
function sjFindRoom(v) {
  const raw = String(v || '').trim(), t = raw.toLowerCase().replace(/\s+/g, ' ');
  if (!t) return null;
  const r = rooms.find((x) => x.id.toLowerCase() === t || x.name.toLowerCase() === t || String(x.code).toLowerCase() === t);
  if (r) return r;
  const src = JADWAL_GEDUNG_C.find((x) => x.srcRoom && t.includes(x.srcRoom.toLowerCase()));   // kode ruang kampus yang sudah dikenal
  if (src) return rooms.find((x) => x.id === src.room) || null;
  let m = t.match(/ruang ku(?:l)?iah 0?(\d{1,2})\b/); if (m) return rooms.find((x) => x.id === `K-${m[1].padStart(2, '0')}`) || null;
  m = t.match(/ruang (?:ujian )?sidang 0?(\d)\b/); if (m) return rooms.find((x) => x.id === `SDG-${m[1]}`) || null;
  m = t.match(/\b(k|kelas|r)[\s.-]?0?(\d{1,2})\b/); if (m && m[1] === 'k') return rooms.find((x) => x.id === `K-${m[2].padStart(2, '0')}`) || null;
  return rooms.slice().sort((a, b) => b.name.length - a.name.length).find((x) => t.includes(x.name.toLowerCase())) || null;
}

/* Pengenalan kolom tanpa template: judul kolom dicocokkan dengan sinonim; bila judul tidak dikenali,
   kolom ditebak dari isinya (nama hari, rentang jam, jam tunggal, nama ruangan, teks terpanjang = nama kegiatan). */
const SJ_COL_ALIASES = {
  room: ['ruangan', 'ruang', 'nama ruang', 'nama ruangan', 'kode ruang', 'room', 'lokasi', 'tempat'],
  day: ['hari', 'day', 'nama hari'],
  range: ['jam', 'waktu', 'jam kuliah', 'time', 'jadwal', 'pukul', 'sesi'],
  start: ['mulai', 'jam mulai', 'waktu mulai', 'start', 'start time', 'dari', 'jam awal'],
  end: ['selesai', 'jam selesai', 'waktu selesai', 'end', 'end time', 'sampai', 'jam akhir', 'berakhir'],
  title: ['mata kuliah', 'matakuliah', 'mata_kuliah', 'nama mata kuliah', 'nama mk', 'mk', 'kegiatan', 'nama kegiatan', 'course', 'subject', 'judul', 'acara'],
  code: ['kode mk', 'kode_mk', 'kode mata kuliah', 'kode', 'code', 'course code'],
  sks: ['sks', 'jml jam', 'jumlah sks', 'credit', 'credits'],
  lecturer: ['dosen', 'dosen 1', 'dosen1', 'pengajar', 'dosen pengampu', 'pengampu', 'lecturer', 'nama dosen'],
  lecturer2: ['dosen 2', 'dosen2', 'dosen_2', 'pengajar 2', 'lecturer 2'],
  kelas: ['kelas', 'nama kelas', 'rombel', 'class', 'kelompok'],
  prodi: ['program studi', 'prodi', 'jurusan', 'study program', 'program'],
};
const sjNorm = (h) => String(h).toLowerCase().replace(/[_\-./]+/g, ' ').replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
const SJ_RANGE_RE = /^\s*(\d{1,2})[:.](\d{2})\s*(?:-|–|s\.?d\.?|sampai|to)\s*(\d{1,2})[:.](\d{2})\s*$/i;

function sjDetectColumns(head, body) {
  const H = head.map(sjNorm), map = {}, used = new Set();
  const take = (key, i) => { if (i >= 0 && !used.has(i) && map[key] == null) { map[key] = i; used.add(i); } };
  Object.entries(SJ_COL_ALIASES).forEach(([key, names]) => take(key, H.findIndex((h) => names.includes(h))));          // judul persis
  Object.entries(SJ_COL_ALIASES).forEach(([key, names]) => take(key, H.findIndex((h, i) => !used.has(i) && names.some((n) => n.length > 3 && h.includes(n)))));   // judul mengandung
  // tebak dari isi kolom (contoh maks. 40 baris)
  const sample = body.slice(0, 40), share = (i, f) => { const v = sample.map((r) => String(r[i] || '').trim()).filter(Boolean); return v.length ? v.filter(f).length / v.length : 0; };
  const free = () => head.map((_, i) => i).filter((i) => !used.has(i));
  if (map.day == null) take('day', free().find((i) => share(i, (v) => sjDayIdx(v) != null && !/^\d$/.test(v)) > 0.7) ?? -1);
  if (map.range == null && (map.start == null || map.end == null)) take('range', free().find((i) => share(i, (v) => SJ_RANGE_RE.test(v)) > 0.7) ?? -1);
  if (map.range == null) {
    const singles = free().filter((i) => share(i, (v) => sjTime(v) != null) > 0.7);
    if (map.start == null && singles[0] != null) take('start', singles[0]);
    if (map.end == null && singles[1] != null) take('end', singles[1]);
  }
  if (map.room == null) take('room', free().find((i) => share(i, (v) => !!sjFindRoom(v)) > 0.3) ?? -1);
  if (map.title == null) {                                             // kolom teks dengan rata-rata isi terpanjang
    const avg = (i) => sample.reduce((s, r) => s + String(r[i] || '').length, 0) / Math.max(1, sample.length);
    const cand = free().filter((i) => share(i, (v) => /[a-z]{3}/i.test(v)) > 0.7).sort((a, b) => avg(b) - avg(a));
    if (cand[0] != null) take('title', cand[0]);
  }
  return map;
}

/** Baca isi file CSV apa pun → { items, skippedOther, skippedLib, invalid:[{line, why}] } atau { error } */
function sjParseInduk(text) {
  let rows = sjParseCsvText(text);
  if (rows.length < 2) return { error: 'File kosong atau tidak berisi jadwal.' };
  // baris judul = baris pertama (dari 10 baris awal) yang memuat judul kolom yang dikenali; bila tidak ada, file tanpa judul
  const known = Object.values(SJ_COL_ALIASES).flat();
  let hi = rows.slice(0, 10).findIndex((r) => r.filter((c) => known.includes(sjNorm(c))).length >= 2);
  let head, body;
  if (hi < 0) { head = rows[0].map((_, i) => `kolom ${i + 1}`); body = rows; hi = -1; }
  else { head = rows[hi]; body = rows.slice(hi + 1); }
  const map = sjDetectColumns(head, body);
  if (map.room == null || map.day == null || (map.range == null && (map.start == null || map.end == null)) || map.title == null) {
    return { error: 'Isi file tidak dapat dikenali sebagai jadwal. Pastikan file memuat ruangan, hari, jam, dan nama kegiatan.' };
  }
  const out = { items: [], skippedOther: 0, skippedLib: 0, invalid: [] };
  const get = (r, k) => (map[k] == null ? '' : String(r[map[k]] || '').trim());
  body.forEach((r, k) => {
    const line = k + hi + 2;
    if (!r.some((c) => String(c).trim())) return;
    const roomTxt = get(r, 'room'), room = sjFindRoom(roomTxt);
    if (!room) { if (roomTxt) { out.skippedOther++; return; } }       // ruangan di luar Gedung C / tidak terdaftar di sistem
    if (room && LIB_ROOMS.includes(room.id)) { out.skippedLib++; return; }   // perpustakaan = konstanta di kode
    const day = sjDayIdx(get(r, 'day'));
    let start, end;
    const rg = get(r, 'range').match(SJ_RANGE_RE);
    if (rg) { start = sjTime(`${rg[1]}:${rg[2]}`); end = sjTime(`${rg[3]}:${rg[4]}`); }
    else { start = sjTime(get(r, 'start')); end = sjTime(get(r, 'end')); }
    // "DK303 - KURIKULUM DAN PEMBELAJARAN - 2sks" → kode, nama, sks
    let title = get(r, 'title'), code = get(r, 'code'), sks = get(r, 'sks');
    const parts = title.split(/\s+-\s+/);
    if (parts.length > 1 && /^[A-Z]{1,4}\d{2,4}[A-Z]?$/i.test(parts[0])) { if (!code) code = parts[0]; parts.shift(); }
    if (parts.length > 1 && /^\d+\s*sks$/i.test(parts[parts.length - 1])) { if (!sks) sks = parts[parts.length - 1]; parts.pop(); }
    title = parts.join(' - ');
    if (title && title === title.toUpperCase() && /[A-Z]/.test(title)) title = sjTitleCase(title);
    sks = (String(sks).match(/\d+/) || [''])[0];
    const person = (v) => v.replace(/^\d+\s*-\s*/, '').replace(/[\s,;]+$/, '');
    const why = !room ? 'ruangan kosong' : day == null ? 'hari tidak dikenali' : !start || !end ? 'jam tidak valid'
      : toMinutes(end) <= toMinutes(start) ? 'jam selesai harus setelah jam mulai' : !title ? 'nama kegiatan kosong' : '';
    if (why) { out.invalid.push({ line, why }); return; }
    const srcRoom = (roomTxt.match(/\b\d{2}\.\w{2,3}\.\d{2}\.\d{3}\b/) || [''])[0];
    out.items.push({ id: `I${out.items.length + 1}-${room.id}-${day}-${start.replace(':', '')}`, room: room.id, day, start, end, title, code,
      sks: sks === '' ? '' : +sks, lecturer: person(get(r, 'lecturer')), lecturer2: person(get(r, 'lecturer2')),
      kelas: get(r, 'kelas'), prodi: get(r, 'prodi').replace(/^[A-Z]\d+\s*-\s*/, ''), ...(srcRoom ? { srcRoom } : {}) });
  });
  if (!out.items.length) out.error = 'Tidak ada jadwal untuk ruangan Gedung C yang bisa dimasukkan dari file ini.';
  return out;
}

function sjOpenImport() {
  sj.imp = { file: '', items: null };
  showLayer('#modal-sched-import', true);
  sjRenderImport();
}
function sjCloseImport() { sj.imp = null; showLayer('#modal-sched-import', false); }
function sjRenderImport() {
  const imp = sj.imp; if (!imp) return;
  const res = imp.res;
  const info = !res ? '' : res.error ? `<div class="sj-msg bad">${esc(res.error)}</div>` : `
    <div class="sj-imp-sum">
      <div><b>${res.items.length}</b><span>jadwal siap dimasukkan</span></div>
      <div><b>${new Set(res.items.map((x) => x.room)).size}</b><span>ruangan</span></div>
      <div><b>${res.skippedOther + res.skippedLib}</b><span>baris dilewati</span></div>
      <div><b>${res.invalid.length}</b><span>baris tidak valid</span></div>
    </div>
    <p class="sj-imp-note">${res.skippedOther ? `${res.skippedOther} baris ruangan di luar Gedung C atau tidak terdaftar dilewati.` : ''}${res.skippedLib ? ` ${res.skippedLib} baris perpustakaan diabaikan karena jadwal perpustakaan tetap.` : ''}</p>
    ${res.invalid.length ? `<div class="sj-msg bad">Baris tidak valid: ${res.invalid.slice(0, 8).map((x) => `baris ${x.line} ${esc(x.why)}`).join('; ')}${res.invalid.length > 8 ? `; dan ${res.invalid.length - 8} lainnya` : ''}.</div>` : ''}`;
  $('#modal-sched-import-box').innerHTML = `
    <div class="modal-head"><div><h2>Masukan data induk</h2><p>Data induk saat ini: ${esc(jadwalInduk().file)}</p></div>
      <button class="close-btn" data-action="sj-imp-close" aria-label="Tutup">✕</button></div>
    <div class="modal-body">
      <label class="sj-drop" id="sj-drop">
        <input type="file" id="sj-imp-file" accept=".csv,text/csv" hidden>
        <b>${imp.file && !imp.bad ? esc(imp.file) : 'Pilih atau tarik file ke sini'}</b>
        <span>Format .csv</span>
      </label>
      ${info}
      <div class="er-foot"><span></span><div class="sj-foot-btns"><button class="btn" data-action="sj-imp-close">Batal</button>
        <button class="btn primary" data-action="sj-imp-confirm" ${res && !res.error ? '' : 'disabled'}>Konfirmasi</button></div></div>
    </div>`;
  const input = $('#sj-imp-file'), drop = $('#sj-drop');
  input.addEventListener('change', () => input.files[0] && sjReadImport(input.files[0]));
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) sjReadImport(f); });
}
function sjReadImport(file) {
  if (!/\.csv$/i.test(file.name)) {                              // hanya .csv yang diterima
    sj.imp = { file: file.name, bad: true, res: { error: 'Format file tidak didukung' } }; sjRenderImport();
    showToast('Format file tidak didukung'); return;
  }
  const fr = new FileReader();
  fr.onload = () => { const res = sjParseInduk(String(fr.result)); sj.imp = { file: file.name, res, items: res.error ? null : res.items }; sjRenderImport(); };
  fr.readAsText(file, 'utf-8');
}
document.addEventListener('click', (e) => { if (e.target.id === 'modal-sched-import') sjCloseImport(); });
