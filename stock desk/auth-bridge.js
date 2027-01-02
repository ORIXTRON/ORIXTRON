(function (global) {
  'use strict';

  const C = global._mscCore;
  const S = C.state;

  const FIREBASE_CONFIG = {
    apiKey: 'AIzaSyAXOUTVqMsg8Hr2VvS3pLlJurlCNSCjTUw',
    authDomain: 'webid-fda32.firebaseapp.com',
    databaseURL: 'https://webid-fda32-default-rtdb.firebaseio.com',
    projectId: 'webid-fda32',
    storageBucket: 'webid-fda32.firebasestorage.app',
    messagingSenderId: '734292003802',
    appId: '1:734292003802:web:cacccdaa24824004be0ee3',
    measurementId: 'G-W21TCL66NK'
  };

  const COLLECTION_NAME = 'access_messages';
  const ACCESS_FLAG_KEY = 'msc_access_granted';
  const ACCESS_UID_KEY = 'msc_verified_uid';
  const ACCESS_CODE_KEY = 'msc_access_code';
  const ACCESS_EXPIRES_KEY = 'msc_access_expires';
  const SESSION_PREVIEW_KEY = 'msc_portal_preview';

  const gateEl = document.getElementById('msc-gate');
  const gateMsgEl = document.getElementById('mscGateMsg');
  const portalUserEl = document.getElementById('portalUser');
  const portalExpiryEl = document.getElementById('portalExpiry');

  function readSession(k) { try { return window.sessionStorage.getItem(k); } catch (_) { return null; } }
  function writeSession(k, v) { try { if (v === null) window.sessionStorage.removeItem(k); else window.sessionStorage.setItem(k, v); } catch (_) {} }
  function clearSession() {
    writeSession(ACCESS_FLAG_KEY, null);
    writeSession(ACCESS_UID_KEY, null);
    writeSession(ACCESS_CODE_KEY, null);
    writeSession(ACCESS_EXPIRES_KEY, null);
    writeSession(SESSION_PREVIEW_KEY, null);
  }

  function lockDesk(msg, previewMode) {
    S.isAuthorized = false;
    S.isPreviewOnly = Boolean(previewMode);
    document.getElementById('tv_chart_container').innerHTML = '';
    document.getElementById('marketStatus').textContent = previewMode ? 'PREVIEW' : 'LOCKED';
    document.getElementById('trendPill').className = 'pill pill-neutral';
    document.getElementById('trendPill').textContent = previewMode ? 'PREVIEW' : 'LOCKED';
    C.applyDeskLockState();
    gateMsgEl.textContent = msg;
    gateEl.classList.add('open');
  }

  function unlockDesk() {
    S.isAuthorized = false;
    S.isPreviewOnly = false;
    writeSession(SESSION_PREVIEW_KEY, null);
    S.isAuthorized = true;
    document.getElementById('marketStatus').textContent = 'LIVE';
    C.applyDeskLockState();
    gateEl.classList.remove('open');
  }

  document.getElementById('mscPreviewBtn').addEventListener('click', function () {
    writeSession(SESSION_PREVIEW_KEY, '1');
    portalUserEl.textContent = 'SESSION: PREVIEW (LOCKED)';
    portalExpiryEl.textContent = 'READ-ONLY';
    lockDesk('Mode preview aktif: semua eksekusi Stock Desk tetap dikunci. Masuk & verifikasi kode di portal untuk membuka.', true);
  });

  const app = firebase.apps.length ? firebase.app() : firebase.initializeApp(FIREBASE_CONFIG);
  const auth = firebase.auth(app);
  const db = firebase.firestore(app);
  let unsubAccess = null;
  let expiryTimer = null;
  let bootedDesk = false;

  function startExpiryWatch(expiresMs) {
    if (expiryTimer) clearInterval(expiryTimer);
    if (!expiresMs) { portalExpiryEl.textContent = 'ACTIVE'; return; }
    const tick = function () {
      const diff = Number(expiresMs) - Date.now();
      if (diff <= 0) {
        portalExpiryEl.textContent = 'EXPIRED';
        clearSession();
        lockDesk('Kode akses telah kedaluwarsa.', false);
        return;
      }
      const h = Math.floor(diff / 3600000);
      const m = Math.floor((diff % 3600000) / 60000);
      portalExpiryEl.textContent = h + 'h ' + m + 'm';
    };
    tick();
    expiryTimer = setInterval(tick, 15000);
  }

  auth.onAuthStateChanged(function (user) {
    if (unsubAccess) { unsubAccess(); unsubAccess = null; }
    if (expiryTimer) { clearInterval(expiryTimer); expiryTimer = null; }

    if (!user) {
      portalUserEl.textContent = 'SESSION: LOCKED';
      portalExpiryEl.textContent = '—';
      return lockDesk('Sesi belum login. Masuk melalui portal untuk membuka Stock Desk.', false);
    }

    portalUserEl.textContent = (user.email || user.uid).slice(0, 22);
    const granted = readSession(ACCESS_FLAG_KEY) === 'true';
    const uidOk = readSession(ACCESS_UID_KEY) === user.uid;
    const code = (readSession(ACCESS_CODE_KEY) || '').trim().toUpperCase();

    if (!granted || !uidOk || !code) {
      return lockDesk('Kode akses belum terverifikasi untuk akun ini.', false);
    }

    unsubAccess = db.collection(COLLECTION_NAME)
      .where('recipientUid', 'in', [user.uid, 'ALL'])
      .onSnapshot(function (snap) {
        let matched = null;
        snap.forEach(function (doc) {
          const d = doc.data() || {};
          if (String(d.code || '').trim().toUpperCase() === code) matched = d;
        });

        if (!matched || matched.status === 'suspended' || matched.status === 'revoked' || matched.suspended === true || matched.active === false) {
          clearSession();
          return lockDesk('Akses tidak aktif atau di-suspend oleh admin.', false);
        }
        if (matched.expiresAtMs && Date.now() >= Number(matched.expiresAtMs)) {
          clearSession();
          return lockDesk('Kode akses sudah kedaluwarsa.', false);
        }

        if (matched.expiresAtMs) writeSession(ACCESS_EXPIRES_KEY, String(matched.expiresAtMs));
        startExpiryWatch(matched.expiresAtMs || 0);
        unlockDesk();
        if (!bootedDesk) {
          bootedDesk = true;
          global.analyzeStock(false);
        }
      }, function () {
        lockDesk('Gagal memverifikasi status kode di Firestore.', false);
      });
  });

  document.getElementById('portalLogoutBtn').addEventListener('click', function () {
    if (unsubAccess) { unsubAccess(); unsubAccess = null; }
    if (expiryTimer) { clearInterval(expiryTimer); expiryTimer = null; }
    clearSession();
    lockDesk('Sesi telah di-logout.', false);
    auth.signOut().finally(function () { window.location.href = '../index.html'; });
  });

  C.mountChips();
  C.renderWatchlist();
  lockDesk('Memverifikasi sesi portal...', false);
})(window);
