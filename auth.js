'use strict';

/* =============================================================
   auth.js — LOGIN ADMIN & PIMPINAN (diperiksa di browser, tanpa server)
   File dashboard dimuat setelah login berhasil.
   ============================================================= */

const q$ = (sel) => document.querySelector(sel);   // auth.js dimuat sebelum script.js, jadi tidak memakai $()

/* Urutan muat file dashboard = urutan tag <script> lama di index.html */
const DASHBOARD_SCRIPTS = ['jadwal-gedung-c.js', 'data.js', 'script.js', 'export.js', 'export-energi.js', 'leader.js', 'account.js', 'jadwal-editor.js', 'whatsapp.js'];
let dashboardLoaded = null;
function loadDashboard() {
  if (!dashboardLoaded) {
    dashboardLoaded = new Promise((resolve, reject) => {
      DASHBOARD_SCRIPTS.forEach((src, i) => {
        const s = document.createElement('script');
        s.src = src; s.async = false;                                   // eksekusi berurutan
        s.onerror = () => { dashboardLoaded = null; reject(new Error(src)); };
        if (i === DASHBOARD_SCRIPTS.length - 1) s.onload = resolve;
        document.body.appendChild(s);
      });
    });
  }
  return dashboardLoaded;
}

/* Akun Admin. Nilai awal di bawah; perubahan lewat pop-up "ADMIN" disimpan di localStorage browser ini
   (hapus kunci 'sec.adminAccount' untuk kembali ke nilai awal). */
const DEFAULT_ACCOUNT = { username: 'admin177', password: 'prabowolengser' };
/* Akun Pimpinan: tetap, tidak bisa diubah dari aplikasi (ubah di sini bila perlu). */
const LEADER_ACCOUNT = { username: 'pimpinan', password: 'Pimpinan@2026' };
const ROLE_NAMES = ['admin', 'pimpinan'];
const ACCOUNT_KEY = 'sec.adminAccount', SESSION_KEY = 'sec.session';

const Accounts = {
  current() {
    try {
      const a = JSON.parse(localStorage.getItem(ACCOUNT_KEY));
      if (a && a.username && a.password) return a;
    } catch { /* belum ada / rusak */ }
    return DEFAULT_ACCOUNT;
  },
  get() { return this.current(); },
  set(username, password) {
    try { localStorage.setItem(ACCOUNT_KEY, JSON.stringify({ username, password })); return { ok: true }; }
    catch { return { error: 'Perubahan tidak dapat disimpan di browser ini.' }; }
  },
};

const Auth = {
  current() { try { const r = sessionStorage.getItem(SESSION_KEY); return ROLE_NAMES.includes(r) ? r : null; } catch { return this.role || null; } },
  login(username, password) {
    const name = username.trim();
    const match = (acc) => name === acc.username && password === acc.password;
    const role = match(Accounts.current()) ? 'admin' : match(LEADER_ACCOUNT) ? 'pimpinan' : null;
    if (!role) return { error: 'Username atau password salah.' };
    this.role = role;
    try { sessionStorage.setItem(SESSION_KEY, role); } catch { /* sesi hanya di memori */ }
    return { role };
  },
  logout() {
    this.role = null;
    try { sessionStorage.removeItem(SESSION_KEY); } catch { /* abaikan */ }
  },
};

/** Menampilkan halaman yang sesuai: login / dashboard admin / dashboard pimpinan */
function showView() {
  const role = Auth.current();
  q$('#login').hidden = !!role;
  q$('#app-admin').hidden = role !== 'admin';
  q$('#app-leader').hidden = role !== 'pimpinan';
  if (typeof closeModal !== 'function') return;                      // dashboard belum dimuat (belum login)
  closeModal();
  if (!role && typeof closeAccEdit === 'function') closeAccEdit();
  if (role) { state.role = role; renderView(); }
}

q$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = q$('#login-form [type="submit"]');
  if (btn) btn.disabled = true;                                        // cegah kirim ganda
  const res = Auth.login(q$('#username').value, q$('#password').value);
  if (res.role) {
    try { await loadDashboard(); } catch { Auth.logout(); res.error = 'Gagal memuat dashboard. Muat ulang halaman.'; }
  }
  if (btn) btn.disabled = false;
  if (!res.role || res.error) { q$('#login-error').textContent = res.error; return; }
  q$('#login-form').reset();
  q$('#login-error').textContent = '';
  state.tab = 'rooms';
  leaderTab = 'monitor';     // Pimpinan selalu mulai dari halaman Monitoring
  resetOverview();           // landing page: Ruangan dengan Overview terbuka
  loginSplash();
});

/** Splash singkat setelah login berhasil: layar login fade out halus di atas dashboard,
 *  lalu header & sidebar slide in (hanya saat login ini), disusul animasi isi halaman seperti biasa. */
const SPLASH_MS = 600, CHROME_MS = 700;
function loginSplash() {
  const login = q$('#login'), b = document.body;
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  b.classList.add('chrome-pre');               // header & sidebar disembunyikan dulu (menunggu slide in)
  showView();                                  // dashboard disiapkan di belakang layar login
  if (reduce) { b.classList.remove('chrome-pre'); playEnter(false); return; }
  login.hidden = false;                        // layar login tetap tampil sebagai splash di lapisan atas
  login.classList.add('splash-out');
  setTimeout(() => {
    login.hidden = true;
    login.classList.remove('splash-out');
    b.classList.remove('chrome-pre');
    b.classList.add('chrome-enter');           // slide in header & sidebar
    playEnter(false);                          // card pop-up + isi fade-in, sama seperti pindah menu
    setTimeout(() => b.classList.remove('chrome-enter'), CHROME_MS + 200);
  }, SPLASH_MS);
}

/* Saat halaman dibuka: bila sesi di tab ini masih ada, langsung tampilkan dashboard */
(async () => {
  if (Auth.current()) {
    try { await loadDashboard(); } catch { Auth.logout(); }
  }
  showView();
})();
