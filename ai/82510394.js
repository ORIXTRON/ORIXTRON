(function (global) {
    'use strict';

    var Q = global._m39;
    var state = {
        systemPrompt: '',
        messageHistory: [],
        isGenerating: false,
        resetConfirmTimeout: null,
        resetConfirmState: false
    };

    var chatContainer = document.getElementById('chat-container');
    var promptInput = document.getElementById('prompt');
    var sendBtn = document.getElementById('send-btn');
    var scrollBottomBtn = document.getElementById('scroll-bottom-btn');

    promptInput.addEventListener('input', function () {
        this.style.height = 'auto';
        this.style.height = Math.min(this.scrollHeight, 150) + 'px';
    });

    chatContainer.addEventListener('scroll', function () {
        var dist = chatContainer.scrollHeight - chatContainer.scrollTop - chatContainer.clientHeight;
        scrollBottomBtn.classList.toggle('visible', dist > 160);
    });

    global.scrollToBottom = function () {
        chatContainer.scrollTo({ top: chatContainer.scrollHeight, behavior: 'smooth' });
    };

    function smartTypewriter(element, html, callback) {
        element.innerHTML = '';
        var tokens = html.match(/(<[^>]+>|[^<\s]+|\s+)/g) || [];
        var idx = 0;
        var currentHtml = '';

        function step() {
            for (var b = 0; b < 4 && idx < tokens.length; b++, idx++) currentHtml += tokens[idx];
            element.innerHTML = currentHtml + '<span class="typewriter-cursor"></span>';
            chatContainer.scrollTop = chatContainer.scrollHeight;

            if (idx < tokens.length) setTimeout(step, 12);
            else { element.innerHTML = html; if (callback) callback(); }
        }
        step();
    }

    function appendMessage(role, text, withTypewriter, originalUserPrompt) {
        var welcomeEl = document.getElementById('empty-state-welcome');
        if (welcomeEl) welcomeEl.remove();

        var message = document.createElement('div');
        message.className = 'message ' + role;

        if (role === 'user') {
            var bubble = document.createElement('div');
            bubble.className = 'user-bubble';
            bubble.textContent = text;
            message.appendChild(bubble);
            chatContainer.appendChild(message);
        } else {
            var avatar = document.createElement('div');
            avatar.className = 'ai-avatar';
            avatar.textContent = 'M';

            var body = document.createElement('div');
            body.className = 'ai-body';

            var timeStr = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
            var headerLine = document.createElement('div');
            headerLine.className = 'ai-header-line';
            headerLine.innerHTML = 'MARGIN SAFETY CAPITAL <span class="time">' + timeStr + '</span>';

            var markdownDiv = document.createElement('div');
            markdownDiv.className = 'ai-markdown';
            var htmlContent = marked.parse(text || '');

            var toolbar = document.createElement('div');
            toolbar.className = 'ai-toolbar';

            var copyBtn = document.createElement('button');
            copyBtn.className = 'toolbar-btn';
            copyBtn.innerHTML = '<i class="fa-regular fa-copy"></i> Salin';
            copyBtn.onclick = function () {
                navigator.clipboard.writeText(text || '').then(function () {
                    copyBtn.innerHTML = '<i class="fa-solid fa-check"></i> Tersalin';
                    setTimeout(function () { copyBtn.innerHTML = '<i class="fa-regular fa-copy"></i> Salin'; }, 1800);
                });
            };
            toolbar.appendChild(copyBtn);

            if (originalUserPrompt) {
                var retryBtn = document.createElement('button');
                retryBtn.className = 'toolbar-btn';
                retryBtn.innerHTML = '<i class="fa-solid fa-rotate-right"></i> Ulangi';
                retryBtn.onclick = function () { promptInput.value = originalUserPrompt; global.sendMessage(); };
                toolbar.appendChild(retryBtn);
            }

            body.appendChild(headerLine);
            body.appendChild(markdownDiv);
            message.appendChild(avatar);
            message.appendChild(body);
            chatContainer.appendChild(message);

            if (withTypewriter) {
                smartTypewriter(markdownDiv, htmlContent, function () {
                    body.appendChild(toolbar);
                    global.scrollToBottom();
                });
            } else {
                markdownDiv.innerHTML = htmlContent;
                body.appendChild(toolbar);
            }
        }
        setTimeout(global.scrollToBottom, 30);
    }

    function showWelcomeMessage(identity, ttlLine) {
        chatContainer.innerHTML = '';
        var welcome = document.createElement('div');
        welcome.className = 'empty-state-welcome';
        welcome.id = 'empty-state-welcome';
        welcome.innerHTML = '<div class="hero-mark">M</div><h2 class="hero-title">Margin Safety Capital</h2><p class="hero-subtitle">' + (identity || 'Restricted Session') + (ttlLine || '') + '</p>';
        chatContainer.appendChild(welcome);
    }

    function showLoading() {
        var message = document.createElement('div');
        message.className = 'message ai';
        message.id = 'loading-msg';
        message.innerHTML = '<div class="ai-avatar">M</div><div class="ai-body"><div class="ai-header-line">MARGIN SAFETY CAPITAL</div><div class="thinking-row"><div class="pulse-dots"><span></span><span></span><span></span></div><span>Analisis Multi-TF</span></div></div>';
        chatContainer.appendChild(message);
        global.scrollToBottom();
    }

    function removeLoading() {
        var loader = document.getElementById('loading-msg');
        if (loader) loader.remove();
    }

    function toggleInput(enable) {
        var A = global._m56;
        if (!A || !A.isReady()) {
            if (A) A.updateSessionUI();
            return;
        }
        promptInput.disabled = !enable;
        sendBtn.disabled = !enable;
        if (enable) promptInput.focus();
    }

    function clearChat() {
        state.messageHistory = state.systemPrompt ? [{ role: 'system', content: state.systemPrompt }] : [];
        if (global._m56) global._m56.refreshWelcome();
    }

    global.handleReset = function () {
        var A = global._m56;
        if (!A || !A.isReady()) {
            global.showAuthLockAlert();
            return;
        }
        var btn = document.getElementById('reset-btn');
        var text = document.getElementById('reset-text');
        if (!state.resetConfirmState) {
            state.resetConfirmState = true;
            btn.classList.add('confirming');
            text.textContent = 'Yakin';
            state.resetConfirmTimeout = setTimeout(function () {
                state.resetConfirmState = false;
                btn.classList.remove('confirming');
                text.textContent = 'Reset';
            }, 3000);
        } else {
            clearTimeout(state.resetConfirmTimeout);
            state.resetConfirmState = false;
            btn.classList.remove('confirming');
            text.textContent = 'Reset';
            clearChat();
        }
    };

    global.sendMessage = async function () {
        var A = global._m56;
        if (!A || !A.isReady()) {
            global.showAuthLockAlert();
            return;
        }
        if (A.isExpired()) {
            A.expireAccessSession();
            return;
        }
        var text = promptInput.value.trim();
        if (!text || state.isGenerating) return;

        appendMessage('user', text);
        promptInput.value = '';
        promptInput.style.height = 'auto';
        state.isGenerating = true;
        toggleInput(false);
        showLoading();

        var quantReports = [];
        var isCryptoAsk = /(crypto|koin|coin|btc|eth|sol|bnb|xrp|sui|link|signal|sinyal|beli|buy|long|short|screener|binance|m1|m2|m3|m5|m15|m30|m45|h1|h2|h4|d1)/i.test(text);

        try {
            if (isCryptoAsk) {
                var requested = Q.pairs(text);
                var pairs = requested.length ? requested : ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'];
                var found = await Promise.all(pairs.map(function (p) {
                    return Q.run(p).catch(function () { return null; });
                }));
                quantReports = found.filter(Boolean).sort(function (a, b) {
                    return Math.abs(b.compositeScore) - Math.abs(a.compositeScore);
                });
            }

            var headers = { 'Content-Type': 'application/json' };
            var user = A.getUser();
            if (user) {
                try {
                    var token = await user.getIdToken();
                    if (token) headers.Authorization = 'Bearer ' + token;
                } catch (_) {}
            }

            var contextNote = quantReports.length
                ? '\n\n[BINANCE_QUANT_MULTITF]\n' + JSON.stringify(quantReports) + '\nInstruksi: Berikan rekomendasi koin terbaik untuk dibeli/dipantau, ringkas alignment M1..D1, Entry, SL, TP1, TP2, TP3, R:R, dan risiko.'
                : '';

            var currentMessages = state.messageHistory.concat([{ role: 'user', content: text + contextNote }]);
            var response = await fetch('/api/chat', {
                method: 'POST',
                headers: headers,
                body: JSON.stringify({ messages: currentMessages })
            });
            var data = await response.json();
            removeLoading();

            var aiResponse = (data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || (data && data.reply) || '';
            if (data && data.error && !aiResponse) {
                appendMessage('ai', '⚠️ ' + (data.error.message || data.error), false, text);
            } else {
                var fallbackTables = quantReports.map(function (q) { return Q.md(q); }).join('\n\n');
                if (!aiResponse && fallbackTables) aiResponse = fallbackTables;
                else if (fallbackTables && aiResponse.indexOf('Quant Multi-TF') === -1) aiResponse = fallbackTables + '\n\n' + aiResponse;
                appendMessage('ai', aiResponse, true, text);
                state.messageHistory.push({ role: 'user', content: text });
                state.messageHistory.push({ role: 'assistant', content: aiResponse });
            }
        } catch (_) {
            removeLoading();
            if (quantReports.length) {
                var fallbackReply = quantReports.map(function (q) { return Q.md(q); }).join('\n\n');
                appendMessage('ai', fallbackReply, true, text);
            } else {
                appendMessage('ai', '⚠️ Koneksi ke server terputus.', false, text);
            }
        } finally {
            state.isGenerating = false;
            toggleInput(true);
        }
    };

    promptInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            global.sendMessage();
        }
    });

    global._m82 = {
        state: state,
        welcome: showWelcomeMessage,
        setPrompt: function (prompt) {
            state.systemPrompt = prompt || '';
            state.messageHistory = state.systemPrompt ? [{ role: 'system', content: state.systemPrompt }] : [];
        },
        reset: function () {
            state.messageHistory = state.systemPrompt ? [{ role: 'system', content: state.systemPrompt }] : [];
        }
    };
})(window);
