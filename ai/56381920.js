(function (global) {
    'use strict';

    var firebaseConfig = {
        apiKey: 'AIzaSyAXOUTVqMsg8Hr2VvS3pLlJurlCNSCjTUw',
        authDomain: 'webid-fda32.firebaseapp.com',
        databaseURL: 'https://webid-fda32-default-rtdb.firebaseio.com',
        projectId: 'webid-fda32',
        storageBucket: 'webid-fda32.firebasestorage.app',
        messagingSenderId: '734292003802',
        appId: '1:734292003802:web:cacccdaa24824004be0ee3',
        measurementId: 'G-W21TCL66NK'
    };

    var COLLECTION_NAME = 'access_messages';
    var SESSION_GRANT_KEY = 'msc_access_granted';
    var SESSION_UID_KEY = 'msc_verified_uid';
    var SESSION_PREVIEW_KEY = 'msc_portal_preview';
    var SESSION_EXPIRES_KEY = 'msc_access_expires_at';
    var SESSION_DURATION_KEY = 'msc_access_duration_key';

    var ACCESS_DURATIONS = {
        '1h':  { label: '1 Jam',   ms: 1 * 60 * 60 * 1000 },
        '3h':  { label: '3 Jam',   ms: 3 * 60 * 60 * 1000 },
        '4h':  { label: '4 Jam',   ms: 4 * 60 * 60 * 1000 },
        '10h': { label: '10 Jam',  ms: 10 * 60 * 60 * 1000 },
        '1d':  { label: '1 Hari',  ms: 24 * 60 * 60 * 1000 },
        '7d':  { label: '7 Hari',  ms: 7 * 24 * 60 * 60 * 1000 },
        '30d': { label: '1 Bulan', ms: 30 * 24 * 60 * 60 * 1000 }
    };

    var app = firebase.apps.length ? firebase.app() : firebase.initializeApp(firebaseConfig);
    var db = firebase.database(app);
    var auth = firebase.auth(app);
    var firestore = firebase.firestore(app);
    var googleProvider = new firebase.auth.GoogleAuthProvider();
    googleProvider.setCustomParameters({ prompt: 'select_account' });

    var currentUser = null;
    var authInitialized = false;
    var sessionAuthorized = false;
    var activeExpiresAtMs = null;
    var activeDurationKey = null;
    var serverTimeOffsetMs = 0;
    var expiryTimerId = null;

    var gateOverlay = document.getElementById('gateOverlay');
    var gateMessage = document.getElementById('gateMessage');
    var promptInput = document.getElementById('prompt');
    var sendBtn = document.getElementById('send-btn');
    var ttlBadge = document.getElementById('access-ttl-badge');
    var ttlText = document.getElementById('access-ttl-text');

    function readSession(key) { try { return window.sessionStorage.getItem(key); } catch (_) { return null; } }
    function writeSession(key, val) {
        try {
            if (val === null) window.sessionStorage.removeItem(key);
            else window.sessionStorage.setItem(key, val);
        } catch (_) {}
    }
    function clearSession() {
        writeSession(SESSION_GRANT_KEY, null);
        writeSession(SESSION_UID_KEY, null);
        writeSession(SESSION_PREVIEW_KEY, null);
        writeSession(SESSION_EXPIRES_KEY, null);
        writeSession(SESSION_DURATION_KEY, null);
        activeExpiresAtMs = null;
        activeDurationKey = null;
        renderExpiryBadge();
    }

    function nowServerMs() { return Date.now() + serverTimeOffsetMs; }
    function toMs(val) {
        if (!val) return null;
        if (typeof val === 'number') return val;
        if (typeof val.toMillis === 'function') return val.toMillis();
        if (typeof val.seconds === 'number') return val.seconds * 1000;
        var parsed = Date.parse(val);
        return isNaN(parsed) ? null : parsed;
    }

    function formatRemaining(expiresAtMs) {
        var diff = expiresAtMs - nowServerMs();
        if (diff <= 0) return 'Expired';
        var totalSec = Math.floor(diff / 1000);
        var days = Math.floor(totalSec / 86400);
        var hours = Math.floor((totalSec % 86400) / 3600);
        var mins = Math.floor((totalSec % 3600) / 60);
        var secs = totalSec % 60;
        if (days > 0) return days + 'h ' + hours + 'j';
        if (hours > 0) return hours + 'j ' + mins + 'm';
        if (mins > 0) return mins + 'm ' + secs + 'd';
        return secs + 'd';
    }

    function setAccessExpiry(expiresAtMs, durationKey) {
        var parsed = toMs(expiresAtMs);
        if (!parsed) return;
        activeExpiresAtMs = parsed;
        activeDurationKey = durationKey || activeDurationKey || null;
        writeSession(SESSION_EXPIRES_KEY, String(parsed));
        if (activeDurationKey) writeSession(SESSION_DURATION_KEY, activeDurationKey);
        renderExpiryBadge();
    }

    function renderExpiryBadge() {
        if (!activeExpiresAtMs || (!currentUser && !sessionAuthorized)) {
            ttlBadge.className = 'ttl-badge';
            ttlText.textContent = '--';
            return;
        }
        var diff = activeExpiresAtMs - nowServerMs();
        var label = activeDurationKey && ACCESS_DURATIONS[activeDurationKey]
            ? ACCESS_DURATIONS[activeDurationKey].label + ' · '
            : '';
        if (diff <= 0) {
            ttlBadge.className = 'ttl-badge active expired';
            ttlText.textContent = 'Expired';
            return;
        }
        ttlBadge.className = diff <= 15 * 60 * 1000 ? 'ttl-badge active warning' : 'ttl-badge active';
        ttlText.textContent = label + formatRemaining(activeExpiresAtMs);
    }

    function isExpired() {
        return activeExpiresAtMs ? nowServerMs() >= activeExpiresAtMs : false;
    }

    function isReady() {
        return Boolean((currentUser || sessionAuthorized) && !isExpired());
    }

    function refreshWelcome() {
        if (!global._m82) return;
        var identity = currentUser ? (currentUser.email || 'Active Session') : (sessionAuthorized ? 'Preview Session' : 'Restricted Session');
        var ttlLine = activeExpiresAtMs ? ' · Sisa ' + formatRemaining(activeExpiresAtMs) : '';
        global._m82.welcome(identity, ttlLine);
    }

    function expireAccessSession() {
        clearSession();
        showGate('Masa aktif kode akses telah berakhir. Minta atau redeem ulang kode akses di Portal.');
        refreshWelcome();
    }

    function startExpiryWatcher() {
        if (expiryTimerId) clearInterval(expiryTimerId);
        expiryTimerId = setInterval(function () {
            renderExpiryBadge();
            if (activeExpiresAtMs && (currentUser || sessionAuthorized) && nowServerMs() >= activeExpiresAtMs) {
                expireAccessSession();
            }
        }, 1000);
    }

    db.ref('.info/serverTimeOffset').on('value', function (snap) {
        var offset = snap.val();
        if (typeof offset === 'number' && !isNaN(offset)) {
            serverTimeOffsetMs = offset;
            renderExpiryBadge();
        }
    }, function () {});

    function updateSessionUI() {
        var composerBox = document.getElementById('composer-box');
        var sendBtnIcon = document.getElementById('send-btn-icon');
        var expired = isExpired();
        var ready = isReady();

        if (!ready) {
            composerBox.classList.add('locked-state');
            promptInput.disabled = true;
            promptInput.placeholder = expired ? 'Kode akses expired. Redeem ulang di Portal...' : 'Masuk untuk memulai sesi...';
            sendBtn.disabled = false;
            sendBtn.classList.add('auth-lock-btn');
            sendBtnIcon.className = 'fa-solid fa-lock';
            return;
        }

        composerBox.classList.remove('locked-state');
        sendBtn.classList.remove('auth-lock-btn');
        sendBtnIcon.className = 'fa-solid fa-arrow-up';
        if (!global._m82 || !global._m82.state.isGenerating) {
            promptInput.disabled = false;
            sendBtn.disabled = false;
            promptInput.placeholder = 'Tanya koin, screener, atau signal Binance (M1–D1)...';
        }
    }

    function showGate(msg) {
        sessionAuthorized = false;
        gateMessage.textContent = msg || 'Sesi belum terverifikasi. Masuk melalui halaman akses utama.';
        gateOverlay.classList.add('active');
        updateSessionUI();
    }

    function hideGate() {
        sessionAuthorized = true;
        gateOverlay.classList.remove('active');
        renderExpiryBadge();
        updateSessionUI();
    }

    global.showAuthLockAlert = function () {
        if (isExpired()) { expireAccessSession(); return; }
        document.getElementById('auth-lock-modal').classList.add('open');
    };
    global.closeAuthModal = function () {
        document.getElementById('auth-lock-modal').classList.remove('open');
    };
    global.closeAuthModalOnBackdrop = function (e) {
        if (e.target.id === 'auth-lock-modal') global.closeAuthModal();
    };
    global.handleLockedComposerClick = function () {
        if (!currentUser && !sessionAuthorized) global.showAuthLockAlert();
    };
    global.handleSendClick = function (e) {
        if (e) e.stopPropagation();
        if (!currentUser && !sessionAuthorized) { global.showAuthLockAlert(); return; }
        global.sendMessage();
    };

    global.loginWithGoogle = async function () {
        try {
            var cred = await auth.signInWithPopup(googleProvider);
            global.closeAuthModal();
            syncAuthGate(cred && cred.user ? cred.user : auth.currentUser);
        } catch (error) {
            if (error.code !== 'auth/popup-closed-by-user') {
                alert('Login gagal: ' + error.message);
            }
        }
    };

    global.logoutUser = async function () {
        clearSession();
        try {
            await auth.signOut();
            global.closeProfileDropdown();
            if (global._m82) global._m82.reset();
        } catch (error) {
            console.error('Logout error:', error);
        }
        window.location.replace('/index.html');
    };

    global.closeProfileDropdown = function () {
        var dropdown = document.getElementById('profile-dropdown');
        if (dropdown) dropdown.classList.remove('active');
    };
    global.toggleProfileDropdown = function (e) {
        e.stopPropagation();
        var dropdown = document.getElementById('profile-dropdown');
        if (dropdown) dropdown.classList.toggle('active');
    };

    document.addEventListener('click', function (e) {
        var wrapper = document.querySelector('.user-profile-wrapper');
        if (wrapper && !wrapper.contains(e.target)) global.closeProfileDropdown();
    });

    async function verifyUserAccessExpiry(user) {
        var cachedExp = toMs(readSession(SESSION_EXPIRES_KEY));
        var cachedDur = readSession(SESSION_DURATION_KEY);
        if (cachedExp) setAccessExpiry(cachedExp, cachedDur);

        var rtdbSnap = await db.ref('users/' + user.uid + '/access').get().catch(function () { return null; });
        if (rtdbSnap && rtdbSnap.exists()) {
            var rt = rtdbSnap.val() || {};
            var rtExp = toMs(rt.expiresAt || rt.expiresAtMs);
            if (rtExp) {
                setAccessExpiry(rtExp, rt.durationKey);
                if (nowServerMs() >= rtExp) return { valid: false, reason: 'Masa aktif kode akses telah berakhir.' };
                return { valid: true };
            }
        }

        var msgSnap = await firestore.collection(COLLECTION_NAME)
            .where('recipientUid', 'in', [user.uid, 'ALL'])
            .limit(10)
            .get();

        var bestExp = null;
        var bestDur = null;
        msgSnap.forEach(function (doc) {
            var d = doc.data() || {};
            var exp = toMs(d.expiresAt || d.expiresAtMs);
            if (exp && (!bestExp || exp > bestExp)) {
                bestExp = exp;
                bestDur = d.durationKey || null;
            }
        });

        if (bestExp) {
            setAccessExpiry(bestExp, bestDur);
            if (nowServerMs() >= bestExp) return { valid: false, reason: 'Masa aktif kode akses telah berakhir.' };
            return { valid: true };
        }

        if (cachedExp) {
            if (nowServerMs() >= cachedExp) return { valid: false, reason: 'Masa aktif kode akses telah berakhir.' };
            return { valid: true };
        }

        return { valid: !msgSnap.empty, reason: 'Belum ada kode akses aktif yang terikat ke akun ini.' };
    }

    function renderAuthUI() {
        var authSection = document.getElementById('auth-section');
        authSection.innerHTML = '';
        if (currentUser) {
            var name = currentUser.displayName || (currentUser.email ? currentUser.email.split('@')[0] : 'Member');
            var email = currentUser.email || '';
            authSection.innerHTML = '<div class="user-profile-wrapper"><button class="user-avatar-btn" onclick="toggleProfileDropdown(event)" title="' + name + '"><div class="fallback-initial">M</div></button><div class="profile-dropdown" id="profile-dropdown"><div class="dropdown-header"><div class="dropdown-name">' + name + '</div><div class="dropdown-email">' + email + '</div></div><button class="dropdown-item danger" onclick="logoutUser()"><i class="fa-solid fa-right-from-bracket"></i><span>Logout</span></button></div></div>';
        } else {
            authSection.innerHTML = '<button class="btn-google-login" onclick="loginWithGoogle()"><svg viewBox="0 0 24 24"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/></svg><span>Login</span></button>';
        }
    }

    function syncAuthGate(user) {
        var prevUser = currentUser;
        currentUser = user;
        authInitialized = true;
        renderAuthUI();

        var granted = readSession(SESSION_GRANT_KEY) === 'true';
        var verifiedUid = readSession(SESSION_UID_KEY);
        var cachedExp = toMs(readSession(SESSION_EXPIRES_KEY));
        var cachedDur = readSession(SESSION_DURATION_KEY);

        if (cachedExp) setAccessExpiry(cachedExp, cachedDur);

        if (!user) {
            if (granted && cachedExp && nowServerMs() >= cachedExp) {
                expireAccessSession();
                return;
            }
            if (granted) hideGate();
            else showGate('Sesi belum terverifikasi. Masuk melalui halaman akses utama.');
            refreshWelcome();
            return;
        }

        if (granted && verifiedUid === user.uid && cachedExp && nowServerMs() < cachedExp) {
            hideGate();
        }

        verifyUserAccessExpiry(user)
            .then(function (check) {
                if (!check.valid) {
                    clearSession();
                    showGate(check.reason || 'Masa aktif kode akses tidak valid atau sudah berakhir.');
                    refreshWelcome();
                    return;
                }
                writeSession(SESSION_GRANT_KEY, 'true');
                writeSession(SESSION_UID_KEY, user.uid);
                writeSession(SESSION_PREVIEW_KEY, null);
                hideGate();
                db.ref('users/' + user.uid + '/profile').set({
                    name: user.displayName || 'Member',
                    email: user.email || '',
                    photo: user.photoURL || '',
                    lastSeen: firebase.database.ServerValue.TIMESTAMP
                }).catch(function () {});
                if (!prevUser) refreshWelcome();
            })
            .catch(function () {
                if (cachedExp && nowServerMs() >= cachedExp) {
                    expireAccessSession();
                    return;
                }
                if (!granted) showGate('Tidak dapat memverifikasi izin akses ke server.');
                else {
                    hideGate();
                    if (!prevUser) refreshWelcome();
                }
            });
    }

    auth.onAuthStateChanged(syncAuthGate);
    window.addEventListener('pageshow', function (e) {
        if (e.persisted) syncAuthGate(auth.currentUser);
    });

    (function bootSequence() {
        var barFill = document.getElementById('splash-bar-fill');
        var typingEl = document.getElementById('typing-text');
        startExpiryWatcher();
        setTimeout(function () { barFill.style.width = '45%'; typingEl.textContent = 'Memverifikasi Sesi'; }, 220);
        setTimeout(function () { barFill.style.width = '88%'; typingEl.textContent = 'Menyiapkan Desk'; }, 560);
        setTimeout(function () {
            barFill.style.width = '100%';
            document.getElementById('splash').classList.add('hidden');
            document.body.classList.add('loaded');
            renderAuthUI();
            updateSessionUI();
            if (!authInitialized) refreshWelcome();
            setTimeout(function () {
                var splash = document.getElementById('splash');
                if (splash) splash.remove();
            }, 500);
        }, 950);
    })();

    window.addEventListener('load', function () {
        var promptRef = db.ref('config/system_prompt');
        promptRef.on('value', function (snapshot) {
            if (global._m82) global._m82.setPrompt(snapshot.val() || '');
        }, function () {});
    });

    global._m56 = {
        getUser: function () { return currentUser; },
        isReady: isReady,
        isExpired: isExpired,
        expireAccessSession: expireAccessSession,
        updateSessionUI: updateSessionUI,
        refreshWelcome: refreshWelcome
    };
})(window);
