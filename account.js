'use strict';

/* =============================================================
   account.js — AKUN ADMIN
   Klik tulisan "ADMIN" di pojok kanan atas → pop-up ubah username & password.
   Username & password disimpan di browser (lihat Accounts di auth.js).
   ============================================================= */

const accPop = { open: false };

function openAccEdit() {
  if (accPop.open) return;
  accPop.open = true;
  renderAccEditModal();
  setTimeout(() => $('#acc-u-admin').focus(), 60);
}

function renderAccEditModal() {
  const role = 'admin', a = Accounts.get();
  $('#modal-acc-edit-box').innerHTML = `<div class="acc-card editing" data-role="${role}">
        <div class="acc-head"><b>Akun Admin</b></div>
        <label class="er-label" for="acc-u-${role}">Username</label>
        <input id="acc-u-${role}" class="er-input" maxlength="30" autocomplete="off" value="${esc(a.username)}">
        <label class="er-label" for="acc-p-${role}">Password baru</label>
        <div class="acc-pw-input"><input id="acc-p-${role}" class="er-input" type="password" maxlength="40" autocomplete="new-password" value="${esc(a.password ?? '')}">
          <button type="button" class="acc-eye acc-eye-in" data-action="acc-peek-input" data-role="${role}" data-target="acc-p-${role}" aria-pressed="false" aria-label="Tampilkan password" title="Tampilkan password">${eyeIcon(false)}</button></div>
        <label class="er-label" for="acc-c-${role}">Ulangi password</label>
        <div class="acc-pw-input"><input id="acc-c-${role}" class="er-input" type="password" maxlength="40" autocomplete="new-password" value="${esc(a.password ?? '')}">
          <button type="button" class="acc-eye acc-eye-in" data-action="acc-peek-input" data-role="${role}" data-target="acc-c-${role}" aria-pressed="false" aria-label="Tampilkan password" title="Tampilkan password">${eyeIcon(false)}</button></div>
        <div class="sj-msg bad" id="acc-err-${role}" hidden></div>
        <div class="acc-actions"><button class="btn" data-action="acc-cancel">Batal</button><button class="btn primary" data-action="acc-save" data-role="${role}">Simpan</button></div>
      </div>`;
  showLayer('#modal-acc-edit', true);
}

/** Tutup pop-up. Isinya dibiarkan agar animasi keluar tetap terlihat utuh. */
function closeAccEdit() {
  accPop.open = false;
  showLayer('#modal-acc-edit', false);
}

/** Ikon mata: terbuka = password sedang ditampilkan, dicoret = disembunyikan */
function eyeIcon(open) {
  return `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>${open ? '' : '<path d="M3 3l18 18"/>'}</svg>`;
}

function saveAccount() {
  const u = $('#acc-u-admin').value.trim(), p = $('#acc-p-admin').value, c = $('#acc-c-admin').value;
  const fail = (msg) => { const e = $('#acc-err-admin'); e.textContent = msg; e.hidden = false; };
  const err = !/^[A-Za-z0-9._-]{3,30}$/.test(u) ? 'Username 3–30 karakter, hanya huruf, angka, titik, garis bawah, atau tanda minus.'
    : u === LEADER_ACCOUNT.username ? 'Username sudah dipakai akun lain.'
    : p.length < 6 ? 'Password minimal 6 karakter.'
    : /\s/.test(p) ? 'Password tidak boleh mengandung spasi.'
    : p !== c ? 'Ulangi password tidak sama.' : '';
  if (err) return fail(err);
  const old = Accounts.get();
  const what = [old.username !== u && 'username', old.password !== p && 'password'].filter(Boolean);
  if (what.length) {
    const res = Accounts.set(u, p);
    if (res.error) return fail(res.error);
  }
  closeAccEdit();
  if (what.length) {
    addHistory('Sistem', `Admin mengubah ${what.join(' dan ')} akun`);
    showToast(`${what.join(' dan ').replace(/^./, (x) => x.toUpperCase())} akun Admin disimpan`);
  } else showToast('Tidak ada perubahan');
}

document.addEventListener('click', (e) => {
  if (e.target.id === 'modal-acc-edit') return closeAccEdit();      // klik di luar kotak pop-up
  const el = e.target.closest('[data-action^="acc-"]');
  if (!el) return;
  const { action, role } = el.dataset;
  if (action === 'acc-open') return openAccEdit();
  if (action === 'acc-cancel') return closeAccEdit();
  if (action === 'acc-save') return saveAccount();
  if (action === 'acc-peek-input') {
    const inp = document.getElementById(el.dataset.target), show = inp.type === 'password';
    const setEye = (input, on) => {
      input.type = on ? 'text' : 'password';
      const btn = input.parentElement.querySelector('.acc-eye-in'), t = (on ? 'Sembunyikan' : 'Tampilkan') + ' password';
      btn.setAttribute('aria-pressed', on); btn.innerHTML = eyeIcon(on); btn.title = t; btn.setAttribute('aria-label', t);
    };
    setEye(inp, show);
    // ikon di "Ulangi password" ikut mengatur kotak password bila kotak ulangi sudah terisi
    if (inp.id === `acc-c-${role}` && inp.value) setEye($(`#acc-p-${role}`), show);
  }
});
document.addEventListener('keydown', (e) => {
  if (!accPop.open) return;
  if (e.key === 'Escape') return closeAccEdit();
  if (e.key === 'Enter' && e.target.matches('#modal-acc-edit input')) { e.preventDefault(); saveAccount(); }
});
