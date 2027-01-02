import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { TRANSLATIONS } from './translations.js';

const GAME_VERSION = '7.0.63';
const SAVE_KEY = "neuralEvoSave";
const ENABLE_HTML_PROTECTION = true; // <--- TRUE / FALSE (Включить / Выключить защиту)
const SUPABASE_URL = 'https://kbkmueilgjmintuwkfzv.supabase.co';
const SUPABASE_KEY = 'sb_publishable_udGOtMD_z1cu44xJvg9wLQ_0LtfzdOS';
// Единственный каталог типов наград игры. При добавлении нового типа он автоматически
// синхронизируется с Supabase и появляется в админке для промокодов и подарков.
const GAME_REWARD_CATALOG = [
    { reward_key: 'points', label: 'Очки', icon: '🧠' },
    { reward_key: 'stars', label: 'Звёзды', icon: '⭐' },
    { reward_key: 'data_crystals', label: 'Data Crystals', icon: '🔷' }
];
let supabaseClient = null;
// Global state: applyTheme() runs before the window load handler.
let activeAbuseEffects = [];

let globalEventMultiplier = 1, saleData = { active: false, discount_percent: 0 }, rouletteCost = 250, autoclickerRateBonus = 0, customTheme = "normal", weatherData = { active: false, type: "none" }, phrasesData = { sleep: "😴 Спишь?", combo: "🔥 x2 КОМБО!", crit: "💥 КРИТИЧЕСКИЙ КЛИК! x10!" }, tickerData = { active: false, text: "" }, starsData = { chance: 0.0001, amount: 3 }, reloadTimeMinutes = 3;

let globalBoost = { active: false, type: 'points', multiplier: 1, text: '' };
let snowGameEnabled = false;
let anniversaryEnabled = false;

let currentLang = 'ru';
try { currentLang = localStorage.getItem('gameLang') || 'ru'; }
catch (storageInitError) { console.warn('[SAVE] LocalStorage недоступен при запуске:', storageInitError); }
function t(key) { return (TRANSLATIONS[currentLang] && TRANSLATIONS[currentLang][key]) || TRANSLATIONS.ru[key] || key; }

// ===== ЗАЩИТА ОТ HTML (XSS) =====
function escapeHTML(str) {
    if (!str) return '';
    if (!ENABLE_HTML_PROTECTION) return String(str); // Если защита выключена, возвращаем как есть
    return String(str).replace(/[&<>'"]/g, 
        tag => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            "'": '&#39;',
            '"': '&quot;'
        }[tag] || tag)
    );
}

function formatNumber(num) {
    if (num >= 1e21) return (num / 1e21).toFixed(2) + 'Sx'; if (num >= 1e18) return (num / 1e18).toFixed(2) + 'Qi'; if (num >= 1e15) return (num / 1e15).toFixed(2) + 'Qa'; if (num >= 1e12) return (num / 1e12).toFixed(2) + 'T'; if (num >= 1e9) return (num / 1e9).toFixed(2) + 'B'; if (num >= 1e6) return (num / 1e6).toFixed(2) + 'M'; if (num >= 1e3) return (num / 1e3).toFixed(2) + 'K'; return Math.floor(num).toString();
}

function applyTranslations() {
    document.querySelectorAll('[data-i18n]').forEach(el => { el.innerText = t(el.dataset.i18n); });
    document.querySelectorAll('[data-i18n-placeholder]').forEach(el => { el.placeholder = t(el.dataset.i18nPlaceholder); });
    document.querySelectorAll('[data-i18n-title]').forEach(el => { el.title = t(el.dataset.i18nTitle); });
    document.querySelectorAll('[data-i18n-aria-label]').forEach(el => { el.setAttribute('aria-label', t(el.dataset.i18nAriaLabel)); });
    const r1 = document.getElementById('robotText1'); if (r1) r1.innerHTML = t('robot1'); const r2 = document.getElementById('robotText2'); if (r2) r2.innerHTML = t('robot2'); const tt = document.getElementById('tutorialText'); if (tt) tt.innerHTML = t('tutorial_text');
    if (typeof updateBoostUI === 'function') updateBoostUI(); if (typeof applyTheme === 'function') applyTheme(); if (typeof updateAutoClickerUI === 'function') updateAutoClickerUI();
    document.querySelectorAll('.lang-btn').forEach(btn => btn.classList.toggle('active', btn.dataset.lang === currentLang));
    document.querySelectorAll('#setLangRu, #setLangEn').forEach(btn => { const isRu = btn.id === 'setLangRu'; btn.classList.toggle('active', (isRu && currentLang === 'ru') || (!isRu && currentLang === 'en')); });
}

function setLanguage(lang) { if (lang !== 'ru' && lang !== 'en') return; currentLang = lang; localStorage.setItem('gameLang', lang); applyTranslations(); showToast(lang === 'ru' ? "✅ Язык: Русский" : "✅ Language: English"); }

const FACTS = { ru: ["Первый перцептрон создан в 1958 году.", "ChatGPT обучался на 570 ГБ текста.", "Мозг содержит около 86 млрд нейронов."], en: ["First perceptron created in 1958.", "ChatGPT trained on 570 GB of text.", "Brain has about 86 billion neurons."] };
function getFactOfDay() { const now = new Date(); const dayOfYear = Math.floor((now - new Date(now.getFullYear(), 0, 0)) / 86400000); return FACTS[currentLang][dayOfYear % FACTS[currentLang].length]; }
function checkDailyFact() { const today = new Date().toISOString().slice(0, 10); if (localStorage.getItem('factShownDate') !== today) { localStorage.setItem('factShownDate', today); const factText = document.getElementById('factText'); if (factText) factText.innerText = getFactOfDay(); setTimeout(() => document.getElementById('factOverlay')?.classList.add('show'), 2500); } }

// Бета-версия не удаляет сохранение при смене номера сборки.
try { localStorage.setItem('gameVersion', GAME_VERSION); } catch (e) { console.warn('[SAVE] Не удалось записать gameVersion:', e); }

function isHalloween() { if (customTheme === 'halloween') return true; if (customTheme !== 'normal' && customTheme !== '') return false; const n = new Date(); return n.getMonth() === 9 && n.getDate() >= 5 && n.getDate() <= 31; }
function isHackerMode() { const n = Date.now(); return n >= new Date(2026, 8, 29).getTime() && n <= new Date(2026, 9, 5).getTime(); }
function isBirthday() { return anniversaryEnabled; }
function isMarch8() { const n = new Date(); return n.getMonth() === 2 && n.getDate() === 8; }

function applyTheme() {
    const body = document.body; const brain = document.getElementById('clickableObject'); const brainEmoji = document.getElementById('brainEmoji'); const starLabel = document.getElementById('starLabel'); const sleepMsg = document.getElementById('sleepMsg'); const reloadTimer = document.getElementById('reloadTimer'); const title = document.getElementById('gameTitle'); const partyHat = document.getElementById('partyHat'); const flowerDecor = document.getElementById('flowerDecor'); const brainSpeech = document.getElementById('brainSpeech');
    body.classList.remove('bg-halloween', 'bg-newyear', 'bg-hacker', 'bg-birthday', 'bg-march8', 'bg-snow-game'); body.classList.remove('bg-early-autumn', 'bg-golden', 'bg-rainy', 'bg-late', 'bg-forest', 'bg-park', 'bg-mountains', 'bg-village'); if (brain) brain.classList.remove('halloween-brain', 'newyear-brain', 'birthday-brain', 'march8-brain', 'snow-game-brain');
    const oldHat = brain ? brain.querySelector('.santa-hat, .snow-game-hat, .anniversary-brain-hat') : null; if (oldHat) oldHat.remove();
    document.getElementById('anniversaryCakeLayer')?.remove(); if (partyHat) partyHat.style.display = 'none'; if (flowerDecor) flowerDecor.style.display = 'none'; if (brainSpeech) brainSpeech.style.display = 'none';
    if (snowGameEnabled && !isBirthday()) { body.classList.add('bg-snow-game'); if (brain) { brain.classList.add('snow-game-brain'); const hat = document.createElement('img'); hat.className = 'snow-game-hat'; hat.src = './assets/brainornament/newyarsbrainhat.png'; hat.alt = ''; hat.draggable = false; if (brainEmoji) brainEmoji.appendChild(hat); } if (starLabel) starLabel.innerHTML = '❄️ <span id="stars">' + (window.__stars || 0) + '</span>'; }
    else if (isBirthday()) { body.classList.add('bg-birthday'); if (brain) brain.classList.add('birthday-brain'); if (brainEmoji) { const hat = document.createElement('img'); hat.className = 'anniversary-brain-hat'; hat.src = './assets/brainornament/brainhat.png'; hat.alt = ''; hat.draggable = false; brainEmoji.appendChild(hat); } const cakeLayer = document.createElement('div'); cakeLayer.id = 'anniversaryCakeLayer'; cakeLayer.setAttribute('aria-hidden', 'true'); cakeLayer.innerHTML = Array.from({length: 14}, (_, i) => `<span style="--i:${i};--x:${(i*37)%100};--delay:${(i%7)*-1.7}s;--duration:${8+(i%5)*2}s">🎂</span>`).join(''); body.appendChild(cakeLayer); if (partyHat) partyHat.style.display = 'none'; if (starLabel) starLabel.innerHTML = '⭐ <span id="stars">' + (window.__stars || 0) + '</span>'; }
    else if (isMarch8()) { body.classList.add('bg-march8'); if (brain) brain.classList.add('march8-brain'); if (flowerDecor) flowerDecor.style.display = 'block'; if (brainSpeech) brainSpeech.style.display = 'block'; if (starLabel) starLabel.innerHTML = '⭐ <span id="stars">' + (window.__stars || 0) + '</span>'; }
    else if (isHalloween()) { body.classList.add('bg-halloween'); if (brain) brain.classList.add('halloween-brain'); if (starLabel) starLabel.innerHTML = '🍬 <span id="stars">' + (window.__stars || 0) + '</span>'; }
    else if (isHackerMode()) { body.classList.add('bg-hacker'); if (starLabel) starLabel.innerHTML = '⭐ <span id="stars">' + (window.__stars || 0) + '</span>'; }
    else { const savedBg = localStorage.getItem('selectedBg') || 'early_autumn'; const bgThemes = { early_autumn: "bg-early-autumn", golden: "bg-golden", rainy: "bg-rainy", late: "bg-late", forest: "bg-forest", park: "bg-park", mountains: "bg-mountains", village: "bg-village" }; body.classList.add(bgThemes[savedBg] || 'bg-early-autumn'); if (starLabel) starLabel.innerHTML = '⭐ <span id="stars">' + (window.__stars || 0) + '</span>'; }
    if (sleepMsg) sleepMsg.innerText = phrasesData.sleep || t('sleep'); if (reloadTimer) reloadTimer.innerHTML = t('reload') + ' <span id="reloadCountdown">5:00</span>'; if (title) title.innerText = t('title'); if (typeof applySkin === 'function') applySkin();
    if (activeAbuseEffects.includes('rainbow')) body.classList.add('bg-rainbow'); else body.classList.remove('bg-rainbow');
}

const GAME_STYLES = ['normal', 'cosmic', 'neural'];
const GAME_STYLE_LABELS = { normal: 'Обычный', cosmic: 'Космический', neural: 'Нейросетевой' };
function applyGameStyle(style, save = true) {
    const selected = GAME_STYLES.includes(style) ? style : 'normal';
    document.body.classList.remove('style-normal', 'style-cosmic', 'style-neural');
    document.body.classList.add('style-' + selected);
    if (save) localStorage.setItem('gameVisualStyle', selected);
    const button = document.getElementById('styleSwitchBtn');
    if (button) button.textContent = GAME_STYLE_LABELS[selected] + '  ↻';
    document.querySelectorAll('.shop-orb-btn').forEach(el => el.setAttribute('aria-label', 'Магазин нейросетей — ' + GAME_STYLE_LABELS[selected]));
}
function cycleGameStyle() {
    const current = localStorage.getItem('gameVisualStyle') || 'normal';
    const next = GAME_STYLES[(GAME_STYLES.indexOf(current) + 1) % GAME_STYLES.length];
    applyGameStyle(next);
    showToast('🎨 Стиль: ' + GAME_STYLE_LABELS[next]);
}
function applyButtonColor(color) { document.body.classList.remove('btn-blue', 'btn-green', 'btn-red', 'btn-purple', 'btn-gold', 'btn-cyan', 'btn-pink'); if (color && color !== 'blue') document.body.classList.add('btn-' + color); localStorage.setItem('btnColor', color || 'blue'); document.querySelectorAll('.color-btn').forEach(btn => btn.classList.toggle('active', btn.dataset.color === (color || 'blue'))); }

// ===== ОСНОВНАЯ ЛОГИКА =====
window.addEventListener('load', async () => {
    try { supabaseClient = createClient(SUPABASE_URL, SUPABASE_KEY); } catch(e) { console.log('Ошибка Supabase:', e); }
    // Anonymous Supabase Auth gives this browser a server-verified identity for protected writes.
    window.authUserId = null;
    if (supabaseClient) {
        try {
            const authTask = (async () => {
                let { data: sessionData, error: sessionError } = await supabaseClient.auth.getSession();
                if (sessionError) throw sessionError;
                if (!sessionData.session) {
                    const signed = await supabaseClient.auth.signInAnonymously();
                    if (signed.error) throw signed.error;
                    sessionData = { session: signed.data.session };
                }
                return sessionData.session?.user?.id || null;
            })();
            const authTimeout = new Promise((_, reject) =>
                setTimeout(() => reject(new Error('Supabase Auth timeout')), 5000)
            );
            window.authUserId = await Promise.race([authTask, authTimeout]);
            if (!window.authUserId) throw new Error('Supabase Auth user ID is missing');
            console.log('[AUTH] Anonymous session ready:', window.authUserId);
            try { await callGameAdmin({ action: 'sync_reward_catalog', rewards: GAME_REWARD_CATALOG }); }
            catch (catalogError) { console.warn('[REWARDS] Не удалось синхронизировать каталог наград:', catalogError); }
        } catch (authError) {
            console.error('[AUTH] Anonymous sign-in failed or timed out:', authError);
            window.authUserId = null;
            showToast('⚠️ Онлайн-сессия недоступна. Игра продолжит запуск без части онлайн-функций.');
        }
    }

    // Глобальный сетевой шлюз. При выключенном онлайн-режиме разрешаем только чтение
    // системных настроек, чтобы игра могла узнать текущую версию и состояние переключателя.
    if (supabaseClient && !supabaseClient.__onlineGateInstalled) {
        const originalFrom = supabaseClient.from.bind(supabaseClient);
        const originalRpc = supabaseClient.rpc.bind(supabaseClient);
        const originalChannel = supabaseClient.channel.bind(supabaseClient);
        const allowedOfflineTables = new Set(['game_settings', 'admin_settings']);
        const offlineQuery = () => {
            const result = { data: null, error: { message: 'Онлайн-функции временно отключены.' }, count: null };
            const query = {};
            ['select','insert','upsert','update','delete','eq','neq','gt','gte','lt','lte','like','ilike','is','in','or','order','limit','range','match','filter','single','maybeSingle','throwOnError'].forEach(method => {
                query[method] = () => query;
            });
            query.then = (resolve, reject) => Promise.resolve(result).then(resolve, reject);
            query.catch = reject => Promise.resolve(result).catch(reject);
            query.finally = callback => Promise.resolve(result).finally(callback);
            return query;
        };
        supabaseClient.from = table => (
            window.ONLINE_FEATURES_DISABLED && !allowedOfflineTables.has(table)
                ? offlineQuery()
                : originalFrom(table)
        );
        supabaseClient.rpc = (...args) => (
            window.ONLINE_FEATURES_DISABLED
                ? Promise.resolve({ data: null, error: { message: 'Онлайн-функции временно отключены.' } })
                : originalRpc(...args)
        );
        supabaseClient.channel = (...args) => (
            window.ONLINE_FEATURES_DISABLED
                ? { on() { return this; }, subscribe() { return this; }, unsubscribe() { return Promise.resolve('ok'); } }
                : originalChannel(...args)
        );
        supabaseClient.__onlineGateInstalled = true;
    }

    // ===== TWITCH LIVE STATUS =====
    const streamBtn = document.getElementById('streamBtn');
    const streamModal = document.getElementById('streamModal');
    const streamLiveDot = document.getElementById('streamLiveDot');
    const streamModalLiveDot = document.getElementById('streamModalLiveDot');
    const streamStatusText = document.getElementById('streamStatusText');
    const streamDescription = document.getElementById('streamDescription');
    const streamTwitchLink = document.getElementById('streamTwitchLink');

    function renderStreamSettings(settings = {}) {
        const isLive = settings.stream_live === true;
        const rawUrl = String(settings.twitch_url || '').trim();
        let twitchUrl = '';
        try {
            const parsedUrl = new URL(rawUrl);
            if (parsedUrl.protocol === 'https:' && (parsedUrl.hostname === 'twitch.tv' || parsedUrl.hostname.endsWith('.twitch.tv'))) {
                twitchUrl = parsedUrl.href;
            }
        } catch (_) {}

        streamLiveDot.hidden = !isLive;
        streamModalLiveDot.hidden = !isLive;
        streamBtn?.classList.toggle('is-live', isLive);
        streamStatusText.textContent = isLive ? '🔴 Сейчас идёт эфир!' : 'Сейчас эфир не идёт';
        streamDescription.textContent = isLive
            ? 'Подключайся к трансляции Dima Studio на Twitch!'
            : 'Когда трансляция начнётся, здесь появится красный индикатор.';
        // Встроенная страница расписания открывается прямо внутри окна игры.
        // Ссылка остаётся запасным вариантом на случай, если Twitch запретит iframe.
    }

    async function loadStreamSettings() {
        if (!supabaseClient) return;
        const { data, error } = await supabaseClient
            .from('admin_settings')
            .select('stream_live, twitch_url')
            .eq('id', 1)
            .maybeSingle();
        if (error) {
            console.warn('[STREAM] Не удалось загрузить статус эфира:', error.message);
            streamStatusText.textContent = 'Не удалось загрузить статус эфира';
            streamDescription.textContent = 'Попробуй открыть окно ещё раз позже.';
            return;
        }
        renderStreamSettings(data || {});
    }

    streamBtn?.addEventListener('click', () => {
        streamModal?.classList.add('show');
        streamModal?.setAttribute('aria-hidden', 'false');
        loadStreamSettings();
    });
    function closeStreamModal() {
        streamModal?.classList.remove('show');
        streamModal?.setAttribute('aria-hidden', 'true');
    }
    document.getElementById('closeStreamBtn')?.addEventListener('click', closeStreamModal);
    streamModal?.addEventListener('click', event => {
        if (event.target === streamModal) closeStreamModal();
    });

    if (supabaseClient) {
        loadStreamSettings();
        supabaseClient
            .channel('admin-settings-stream-status')
            .on('postgres_changes', {
                event: 'UPDATE',
                schema: 'public',
                table: 'admin_settings',
                filter: 'id=eq.1'
            }, payload => renderStreamSettings(payload.new || {}))
            .subscribe((status, error) => {
                if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
                    console.warn('[STREAM] Realtime недоступен:', error?.message || status);
                }
            });
    }
    // ===== ERROR MONITOR: обычная версия =====
    const errorCooldown = new Map();
    async function sendGameError(level, message, source = '', line = 0, column = 0, stack = '') {
        if (!supabaseClient) return;
        const cleanMessage = String(message || 'Unknown error').slice(0, 1200);
        const fingerprint = level + ':' + cleanMessage + ':' + source + ':' + line;
        const now = Date.now();
        if (errorCooldown.has(fingerprint) && now - errorCooldown.get(fingerprint) < 30000) return;
        errorCooldown.set(fingerprint, now);
        try {
            const { error } = await supabaseClient.from('game_error_reports').insert({
                level, message: cleanMessage,
                source: String(source || '').slice(0, 500),
                line_number: Number(line) || null, column_number: Number(column) || null,
                stack: String(stack || '').slice(0, 5000),
                page_url: location.href.slice(0, 500),
                player_id: String(playerId || 'unknown').slice(0, 128),
                player_name: String(localStorage.getItem('gamePlayerName') || 'Аноним').slice(0, 40),
                game_version: GAME_VERSION,
                device: String(navigator.userAgent || '').slice(0, 300)
            });
            if (error) console.error('[ERROR MONITOR] Supabase insert:', error.message);
        } catch (reportError) { console.warn('[ERROR MONITOR] Не удалось отправить ошибку:', reportError); }
    }
    window.addEventListener('error', event => {
        sendGameError('error', event.message || 'Script error', event.filename || '', event.lineno || 0, event.colno || 0, event.error?.stack || '');
    });
    window.addEventListener('unhandledrejection', event => {
        const reason = event.reason;
        sendGameError('unhandledrejection', reason?.message || String(reason || 'Unhandled promise rejection'), '', 0, 0, reason?.stack || '');
    });



    // Supabase client is created once, before auth and online startup tasks.

    // ===== ПРОВЕРКА СТАТУСА СЕРВЕРА (game_settings) =====
    async function checkServerStatus() {
        if (!supabaseClient) return;
        try {
            const { data, error } = await supabaseClient.from('game_settings').select('*').limit(1).maybeSingle();
            if (error) { console.log('game_settings ошибка:', error.message); return; }
            if (!data) { console.log('game_settings: нет данных в таблице'); return; }
            const nextAnniversaryEnabled = data.anniversary_event === true;
            const nextSnowGameEnabled = data.snow_game === true;
            const themeChanged = anniversaryEnabled !== nextAnniversaryEnabled || snowGameEnabled !== nextSnowGameEnabled;
            anniversaryEnabled = nextAnniversaryEnabled;
            snowGameEnabled = nextSnowGameEnabled;
            if (themeChanged) applyTheme();
            const isClosed = (data.is_closed === true || data.is_closed === 'true');
            const serverVersion = String(data.latest_version || '').trim();
            const versionMismatch = serverVersion !== GAME_VERSION;

            // Используем прежний дизайн окна обновления (#updateOverlay), без нового кастомного оформления.
            let updateOverlay = document.getElementById('updateOverlay');
            if (isClosed || versionMismatch) {
                if (!updateOverlay) {
                    updateOverlay = document.createElement('div');
                    updateOverlay.id = 'updateOverlay';
                    updateOverlay.className = 'modal-overlay';
                    updateOverlay.innerHTML = '<div class="modal-content"><div class="modal-title" id="updateOverlayTitle">ТРЕБУЕТСЯ ОБНОВЛЕНИЕ</div><p id="updateOverlayMessage"></p><a class="modal-btn" id="updateTelegramBtn" href="https://t.me/+U5ZGVdBqTxZjNDEy" target="_blank" rel="noopener noreferrer">📢 НАШ TELEGRAM</a></div>';
                    document.body.appendChild(updateOverlay);
                }
                const title = document.getElementById('updateOverlayTitle');
                const message = document.getElementById('updateOverlayMessage');
                if (isClosed) {
                    title.textContent = 'ИГРА ВРЕМЕННО ЗАКРЫТА';
                    message.textContent = 'Попробуй зайти позже.';
                } else {
                    title.textContent = 'ТРЕБУЕТСЯ ОБНОВЛЕНИЕ';
                    message.textContent = 'Текущая версия: ' + GAME_VERSION + '. Актуальная версия: ' + (serverVersion || 'не указана') + '. Обнови игру и зайди снова.';
                }
                updateOverlay.classList.add('show');
                document.getElementById('mainMenu')?.classList.add('hidden');
                document.getElementById('gameInterface')?.classList.add('hidden');
                return;
            } else {
                updateOverlay?.classList.remove('show');
            }

            // Админские параметры загружаются ПОСЛЕ обязательной проверки версии/закрытия.
            // Ошибка чтения admin_settings больше не может отключить защиту game_settings.
            const { data: adminData, error: adminError } = await supabaseClient
                .from('admin_settings')
                .select('boost_active, boost_type, boost_multiplier, boost_text, ticker_text, stream_live, twitch_url, online_features_disabled, show_admin_button')
                .eq('id', 1)
                .maybeSingle();
            if (adminError) {
                console.warn('[ADMIN SETTINGS] Ошибка загрузки:', adminError.message);
                return;
            }

            // Онлайн-переключатель отключает только сетевые запросы; локальная игра остаётся доступной.
            const wasOnlineDisabled = window.ONLINE_FEATURES_DISABLED === true;
            window.ONLINE_FEATURES_DISABLED = adminData?.online_features_disabled === true;
            if (!wasOnlineDisabled && window.ONLINE_FEATURES_DISABLED && supabaseClient?.removeAllChannels) {
                supabaseClient.removeAllChannels().catch(error => console.warn('[ONLINE GATE] Не удалось закрыть realtime-каналы:', error));
            }

            const adminMenuButton = document.getElementById('adminMenuButton');
            if (adminMenuButton) adminMenuButton.classList.toggle('hidden', adminData?.show_admin_button !== true);

            const tickerMessage = String(adminData.ticker_text || '').trim();
            // В текущей таблице game_settings колонка ticker_active отсутствует
            // (или содержит NULL). В таком случае непустой ticker_text означает,
            // что строку нужно показывать. Если переключатель существует и задан,
            // его значение имеет приоритет.
            const tickerFlag = adminData.ticker_active;
            const tickerActive = tickerFlag === null || tickerFlag === undefined
                ? tickerMessage.length > 0
                : (tickerFlag === true || tickerFlag === 'true' || tickerFlag === 1 || tickerFlag === '1');
            if (tickerActive && tickerMessage) {
                const ticker = document.getElementById('globalTicker');
                const tickerText = document.getElementById('tickerText');
                if (ticker && tickerText) {
                    if (tickerText.textContent !== tickerMessage) tickerText.textContent = tickerMessage;
                    ticker.classList.remove('hidden');
                    ticker.style.setProperty('display', 'flex', 'important');
                    ticker.style.setProperty('visibility', 'visible', 'important');
                }
            } else {
                const ticker = document.getElementById('globalTicker');
                if (ticker) {
                    ticker.classList.add('hidden');
                    ticker.style.setProperty('display', 'none', 'important');
                    ticker.style.setProperty('visibility', 'hidden', 'important');
                }
            }

            const boostActive = (adminData.boost_active === true || adminData.boost_active === 'true');
            if (boostActive) {
                globalBoost = {
                    active: true,
                    type: adminData.boost_type || 'points',
                    multiplier: Number(adminData.boost_multiplier) || 2,
                    text: adminData.boost_text || '🔥 ГЛОБАЛЬНЫЙ БУСТ!'
                };
                const banner = document.getElementById('globalBoostBanner');
                const boostText = document.getElementById('globalBoostText');
                if (banner && boostText) {
                    boostText.innerText = globalBoost.text;
                    banner.classList.remove('hidden');
                }
            } else {
                if (globalBoost.active) {
                    globalBoost = { active: false, type: 'points', multiplier: 1, text: '' };
                    document.getElementById('globalBoostBanner')?.classList.add('hidden');
                    if (typeof updateUI === 'function') updateUI();
                }
            }
        } catch(e) { console.log('checkServerStatus catch:', e); }
    }

    setTimeout(checkServerStatus, 800);
    setInterval(checkServerStatus, 10000);

    // Loading screen stays visible until startup preloads finish (with a safe timeout).
    document.getElementById('menuVersion').innerText = `v${GAME_VERSION}`;

    let points = 10, stars = 0, dataCrystals = 0, dcShopOwned = { clickAmp: false, helperCore: false, quantumCore: false }, totalClicks = 0, purchasedCount = 1, totalStarsEarned = 0, sessionClicks = 0, godMode = false, comboCounter = 0, gameStartTime = Date.now(), playtimeInterval = null, sleepMsgTimer = null, sleepMsgShowing = false, prestigeLevel = 0, lastSaveTime = Date.now();
    let neuralCoreLevel = 0, neuralCoreClickRank = 0, neuralCoreHelperRank = 0, neuralCoreCritRank = 0;
    let coreEnergy = 0, coreEnergyClickRank = 0, coreEnergyStorageRank = 0, coreEnergyResonanceRank = 0, coreEnergySurgeRank = 0, coreEnergyStabilityRank = 0, coreEnergyClickRemainder = 0;
    const CORE_ENERGY_MAX_RANK = 20;
    function getCoreEnergyCap() { return 100 + coreEnergyStorageRank * 50; }
    function getCoreEnergyCost(rank) { return Math.floor(8 * Math.pow(1.65, rank)); }
    function addCoreEnergyFromClick() { coreEnergyClickRemainder++; if (coreEnergyClickRemainder >= 100) { const earned = Math.floor(coreEnergyClickRemainder / 100); coreEnergyClickRemainder %= 100; coreEnergy = Math.min(getCoreEnergyCap(), coreEnergy + earned); } }
    const PRESTIGE_BONUS_PER_LEVEL = 0.1, OFFLINE_MAX_HOURS = 8, OFFLINE_RATE = 0.3, BOOST_MULTIPLIER = 5, BOOST_PRICE = 100, BOOST_DURATION = 5 * 60 * 1000, BIRTHDAY_BOOST_MULT = 10, BIRTHDAY_BOOST_DURATION = 360610 * 1000, MARCH8_BOOST_MULT = 15, MARCH8_BOOST_DURATION = 70 * 3600 * 1000, X10_BOOST_MULT = 10, X10_BOOST_DURATION = 5 * 3600 * 1000, AUTOCLICKER_PRICE = 2500;
    let boostEndTime = 0, boostInterval = null, birthdayBoostEndTime = 0, march8BoostEndTime = 0, x10BoostEndTime = 0, autoclickerLevel = 1, autoclickerBought = false, autoclickerInterval = null;
    let helpers = [{ id: 0, name: "Нейро-помощник", power: 1, basePrice: 100, level: 1, bought: false, emoji: "🤖" },{ id: 1, name: "Кибер-помощник", power: 5, basePrice: 2000, level: 1, bought: false, emoji: "👾" },{ id: 2, name: "ИИ-помощник", power: 20, basePrice: 10000, level: 1, bought: false, emoji: "🧠" }];
    let rouletteSpinning = false;
    const SKINS = [{ id: 'normal', price: 0, mult: 1 }, { id: 'halloween', price: 100, mult: 5 }, { id: 'amethyst', price: 1600, mult: 15 }];
    let currentSkin = localStorage.getItem('currentSkin') || (isHalloween() ? 'halloween' : 'normal'), purchasedSkins = JSON.parse(localStorage.getItem('purchasedSkins') || '["normal"]'), unlockedAchievements = JSON.parse(localStorage.getItem('neuralAch') || '[]');
    Object.defineProperty(window, '__stars', { get: () => stars });

    let playerId = localStorage.getItem('gamePlayerId') || ('player-' + Math.floor(Math.random() * 1000000000));
    localStorage.setItem('gamePlayerId', playerId);
    
    const nicknameInput = document.getElementById('nicknameInput');
    if (nicknameInput) nicknameInput.value = localStorage.getItem('gamePlayerName') || '';

    // === СОХРАНЕНИЕ УНИКАЛЬНОГО НИКА ===
    document.getElementById('saveNicknameBtn')?.addEventListener('click', async () => {
        const newName = nicknameInput.value.trim();
        if (!newName) { 
            localStorage.removeItem('gamePlayerName'); 
            showToast(`✅ Ник сброшен`); 
            return; 
        }

        const safeName = escapeHTML(newName);
        if (!supabaseClient) {
            localStorage.setItem('gamePlayerName', safeName);
            showToast(`✅ Ник: ${safeName} (офлайн)`);
            return;
        }

        try {
            // Проверяем, занят ли ник
            const { data, error } = await supabaseClient.from('player_profiles').select('player_id').eq('player_name', safeName).maybeSingle();
            
            if (error && error.code !== 'PGRST116') { // PGRST116 = нет результатов
                showToast('❌ Ошибка проверки ника');
                console.error(error);
                return;
            }

            if (data && data.player_id !== playerId) {
                showToast('❌ Этот ник уже занят другим игроком!');
                return;
            }

            // Сохраняем
            await supabaseClient.from('player_profiles').upsert({ player_id: playerId, user_id: window.authUserId, player_name: safeName });
            localStorage.setItem('gamePlayerName', safeName);
            showToast(`✅ Ник: ${safeName}`);
            
        } catch(e) {
            showToast('❌ Ошибка сети');
        }
    });

    // ОНЛАЙН
    async function updateOnlineStatus() {
        if (!supabaseClient || !window.authUserId) {
            console.warn('[ONLINE] Пропущен heartbeat: нет Supabase Auth-сессии.');
            return;
        }
        const myName = escapeHTML(localStorage.getItem('gamePlayerName') || 'Аноним');
        try {
            const { error: upsertError } = await supabaseClient
                .from('online_players')
                .upsert({
                    player_id: playerId,
                    user_id: window.authUserId,
                    player_name: myName,
                    last_seen: new Date().toISOString()
                }, { onConflict: 'player_id' });
            if (upsertError) {
                console.error('[ONLINE] Не удалось обновить присутствие:', upsertError.message, upsertError.code);
                return;
            }

            const thirtySecsAgo = new Date(Date.now() - 30000).toISOString();
            const { count, error: countError } = await supabaseClient
                .from('online_players')
                .select('*', { count: 'exact', head: true })
                .gte('last_seen', thirtySecsAgo);
            if (countError) {
                console.error('[ONLINE] Не удалось получить число игроков:', countError.message, countError.code);
                return;
            }
            if (count !== null) {
                const el = document.getElementById('onlinePlayersNum');
                if (el) el.innerText = count;
            }
        } catch (e) {
            console.error('[ONLINE] Ошибка heartbeat:', e);
        }
    }
    setTimeout(updateOnlineStatus, 1000); setInterval(updateOnlineStatus, 15000);

    // ЧАТ С РЕАКЦИЯМИ
    const startupCache = { chat: null, tourney: null, profile: null };
    async function loadChatMessages() {
        if (!supabaseClient) return;
        const list = document.getElementById('chatMessages');
        if (!list) return;
        try {
            const cachedChat = startupCache.chat && Date.now() - startupCache.chat.time < 30000 ? startupCache.chat : null;
            startupCache.chat = null;
            const { data, error } = cachedChat ? { data: cachedChat.data, error: null } : await supabaseClient.from('global_chat').select('*').order('created_at', { ascending: true }).limit(50);
            if (error) { list.innerHTML = `<div style="color: #ff4444; font-size: 12px; padding: 10px;">ОШИБКА ЧТЕНИЯ:<br>${error.message}<br>Код: ${error.code}</div>`; return; }
            if (!data || data.length === 0) { list.innerHTML = `<div style="color: #888; font-size: 12px; text-align: center; padding: 10px;">Сообщений пока нет...</div>`; return; }

            // Получаем реакции
            const messageIds = data.map(m => m.id);
            const cachedReactions = cachedChat?.reactions;
            const { data: reactions } = cachedReactions ? { data: cachedReactions } : await supabaseClient.from('chat_reactions').select('*').in('message_id', messageIds);

            const reactionsMap = {};
            if (reactions) {
                reactions.forEach(r => {
                    if (!reactionsMap[r.message_id]) reactionsMap[r.message_id] = { fire: 0, laugh: 0 };
                    if (r.reaction === 'fire') reactionsMap[r.message_id].fire++;
                    if (r.reaction === 'laugh') reactionsMap[r.message_id].laugh++;
                });
            }

            const isScrolledToBottom = list.scrollHeight - list.scrollTop <= list.clientHeight + 60;
            
            list.innerHTML = data.map(msg => {
                const rx = reactionsMap[msg.id] || { fire: 0, laugh: 0 };
                return `<div style="margin-bottom: 5px; font-size: 13px; line-height: 1.3; color: #fff; word-wrap: break-word;">
                    <b style="color: #ffd966;">${escapeHTML(msg.player_name)}:</b> <span>${escapeHTML(msg.message)}</span>
                    <div style="display:flex; gap:10px; margin-top:3px; font-size:12px;">
                        <span style="cursor:pointer;" onclick="addReaction(${msg.id}, 'fire')">🔥 ${rx.fire}</span>
                        <span style="cursor:pointer;" onclick="addReaction(${msg.id}, 'laugh')">😂 ${rx.laugh}</span>
                    </div>
                </div>`;
            }).join('');
            
            if (isScrolledToBottom) { list.scrollTop = list.scrollHeight; }
        } catch(e) { list.innerHTML = `<div style="color: #ff4444; font-size: 12px; padding: 10px;">КРИТИЧЕСКАЯ ОШИБКА:<br>${e.message}</div>`; }
    }

    window.addReaction = async function(msgId, type) {
        if (!supabaseClient) return;
        try {
            const { error } = await supabaseClient.from('chat_reactions').insert([{ message_id: msgId, player_id: playerId, user_id: window.authUserId, reaction: type }]);
            if (error && error.code === '23505') {
                showToast('Вы уже ставили эту реакцию');
            } else {
                loadChatMessages();
            }
        } catch(e) {}
    };

    async function sendChatMessage() {
        if (!supabaseClient) return;
        const input = document.getElementById('chatInput');
        const text = input.value.trim();
        if (!text) return;
        input.value = '';
        const name = escapeHTML(localStorage.getItem('gamePlayerName') || 'Аноним');
        try {
            const safeMessage = text.substring(0, 200);
            const { error } = await supabaseClient.from('global_chat').insert([{ player_id: playerId, user_id: window.authUserId, player_name: name, message: safeMessage }]);
            if (error) { showToast(`❌ Ошибка отправки: ${error.message}`); } else { loadChatMessages(); }
        } catch(e) { showToast('❌ Ошибка сети'); }
    }

    document.getElementById('chatBtn')?.addEventListener('click', () => { document.getElementById('chatModal')?.classList.add('show'); loadChatMessages(); });
    document.getElementById('closeChatBtn')?.addEventListener('click', () => document.getElementById('chatModal')?.classList.remove('show'));
    document.getElementById('sendChatBtn')?.addEventListener('click', sendChatMessage);
    document.getElementById('chatInput')?.addEventListener('keypress', (e) => { if (e.key === 'Enter') sendChatMessage(); });
    setInterval(() => { if (document.getElementById('chatModal')?.classList.contains('show')) loadChatMessages(); }, 3000);

    // ===== ТУРНИР =====
    let currentDuelId = null, myDuelRole = null, myDuelScore = 0, oppDuelScore = 0, duelChannel = null, battleInterval = null, isDuelActive = false;

    function showTourneyScreen(screenId) { document.querySelectorAll('.tourney-screen').forEach(s => s.classList.add('hidden')); document.getElementById(screenId).classList.remove('hidden'); }
    function closeTourney() { document.getElementById('tournamentModal').classList.add('hidden'); if (currentDuelId && (myDuelRole === 'player1' && !isDuelActive)) { supabaseClient.from('duels').update({ status: 'cancelled' }).eq('id', currentDuelId).then(); } currentDuelId = null; isDuelActive = false; if (duelChannel) { supabaseClient.removeChannel(duelChannel); duelChannel = null; } if (battleInterval) { clearInterval(battleInterval); battleInterval = null; } }

    async function loadTourneyList() {
        const list = document.getElementById('tourneyOnlineList');
        list.innerHTML = '<div style="text-align:center; padding:20px; color:#fff; font-weight:900;">Загрузка...</div>';
        if (!supabaseClient) return;
        const thirtySecsAgo = new Date(Date.now() - 30000).toISOString();
        const cachedTourney = startupCache.tourney && Date.now() - startupCache.tourney.time < 15000 ? startupCache.tourney : null;
        startupCache.tourney = null;
        const { data, error } = cachedTourney ? { data: cachedTourney.data, error: null } : await supabaseClient.from('online_players').select('*').gte('last_seen', thirtySecsAgo);
        if (error || !data) { list.innerHTML = 'Ошибка загрузки'; return; }
        const others = data.filter(p => p.player_id !== playerId);
        if (others.length === 0) { list.innerHTML = '<div style="text-align:center; padding:20px; color:#fff; font-weight:900; text-shadow:-1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000, 1px 1px 0 #000;">Никого нет в сети...</div>'; return; }
        list.innerHTML = others.map(p => `<div class="tourney-player-row"><div class="tourney-player-name">${escapeHTML(p.player_name)}</div><button class="tourney-btn-red call-player-btn" data-id="${p.player_id}" data-name="${escapeHTML(p.player_name)}">Вызвать</button></div>`).join('');
        document.querySelectorAll('.call-player-btn').forEach(btn => { btn.addEventListener('click', (e) => { callPlayer(e.target.dataset.id, e.target.dataset.name); }); });
    }

    async function callPlayer(targetId, targetName) {
        const myName = escapeHTML(localStorage.getItem('gamePlayerName') || 'Аноним');
        if (!supabaseClient) return;
        const { data, error } = await supabaseClient.from('duels').insert([{ player1_id: playerId, player1_name: myName, player2_id: targetId, player2_name: targetName, user_id: window.authUserId, status: 'waiting' }]).select();
        if (error || !data) { showToast(t('duel_error')); return; }
        currentDuelId = data[0].id; myDuelRole = 'player1';
        document.getElementById('tourneyTargetNameWait').innerText = targetName;
        showTourneyScreen('tourneyWaitScreen'); subscribeToDuel();
    }

    function subscribeToDuel() {
        if (duelChannel) supabaseClient.removeChannel(duelChannel);
        duelChannel = supabaseClient.channel('duel_'+currentDuelId)
            .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'duels', filter: `id=eq.${currentDuelId}` }, payload => {
                const duel = payload.new;
                if (duel.status === 'accepted') { startCountdown(duel); }
                else if (duel.status === 'declined') { showToast(t('duel_declined')); closeTourney(); }
                else if (duel.status === 'cancelled') { showToast(t('duel_cancelled')); closeTourney(); }
                else if (duel.status === 'playing') {
                    showTourneyScreen('tourneyBattleScreen');
                    document.getElementById('tourneyP1Name').innerText = duel.player1_name;
                    document.getElementById('tourneyP2Name').innerText = duel.player2_name;
                    myDuelScore = (myDuelRole === 'player1') ? duel.player1_score : duel.player2_score;
                    oppDuelScore = (myDuelRole === 'player1') ? duel.player2_score : duel.player1_score;
                    updateDuelScoreUI(); startBattleTimer();
                } else if (duel.status === 'finished') { endBattle(duel); }
            }).subscribe();
    }

    if (supabaseClient) {
        supabaseClient.channel('duel_invites')
            .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'duels', filter: `player2_id=eq.${playerId}` }, payload => {
                const duel = payload.new;
                if (duel.status === 'waiting' && !currentDuelId) {
                    currentDuelId = duel.id; myDuelRole = 'player2';
                    document.getElementById('tourneyChallengerName').innerText = escapeHTML(duel.player1_name);
                    document.getElementById('tournamentModal').classList.remove('hidden');
                    showTourneyScreen('tourneyChallengeScreen'); subscribeToDuel();
                }
            }).subscribe();
    }

    function startCountdown(duel) {
        showTourneyScreen('tourneyCountdownScreen');
        let count = 3; const text = document.getElementById('tourneyCountdownText'); text.innerText = count;
        const countInt = setInterval(() => {
            count--;
            if (count > 0) { text.innerText = count; }
            else if (count === 0) { text.innerText = "1!"; }
            else { clearInterval(countInt); if (myDuelRole === 'player1') { supabaseClient.from('duels').update({ status: 'playing' }).eq('id', currentDuelId).then(); } }
        }, 1000);
    }

    function startBattleTimer() {
        isDuelActive = true; myDuelScore = 0; let timeLeft = 10;
        battleInterval = setInterval(() => {
            if (!isDuelActive) return;
            timeLeft--;
            if (timeLeft <= 0) { clearInterval(battleInterval); if (myDuelRole === 'player1') { supabaseClient.from('duels').update({ status: 'finished' }).eq('id', currentDuelId).then(); } }
            else { if (myDuelRole === 'player1') { supabaseClient.from('duels').update({ player1_score: myDuelScore }).eq('id', currentDuelId).then(); } else { supabaseClient.from('duels').update({ player2_score: myDuelScore }).eq('id', currentDuelId).then(); } }
        }, 1000);
    }

    function updateDuelScoreUI() {
        document.getElementById('tourneyP1Score').innerText = (myDuelRole === 'player1') ? myDuelScore : oppDuelScore;
        document.getElementById('tourneyP2Score').innerText = (myDuelRole === 'player1') ? oppDuelScore : myDuelScore;
    }

    document.getElementById('tourneyBrain')?.addEventListener('pointerdown', (e) => { e.preventDefault(); if (!isDuelActive) return; myDuelScore++; updateDuelScoreUI(); playClickSound(); });

    function endBattle(duel) {
        isDuelActive = false; showTourneyScreen('tourneyResultScreen');
        const p1Score = duel.player1_score, p2Score = duel.player2_score;
        let iWon = false;
        if (myDuelRole === 'player1' && p1Score > p2Score) iWon = true;
        if (myDuelRole === 'player2' && p2Score > p1Score) iWon = true;
        const resText = document.getElementById('tourneyResultText'), resReward = document.getElementById('tourneyResultReward');
        if (iWon) { resText.innerText = t('duel_win'); resText.style.color = '#00ff00'; resReward.innerText = '+10⭐ +200 000🧠'; stars += 10; points += 200000; updateUI(); saveGame(); }
        else if (p1Score === p2Score) { resText.innerText = t('duel_draw'); resText.style.color = '#ffffff'; resReward.innerText = t('duel_no_reward'); }
        else { resText.innerText = t('duel_lose'); resText.style.color = '#ff0000'; resReward.innerText = 'В следующий раз повезет'; }
    }

    document.getElementById('tourneyBtn')?.addEventListener('click', () => { const myName = localStorage.getItem('gamePlayerName'); if (!myName) { showToast(t('nickname_required')); return; } document.getElementById('tournamentModal').classList.remove('hidden'); showTourneyScreen('tourneySearchScreen'); loadTourneyList(); });
    document.getElementById('tourneyExitBtn')?.addEventListener('click', () => { if (isDuelActive) { showToast(t('cannot_leave_duel')); return; } closeTourney(); });
    document.getElementById('tourneyAcceptBtn')?.addEventListener('click', () => { if (currentDuelId) supabaseClient.from('duels').update({ status: 'accepted' }).eq('id', currentDuelId).then(); });
    document.getElementById('tourneyDeclineBtn')?.addEventListener('click', () => { if (currentDuelId) supabaseClient.from('duels').update({ status: 'declined' }).eq('id', currentDuelId).then(); closeTourney(); });

    // ===== ПРОФИЛИ ИГРОКОВ =====
    const profileModal = document.getElementById('profileModal');
    const profileAvatars = ['🙂','😎','🐱','🐼','🦊','🐸','👾','⭐','🔥','🎮'];
    let selectedProfileAvatar = '🙂';
    let openedProfileId = null;
    function setProfileEditStatus(message, bad = false) {
        const el = document.getElementById('profileEditStatus');
        if (el) { el.textContent = message; el.style.color = bad ? '#ff7777' : '#ffd966'; }
    }
    function selectProfileAvatar(avatar) {
        if (!profileAvatars.includes(avatar)) return;
        selectedProfileAvatar = avatar;
        document.querySelectorAll('.profile-avatar-choice').forEach(btn => {
            const active = btn.dataset.avatar === avatar;
            btn.style.outline = active ? '2px solid #ffd966' : 'none';
            btn.style.transform = active ? 'scale(1.12)' : 'scale(1)';
        });
    }
    async function openPlayerProfile(targetId) {
        if (!targetId || !supabaseClient) { showToast(t('profile_offline')); return; }
        openedProfileId = targetId;
        profileModal?.classList.add('show');
        document.getElementById('profileNameView').textContent = t('duel_loading');
        document.getElementById('profileBioView').textContent = '';
        document.getElementById('profileScoreView').textContent = '...';
        document.getElementById('profileStatusView').textContent = 'Проверка...';
        document.getElementById('profileEditArea').style.display = 'none';
        document.getElementById('editProfileBtn').style.display = targetId === playerId ? 'block' : 'none';
        try {
            const cachedProfile = targetId === playerId && startupCache.profile && Date.now() - startupCache.profile.time < 30000 ? startupCache.profile : null;
            if (cachedProfile) startupCache.profile = null;
            const profileResults = cachedProfile?.results || await Promise.all([
                supabaseClient.from('player_profiles').select('player_id,player_name,avatar,bio,created_at').eq('player_id', targetId).maybeSingle(),
                supabaseClient.from('online_players').select('last_seen').eq('player_id', targetId).maybeSingle()
            ]);
            const [{ data: profile, error: profileError }, { data: onlineRow, error: onlineError }] = profileResults;
            if (profileError) throw profileError;
            if (onlineError) throw onlineError;
            if (!profile) { document.getElementById('profileNameView').textContent = t('player_not_found'); return; }
            const avatar = profile.avatar || '🙂';
            const name = profile.player_name || 'Аноним';
            const bio = profile.bio || '';
            document.getElementById('profileAvatarView').textContent = avatar;
            document.getElementById('profileNameView').textContent = name;
            document.getElementById('profileIdView').textContent = 'ID: ' + profile.player_id;
            document.getElementById('profileBioView').textContent = bio || t('profile_no_description');
            const isOnline = onlineRow?.last_seen && (Date.now() - new Date(onlineRow.last_seen).getTime()) < 120000;
            document.getElementById('profileOnlineView').textContent = isOnline ? '🟢' : '⚪';
            document.getElementById('profileStatusView').textContent = isOnline ? t('online') : t('offline');
            document.getElementById('profileJoinedView').textContent = 'В игре с ' + (profile.created_at ? new Date(profile.created_at).toLocaleDateString() : '—');
            if (targetId === playerId) {
                selectedProfileAvatar = profileAvatars.includes(avatar) ? avatar : '🙂';
                document.getElementById('profileBioInput').value = bio;
                selectProfileAvatar(selectedProfileAvatar);
            }
        } catch (error) {
            console.error('Profile load error:', error);
            document.getElementById('profileNameView').textContent = 'Ошибка загрузки профиля';
        }
    }
    async function savePlayerProfile() {
        if (openedProfileId !== playerId) return;
        const bio = String(document.getElementById('profileBioInput')?.value || '').trim().slice(0,120);
        const playerName = String(localStorage.getItem('gamePlayerName') || 'Аноним').slice(0,24);
        const saveBtn = document.getElementById('saveProfileBtn');
        if (saveBtn) saveBtn.disabled = true;
        setProfileEditStatus(t('profile_saving'));
        try {
            const { error } = await supabaseClient.from('player_profiles').upsert({
                player_id: playerId, user_id: window.authUserId, player_name: playerName,
                avatar: selectedProfileAvatar, bio, updated_at: new Date().toISOString()
            }, { onConflict: 'player_id' });
            if (error) throw error;
            setProfileEditStatus(t('profile_saved'));
            showToast(t('profile_updated'));
            await openPlayerProfile(playerId);
            document.getElementById('profileEditArea').style.display = 'none';
        } catch (error) {
            console.error('Profile save error:', error);
            setProfileEditStatus('Не удалось сохранить профиль: ' + (error.message || 'ошибка'), true);
        } finally {
            if (saveBtn) saveBtn.disabled = false;
        }
    }
    document.getElementById('myProfileBtn')?.addEventListener('click', () => openPlayerProfile(playerId));
    document.getElementById('copyProfileIdBtn')?.addEventListener('click', async () => {
        const idToCopy = openedProfileId;
        if (!idToCopy) return;
        try {
            if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(idToCopy);
            else {
                const helper = document.createElement('textarea');
                helper.value = idToCopy; helper.setAttribute('readonly', '');
                helper.style.position = 'fixed'; helper.style.opacity = '0';
                document.body.appendChild(helper); helper.select();
                const copied = document.execCommand('copy'); helper.remove();
                if (!copied) throw new Error('Clipboard unavailable');
            }
            showToast('📋 ID игрока скопирован');
        } catch (error) {
            showToast('Не удалось скопировать ID');
        }
    });
    document.getElementById('editProfileBtn')?.addEventListener('click', () => {
        if (openedProfileId !== playerId) return;
        document.getElementById('profileEditArea').style.display = 'block';
        document.getElementById('profileBioInput').value = document.getElementById('profileBioView').textContent === t('profile_no_description') ? '' : document.getElementById('profileBioView').textContent;
        setProfileEditStatus('');
    });
    document.getElementById('saveProfileBtn')?.addEventListener('click', savePlayerProfile);
    document.getElementById('closeProfileBtn')?.addEventListener('click', () => profileModal?.classList.remove('show'));
    document.getElementById('profileAvatarChoices')?.addEventListener('click', e => {
        const btn = e.target.closest('.profile-avatar-choice');
        if (btn) selectProfileAvatar(btn.dataset.avatar);
    });
    // ===== PRELOAD MAIN GAME SECTIONS =====
    async function preloadStartupData() {
        if (!supabaseClient) return;
        const now = Date.now();
        const jobs = [
            (async () => {
                const { data, error } = await supabaseClient.from('global_chat').select('*').order('created_at', { ascending: true }).limit(50);
                if (error || !data) return;
                const ids = data.map(m => m.id);
                let reactions = [];
                if (ids.length) {
                    const result = await supabaseClient.from('chat_reactions').select('*').in('message_id', ids);
                    if (!result.error) reactions = result.data || [];
                }
                startupCache.chat = { data, reactions, time: Date.now() };
            })(),
            (async () => {
                const since = new Date(Date.now() - 30000).toISOString();
                const { data, error } = await supabaseClient.from('online_players').select('*').gte('last_seen', since);
                if (!error && data) startupCache.tourney = { data, time: Date.now() };
            })(),
            (async () => {
                const results = await Promise.all([
                    supabaseClient.from('player_profiles').select('player_id,player_name,avatar,bio,created_at').eq('player_id', playerId).maybeSingle(),
                    supabaseClient.from('online_players').select('last_seen').eq('player_id', playerId).maybeSingle()
                ]);
                if (results.every(result => !result.error)) startupCache.profile = { results, time: Date.now() };
            })(),
            updateOnlineStatus(),
            checkServerStatus()
        ];
        await Promise.allSettled(jobs);
    }
    const loadingTips = [
        '💡 Подсказка: нажимай на мозг, чтобы получать очки!',
        '⚡ Подсказка: покупай помощников — они приносят очки автоматически.',
        '⭐ Подсказка: выполняй достижения, чтобы получать награды.',
        '🎨 Подсказка: загляни в магазин и попробуй разные скины.',
        '🔥 Подсказка: следи за глобальными событиями и бустами.'
    ];
    let loadingTipIndex = Math.floor(Math.random() * loadingTips.length);
    const loadingTipElement = document.getElementById('loadingTip');
    if (loadingTipElement) loadingTipElement.textContent = loadingTips[loadingTipIndex];
    const loadingTipTimer = setInterval(() => {
        loadingTipIndex = (loadingTipIndex + 1) % loadingTips.length;
        if (loadingTipElement) loadingTipElement.textContent = loadingTips[loadingTipIndex];
    }, 2800);
    const preloadTimeout = new Promise(resolve => setTimeout(resolve, 2500));
    Promise.race([preloadStartupData(), preloadTimeout]).finally(() => {
        clearInterval(loadingTipTimer);
        document.getElementById('loadingScreen')?.classList.add('hidden');
    });

    // ===== ADMIN ABUSE TOOL =====
    let starRainInterval = null;
    let digitalRainCanvas = null, digitalRainFrame = null, digitalRainResizeHandler = null;

    async function loadActiveAbuse() {
        if (!supabaseClient) return;
        const { data, error } = await supabaseClient.from('active_abuse').select('feature,payload');
        if (error) { console.error('[ABUSE] Не удалось загрузить эффекты:', error.message); return; }
        if (!data) return;
        activeAbuseEffects = [...new Set(data.map(d => d.feature))];
        const state = Object.fromEntries(data.map(d => [d.feature, d.payload || 'true']));
        applyAbuseEffects(state);
    }

    function stopDigitalRain() {
        if (digitalRainFrame) cancelAnimationFrame(digitalRainFrame);
        digitalRainFrame = null;
        if (digitalRainResizeHandler) window.removeEventListener('resize', digitalRainResizeHandler);
        digitalRainResizeHandler = null;
        digitalRainCanvas?.remove();
        digitalRainCanvas = null;
    }

    function startDigitalRain() {
        if (digitalRainCanvas) return;
        const canvas = document.createElement('canvas');
        canvas.id = 'globalDigitalRain';
        canvas.setAttribute('aria-hidden', 'true');
        canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:99990;opacity:.72;';
        document.body.appendChild(canvas);
        digitalRainCanvas = canvas;
        const ctx = canvas.getContext('2d');
        if (!ctx) { stopDigitalRain(); return; }
        const chars = '01アイウエオカキクケコサシスセソタチツテト';
        const fontSize = 15;
        let drops = [];
        const resize = () => {
            const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
            canvas.width = Math.floor(window.innerWidth * ratio);
            canvas.height = Math.floor(window.innerHeight * ratio);
            ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
            drops = Array(Math.ceil(window.innerWidth / fontSize)).fill(1);
        };
        digitalRainResizeHandler = resize;
        window.addEventListener('resize', resize);
        resize();
        const draw = () => {
            if (!activeAbuseEffects.includes('digital_rain') || !digitalRainCanvas) { stopDigitalRain(); return; }
            ctx.fillStyle = 'rgba(0,0,0,0.07)';
            ctx.fillRect(0, 0, window.innerWidth, window.innerHeight);
            ctx.fillStyle = '#20ff72';
            ctx.font = fontSize + 'px monospace';
            for (let i = 0; i < drops.length; i++) {
                const char = chars[Math.floor(Math.random() * chars.length)];
                ctx.fillText(char, i * fontSize, drops[i] * fontSize);
                if (drops[i] * fontSize > window.innerHeight && Math.random() > 0.975) drops[i] = 0;
                drops[i]++;
            }
            digitalRainFrame = requestAnimationFrame(draw);
        };
        digitalRainFrame = requestAnimationFrame(draw);
    }

    function applyAbuseEffects(state = {}) {
        const body = document.body;
        body.classList.toggle('bg-rainbow', activeAbuseEffects.includes('rainbow'));
        body.classList.toggle('bg-global-failure', activeAbuseEffects.includes('global_failure'));
        body.classList.toggle('reality-flip', activeAbuseEffects.includes('reality_flip'));
        if (activeAbuseEffects.includes('digital_rain')) startDigitalRain();
        else stopDigitalRain();
        if (activeAbuseEffects.includes('star_rain')) { const startedAt = Number(state.star_rain); if (Number.isFinite(startedAt) && startedAt > 0) startStarRain(false, startedAt); else stopStarRain(); }
        else stopStarRain();
        if (activeAbuseEffects.includes('brain_dialogue') && state.brain_dialogue) showBrainSpeech(state.brain_dialogue, true);
        else if (!activeAbuseEffects.includes('brain_dialogue')) {
            const speech = document.getElementById('brainSpeech');
            if (speech) speech.style.display = 'none';
        }
        if (activeAbuseEffects.includes('global_announcement') && state.global_announcement) showGlobalAnnouncement(state.global_announcement, true);
        else if (!activeAbuseEffects.includes('global_announcement')) document.getElementById('globalAnnouncementNotice')?.remove();
        // Глобальный босс — разовое событие: не восстанавливаем его из active_abuse
        // при загрузке страницы. Его запуск выполняется отдельной admin-командой.
        if (!activeAbuseEffects.includes('global_boss') && bossActive) {
            bossActive = false;
            document.getElementById('bossOverlay')?.classList.remove('show');
        }
    }

    function showBrainSpeech(text, persistent = false) {
        const speech = document.getElementById('brainSpeech');
        if (!speech) return;
        clearTimeout(window.brainSpeechTimeout);
        speech.innerText = String(text || '').slice(0, 300);
        speech.style.display = 'block';
        if (!persistent) {
            window.brainSpeechTimeout = setTimeout(() => {
                speech.style.display = 'none';
                activeAbuseEffects = activeAbuseEffects.filter(feature => feature !== 'brain_dialogue');
            }, 12000);
        }
    }

    function showGlobalAnnouncement(message, persistent = false) {
        const text = String(message || '').trim().slice(0, 300);
        if (!text) return;
        document.getElementById('globalAnnouncementNotice')?.remove();
        const notice = document.createElement('div');
        notice.id = 'globalAnnouncementNotice';
        notice.className = 'global-announcement';
        notice.setAttribute('role', 'alert');
        notice.setAttribute('aria-live', 'assertive');
        const title = document.createElement('strong');
        title.textContent = '📢 ГЛОБАЛЬНОЕ ОБЪЯВЛЕНИЕ';
        const body = document.createElement('span');
        body.textContent = text;
        notice.append(title, body);
        document.body.appendChild(notice);
        if (!persistent) window.setTimeout(() => notice.remove(), 10000);
    }

    async function callGameAdmin(payload) {
        if (!supabaseClient) throw new Error('Нет соединения с сервером.');
        const { data, error } = await supabaseClient.functions.invoke('game-admin-actions', { body: payload });
        if (error) throw new Error(data?.error || error.message || 'Ошибка запроса администратора.');
        if (data?.error) throw new Error(data.error);
        return data;
    }

    async function sendAdminCommand(type, payload = '', targetPlayer = null) {
        const allowed = ['give_points', 'give_stars', 'star_rain', 'dialogue', 'spawn_global_boss', 'global_announcement'];
        if (!allowed.includes(type)) throw new Error('Неизвестная команда.');
        return callGameAdmin({ action: 'command', command_type: type, payload: String(payload), target_player: targetPlayer });
    }

    async function toggleAbuseEffect(feature, enable) {
        const allowed = ['rainbow', 'global_failure', 'digital_rain', 'star_rain', 'brain_dialogue', 'global_announcement', 'global_boss', 'reality_flip'];
        if (!allowed.includes(feature)) throw new Error('Неизвестный эффект.');
        return callGameAdmin({ action: 'toggle_abuse', feature, enabled: !!enable });
    }

    if (supabaseClient) {
        supabaseClient.channel('admin_events')
            .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'admin_commands' }, payload => {
                const cmd = payload.new;
                
                if (cmd.target_player) {
                    const myName = localStorage.getItem('gamePlayerName');
                    if (!myName || cmd.target_player.toLowerCase() !== myName.toLowerCase()) {
                        return; 
                    }
                }

                if (cmd.command_type === 'give_points') { points += parseInt(cmd.payload); updateUI(); showToast(`👑 Разработчик дал вам +${cmd.payload}🧠!`); }
                if (cmd.command_type === 'give_stars') { stars += parseInt(cmd.payload); totalStarsEarned += parseInt(cmd.payload); updateUI(); showToast(`👑 Разработчик дал вам +${cmd.payload}⭐!`); }
                if (cmd.command_type === 'star_rain') { if (!activeAbuseEffects.includes('star_rain')) { activeAbuseEffects.push('star_rain'); startStarRain(); } }
                if (cmd.command_type === 'dialogue') { if (!activeAbuseEffects.includes('brain_dialogue')) activeAbuseEffects.push('brain_dialogue'); showBrainSpeech(cmd.payload, true); }
                if (cmd.command_type === 'global_announcement') { if (!activeAbuseEffects.includes('global_announcement')) activeAbuseEffects.push('global_announcement'); showGlobalAnnouncement(cmd.payload, true); }
                // Голосование отключено в тестовой сборке.
                if (cmd.command_type === 'spawn_global_boss') { if (!activeAbuseEffects.includes('global_boss')) activeAbuseEffects.push('global_boss'); spawnBoss(true); showToast(t('global_boss_spawned')); }
                if (cmd.command_type === 'stop_global_boss') { bossActive = false; document.getElementById('bossOverlay')?.classList.remove('show'); activeAbuseEffects = activeAbuseEffects.filter(feature => feature !== 'global_boss'); showToast('Босс остановлен администратором.'); }
            })
            .on('postgres_changes', { event: '*', schema: 'public', table: 'active_abuse' }, () => {
                loadActiveAbuse();
            })
            .subscribe();
    }

    function stopStarRain() {
        if (starRainInterval) clearInterval(starRainInterval);
        starRainInterval = null;
    }

    function startStarRain(notify = true, startedAt = Date.now()) {
        if (starRainInterval) return;
        const maxDuration = 10000; // 50 drops at 200 ms, as in the original self-ending event
        const elapsed = Math.max(0, Date.now() - startedAt);
        if (elapsed >= maxDuration) {
            activeAbuseEffects = activeAbuseEffects.filter(feature => feature !== 'star_rain');
            stopStarRain();
            return;
        }
        if (notify) showToast('🌟 ЗВЕЗДНЫЙ ДОЖДЬ НАЧАЛСЯ!');
        const endAt = startedAt + maxDuration;
        starRainInterval = setInterval(() => {
            if (!activeAbuseEffects.includes('star_rain') || Date.now() >= endAt) {
                activeAbuseEffects = activeAbuseEffects.filter(feature => feature !== 'star_rain');
                stopStarRain();
                return;
            }
            const star = document.createElement('div');
            star.className = 'meteor'; star.innerText = '⭐';
            star.style.left = Math.random() * window.innerWidth + 'px'; star.style.top = '-50px'; star.style.fontSize = '30px'; star.style.cursor = 'pointer'; star.style.position = 'fixed'; star.style.zIndex = '99999';
            document.body.appendChild(star);
            const duration = 2000 + Math.random() * 2000;
            star.animate([{ transform: 'translateY(0) rotate(0deg)' }, { transform: 'translateY(100vh) rotate(360deg)' }], { duration, iterations: 1, easing: 'linear' });
            star.onclick = () => { stars += 1; totalStarsEarned += 1; updateUI(); saveGame(); playBuySound(); star.remove(); };
            setTimeout(() => { if (star.parentNode) star.remove(); }, duration);
        }, 200);
    }

    // ===== ОСТАЛЬНАЯ ЛОГИКА ИГРЫ =====
    const ACHIEVEMENTS = [{ id: 'click1', name: 'Первый клик', desc: 'Сделай 1 клик', condition: () => totalClicks >= 1, points: 100, stars: 1 },{ id: 'click1000', name: 'Кликер-маньяк', desc: 'Сделай 1000 кликов', condition: () => totalClicks >= 1000, points: 5000, stars: 10 },{ id: 'neuron10', name: 'Новичок', desc: 'Купи 10 сетей', condition: () => purchasedCount >= 10, points: 1000, stars: 5 },{ id: 'neuron100', name: 'Коллекционер', desc: 'Купи 100 сетей', condition: () => purchasedCount >= 100, points: 50000, stars: 50 },{ id: 'neuron500', name: 'Сетевой магнат', desc: 'Купи 500 сетей', condition: () => purchasedCount >= 500, points: 500000, stars: 200 },{ id: 'prestige1', name: 'Перерождение', desc: 'Сделай первое перерождение', condition: () => prestigeLevel >= 1, points: 100000, stars: 100 },{ id: 'star100', name: 'Звездочёт', desc: 'Накопи 100 звёзд', condition: () => stars >= 100, points: 10000, stars: 0 },{ id: 'star1000', name: 'Галактика', desc: 'Накопи 1000 звёзд', condition: () => stars >= 1000, points: 100000, stars: 0 },{ id: 'boss', name: 'Босс', desc: 'Купи ВСЕ 2200 сетей', condition: () => purchasedCount >= 2200, points: 10000000, stars: 5000 },{ id: 'secret7777', name: 'Семь по семь', desc: 'Сделай 7777 кликов', condition: () => totalClicks >= 7777, points: 7777, stars: 77, secret: true },{ id: 'secret77neurons', name: 'Тайный архитектор', desc: 'Купи 77 нейросетей', condition: () => purchasedCount >= 77, points: 7700, stars: 70, secret: true },{ id: 'secretNight', name: 'Ночной разум', desc: 'Сделай 100 кликов с полуночи до 05:00', condition: () => new Date().getHours() < 5 && totalClicks >= 100, points: 10000, stars: 100, secret: true }];
    const neuralNames = ["Перцептрон","Нейро-искра","Сверточная","Рекуррентная","Трансформер","Квантовая","GPT-клик","Автокодировщик","DALL-E","Глубокий мозг","Gemini","Нейро-интерфейс","Claude 3","Мультивселенная","Midjourney","Легендарная","Сингулярность","Божественный ИИ","Нейро-Земля","ИИ-Солнце","Галактическая","Космическая","Сверхразум","ДНК-бота","Бесконечность","Лев","Тигр","Медведь","Волк","Лиса","Орёл","Сокол","Дельфин","Кит","Акула","Пантера","Ягуар","Леопард","Гепард","Зебра","Жираф","Слон","Носорог","Бегемот","Крокодил","Питон","Анаконда","Хамелеон","Игуана","Фламинго","Пингвин","Сова","Ястреб","Скорпион","Паук","Пицца","Бургер","Суши","Роллы","Рамен","Паста","Спагетти","Лазанья","Тирамису","Панна-котта","Крем-брюле","Макаронс","Эклер","Пончик","Круассан","Багет","Сыр","Ветчина","Колбаса","Бекон","Стейк","Гриль","Барбекю","Шашлык","Плов","Борщ","Оливье","Сельдь","Икра","Блины","Меркурий","Венера","Земля","Марс","Юпитер","Сатурн","Уран","Нептун","Плутон","Церера","Эрида","Макемаке","Хаумеа","Седна","Орк","Иксион","Варуна","Квавар","Фобос","Деймос","Ио","Европа","Ганимед","Каллисто","Титан","Рея","Япет","Мимас","Энцелад","Тритон","Mario","Link","Samus","Kirby","Fox","Pikachu","Charizard","Mewtwo","Cloud","Sephiroth","Sonic","Tails","Knuckles","Shadow","Master Chief","Cortana","Doom","Ryu","Ken","Chun-Li","Kratos","Atreus","Lara","Nathan","Ezio","Altair","Gordon","Freeman","Chell","Wheatley"];
    let upgrades = []; for (let i = 0; i < 2200; i++) { upgrades.push({ id: i, name: i < neuralNames.length ? neuralNames[i] : `Нейросеть #${i + 1}`, power: i === 0 ? 1 : 1 + Math.floor(i / 10), price: i === 0 ? 20 : Math.floor(20 * Math.pow(1.17, i)), purchased: i === 0 }); }
    let currentPage = 0, ITEMS_PER_PAGE = 20, totalPages = Math.ceil(upgrades.length / ITEMS_PER_PAGE);

    // ===== NEURAL GAME FEATURE SYSTEMS =====
    let evolutionLevel=Number(localStorage.getItem('ngEvolutionLevel')||0),activeMutation=localStorage.getItem('ngActiveMutation')||null,mutationOwned=JSON.parse(localStorage.getItem('ngMutationOwned')||'[]'),dailyTasksState=JSON.parse(localStorage.getItem('ngDailyTasks')||'{"date":"","tasks":[]}');
    const FEATURE_MUTATIONS=[{id:'swift',name:'Сверхскорость',icon:'⚡',desc:'+10% к очкам',mult:1.1},{id:'hyper',name:'Супермозг',icon:'🧠',desc:'+15% к очкам',mult:1.15},{id:'gold',name:'Золотые нейроны',icon:'💎',desc:'+20% к очкам',mult:1.2},{id:'shield',name:'Защитный импульс',icon:'🛡️',desc:'+5% к очкам',mult:1.05},{id:'auto',name:'Автосознание',icon:'🤖',desc:'+12% к очкам',mult:1.12}];
    const TECHNOLOGY_NODES=[
        {id:'quantum',name:'Квантовые вычисления',icon:'⚛️',description:'+5% к силе клика за уровень',baseCost:30000,growth:1.75,effect:'click'},
        {id:'parallel',name:'Параллельные ядра',icon:'🧩',description:'+8% к доходу помощников за уровень',baseCost:50000,growth:1.8,effect:'helpers'},
        {id:'genetic',name:'Генетическая оптимизация',icon:'🧬',description:'−6% к цене мутаций за уровень',baseCost:75000,growth:1.9,effect:'mutations'}
    ];
    let technologyTreeState={};
    try { technologyTreeState=JSON.parse(localStorage.getItem('ngTechnologyTree')||'{}')||{}; } catch(error) { console.warn('[TECH TREE] Повреждено сохранение дерева технологий:',error); }
    function getTechnologyLevel(id){return Math.max(0,Math.min(5,Math.floor(Number(technologyTreeState[id])||0)));}
    function saveTechnologyTree(){localStorage.setItem('ngTechnologyTree',JSON.stringify(technologyTreeState));}
    function getTechClickMultiplier(){return 1+getTechnologyLevel('quantum')*.05;}
    function getTechHelperMultiplier(){return 1+getTechnologyLevel('parallel')*.08;}
    function getMutationCost(){const base=5000+mutationOwned.length*2500;return Math.max(1000,Math.floor(base*(1-getTechnologyLevel('genetic')*.06)));}
    const LAB_EXPERIMENTS=[
        {id:'synaptic',name:'Синаптический разгон',icon:'⚡',description:'+25% к силе клика на 10 минут',cost:50000,duration:600000,effect:'click',multiplier:1.25},
        {id:'swarm',name:'Рой помощников',icon:'🤖',description:'+30% к доходу помощников на 10 минут',cost:75000,duration:600000,effect:'helpers',multiplier:1.3},
        {id:'genetic',name:'Генетическая стабилизация',icon:'🧬',description:'+15% к бонусу мутации на 10 минут',cost:100000,duration:600000,effect:'mutation',multiplier:1.15}
    ];
    let laboratoryState={};
    try { laboratoryState=JSON.parse(localStorage.getItem('ngLaboratory')||'{}')||{}; } catch(error) { console.warn('[LAB] Повреждено сохранение лаборатории:',error); }
    function saveLaboratory(){localStorage.setItem('ngLaboratory',JSON.stringify(laboratoryState));}
    function getLabMultiplier(effect){const now=Date.now();return LAB_EXPERIMENTS.filter(item=>item.effect===effect&&Number(laboratoryState[item.id]?.expiresAt)>now).reduce((value,item)=>value*item.multiplier,1);}
    function formatLabTime(milliseconds){const seconds=Math.max(0,Math.ceil(milliseconds/1000));return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');}
    function renderLaboratory(){
        const body=document.getElementById('laboratoryBody');
        if(!body)return;
        body.innerHTML=LAB_EXPERIMENTS.map(item=>{
            const expiresAt=Number(laboratoryState[item.id]?.expiresAt)||0,remaining=Math.max(0,expiresAt-Date.now()),active=remaining>0;
            return '<div class="lab-experiment"><div class="lab-experiment-head"><span>'+item.icon+'</span><div><b>'+item.name+'</b><small>'+item.description+'</small></div></div><div class="lab-experiment-footer"><span>'+(active?'Активно · '+formatLabTime(remaining):'Цена: '+formatNumber(item.cost)+' 🧠')+'</span><button class="modal-btn" data-lab="'+item.id+'" '+(active||points<item.cost?'disabled':'')+'>'+(active?'ЭКСПЕРИМЕНТ ИДЁТ':'ЗАПУСТИТЬ')+'</button></div></div>';
        }).join('');
        body.querySelectorAll('[data-lab]').forEach(button=>button.onclick=()=>{
            const item=LAB_EXPERIMENTS.find(experiment=>experiment.id===button.dataset.lab);
            if(!item||Number(laboratoryState[item.id]?.expiresAt)>Date.now()||points<item.cost)return;
            points-=item.cost;
            laboratoryState[item.id]={expiresAt:Date.now()+item.duration};
            saveLaboratory();
            saveGame();
            updateUI();
            renderLaboratory();
            showToast('🧪 Эксперимент запущен: '+item.name);
        });
    }
    function openLaboratory(){document.getElementById('laboratoryModal')?.classList.add('show');renderLaboratory();}
    const NEURO_CONTAINER_TYPES=[
        {id:'basic',name:'Обычный контейнер',icon:'📦',cost:25000,currency:'points',rates:{common:70,rare:25,epic:5,legendary:0}},
        {id:'advanced',name:'Продвинутый контейнер',icon:'🧰',cost:40,currency:'stars',rates:{common:0,rare:60,epic:32,legendary:8}},
        {id:'premium',name:'Легендарный контейнер',icon:'💠',cost:100,currency:'stars',rates:{common:0,rare:0,epic:70,legendary:30}}
    ];
    let neuroContainersState={inventory:{basic:0,advanced:0,premium:0},history:[]};
    try {
        const saved=JSON.parse(localStorage.getItem('ngNeuroContainers')||'{}');
        neuroContainersState={inventory:{basic:0,advanced:0,premium:0,...(saved.inventory||{})},history:Array.isArray(saved.history)?saved.history.slice(0,5):[]};
    } catch(error) { console.warn('[CONTAINERS] Повреждено сохранение контейнеров:',error); }
    function saveNeuroContainers(){localStorage.setItem('ngNeuroContainers',JSON.stringify(neuroContainersState));}
    function renderNeuroContainers(){
        const body=document.getElementById('neuroContainersBody');
        if(!body)return;
        body.innerHTML=NEURO_CONTAINER_TYPES.map(item=>{
            const count=Math.max(0,Number(neuroContainersState.inventory[item.id])||0);
            const balance=item.currency==='points'?points:stars;
            const costText=item.currency==='points'?formatNumber(item.cost)+' 🧠':item.cost+' ⭐';
            const rarityLabels={common:'обычная',rare:'редкая',epic:'эпическая',legendary:'легендарная'};
            return '<div class="neuro-container-card"><div class="neuro-container-head"><span>'+item.icon+'</span><div><b>'+item.name+'</b><small>Шанс наград: '+Object.entries(item.rates).filter(([,chance])=>chance>0).map(([rarity,chance])=>rarityLabels[rarity]+' '+chance+'%').join(' · ')+'</small></div></div><div class="neuro-container-inventory">В наличии: <strong>'+count+'</strong></div><div class="neuro-container-actions"><button class="modal-btn" data-buy-container="'+item.id+'" '+(balance<item.cost?'disabled':'')+'>Купить · '+costText+'</button><button class="modal-btn" data-open-container="'+item.id+'" '+(count<1?'disabled':'')+'>ОТКРЫТЬ</button></div></div>';
        }).join('')+(neuroContainersState.history.length?'<div class="container-history"><b>Последние находки</b>'+neuroContainersState.history.map(entry=>'<div>'+entry+'</div>').join('')+'</div>':'');
        body.querySelectorAll('[data-buy-container]').forEach(button=>button.onclick=()=>{
            const item=NEURO_CONTAINER_TYPES.find(container=>container.id===button.dataset.buyContainer);
            if(!item)return;
            if(item.currency==='points'){if(points<item.cost)return;points-=item.cost;}
            else {if(stars<item.cost)return;stars-=item.cost;}
            neuroContainersState.inventory[item.id]=(Number(neuroContainersState.inventory[item.id])||0)+1;
            saveNeuroContainers();saveGame();updateUI();renderNeuroContainers();
            showToast('📦 Контейнер куплен!');
        });
        body.querySelectorAll('[data-open-container]').forEach(button=>button.onclick=()=>{
            const item=NEURO_CONTAINER_TYPES.find(container=>container.id===button.dataset.openContainer);
            if(!item||(Number(neuroContainersState.inventory[item.id])||0)<1)return;
            const roll=Math.random()*100;let cursor=0,rarity='common';
            for(const candidate of ['common','rare','epic','legendary']){cursor+=item.rates[candidate]||0;if(roll<cursor){rarity=candidate;break;}}
            neuroContainersState.inventory[item.id]--;
            const rewards={common:{points:30000,stars:0},rare:{points:75000,stars:5},epic:{points:180000,stars:15},legendary:{points:450000,stars:50}};
            const reward=rewards[rarity];points+=reward.points;stars+=reward.stars;totalStarsEarned+=reward.stars;
            let bonus='';
            if(rarity==='epic'||rarity==='legendary'){
                const available=FEATURE_MUTATIONS.filter(m=>!mutationOwned.includes(m.id));
                if(available.length){const mutation=available[Math.floor(Math.random()*available.length)];mutationOwned.push(mutation.id);activeMutation=mutation.id;persistFeatures();bonus=' · мутация '+mutation.name;}
                else {const extraPoints=rarity==='legendary'?100000:40000;points+=extraPoints;bonus=' · +'+formatNumber(extraPoints)+'🧠 вместо мутации';}
            }
            if(rarity==='legendary'){
                laboratoryState.synaptic={expiresAt:Math.max(Date.now(),Number(laboratoryState.synaptic?.expiresAt)||0)+600000};
                saveLaboratory();bonus+=' · усиление клика в лаборатории +10 мин';
            }
            const rarityNames={common:'ОБЫЧНАЯ',rare:'РЕДКАЯ',epic:'ЭПИЧЕСКАЯ',legendary:'ЛЕГЕНДАРНАЯ'};
            const resultText=rarityNames[rarity]+': +'+formatNumber(reward.points)+'🧠 +'+reward.stars+'⭐'+bonus;
            neuroContainersState.history.unshift(resultText);neuroContainersState.history=neuroContainersState.history.slice(0,5);
            saveNeuroContainers();saveGame();updateUI();renderNeuroContainers();
            showToast('📦 '+resultText);
        });
    }
    function openNeuroContainers(){document.getElementById('neuroContainersModal')?.classList.add('show');renderNeuroContainers();}
    function featureToday(){return new Date().toISOString().slice(0,10);}
    function ensureDailyTasks(){if(dailyTasksState.date===featureToday()&&dailyTasksState.tasks.length)return;dailyTasksState={date:featureToday(),tasks:[{id:'clicks',title:'Сделай 100 кликов',target:100,progress:0,rewardPoints:5000,rewardStars:2,claimed:false},{id:'networks',title:'Купи 3 нейросети',target:3,progress:0,rewardPoints:12000,rewardStars:5,claimed:false},{id:'minutes',title:'Проведи в игре 10 минут',target:10,progress:0,rewardPoints:8000,rewardStars:3,claimed:false}]};}
    function persistFeatures(){localStorage.setItem('ngEvolutionLevel',String(evolutionLevel));localStorage.setItem('ngActiveMutation',activeMutation||'');localStorage.setItem('ngMutationOwned',JSON.stringify(mutationOwned));localStorage.setItem('ngDailyTasks',JSON.stringify(dailyTasksState));}
    function updateFeatureTaskProgress(id,n=1){ensureDailyTasks();const task=dailyTasksState.tasks.find(t=>t.id===id);if(task&&!task.claimed){task.progress=Math.min(task.target,task.progress+n);persistFeatures();if(document.getElementById('neuralFeaturesModal')?.classList.contains('show')&&document.getElementById('neuralFeatureTitle')?.textContent.includes('ЗАДАНИЯ'))renderDailyTasks();}}
    function renderDailyTasks(){ensureDailyTasks();document.getElementById('neuralFeatureTitle').textContent='🎯 ЕЖЕДНЕВНЫЕ ЗАДАНИЯ';const body=document.getElementById('neuralFeatureBody');body.innerHTML=dailyTasksState.tasks.map(t=>'<div class="feature-task"><b>'+t.title+'</b><div class="feature-progress"><span style="width:'+Math.floor(t.progress/t.target*100)+'%"></span></div><small>'+t.progress+'/'+t.target+'</small><button class="modal-btn" data-task="'+t.id+'" '+(t.claimed||t.progress<t.target?'disabled':'')+'>'+(t.claimed?'Получено':'Забрать награду')+'</button></div>').join('');body.querySelectorAll('[data-task]').forEach(b=>b.onclick=()=>{const t=dailyTasksState.tasks.find(x=>x.id===b.dataset.task);if(!t||t.claimed||t.progress<t.target)return;t.claimed=true;points+=t.rewardPoints;stars+=t.rewardStars;totalStarsEarned+=t.rewardStars;persistFeatures();saveGame();updateUI();renderDailyTasks();showToast('🎯 Награда за задание получена!');});}
    function renderEvolution(){document.getElementById('neuralFeatureTitle').textContent='🧠 ЭВОЛЮЦИЯ МОЗГА';const stages=['Нейрон','Развивающийся мозг','Продвинутый интеллект','Сверхразум','Нейросеть нового поколения','Сингулярность'];const cost=Math.floor(25000*Math.pow(2.1,evolutionLevel));const body=document.getElementById('neuralFeatureBody');body.innerHTML='<div class="feature-hero">🧠</div><h3>'+stages[evolutionLevel]+'</h3><p>Уровень '+evolutionLevel+'/5 · бонус +'+(evolutionLevel*5)+'%</p><p>Цена: '+(evolutionLevel===5?'Максимум':formatNumber(cost)+' 🧠')+'</p><button class="modal-btn" id="evoUpgrade" '+(evolutionLevel>=5||points<cost?'disabled':'')+'>ЭВОЛЮЦИОНИРОВАТЬ</button>';document.getElementById('evoUpgrade').onclick=()=>{if(evolutionLevel>=5||points<cost)return;points-=cost;evolutionLevel++;persistFeatures();saveGame();updateUI();renderEvolution();showToast('🧠 Эволюция повышена!');};}
    function renderMutations(){document.getElementById('neuralFeatureTitle').textContent='🧬 МУТАЦИИ МОЗГА';const choices=[...FEATURE_MUTATIONS].filter(m=>!mutationOwned.includes(m.id));const body=document.getElementById('neuralFeatureBody');const cost=getMutationCost();body.innerHTML='<p>Выбери новую мутацию. Цена: '+formatNumber(cost)+' 🧠</p><div class="mutation-grid">'+(choices.length?choices.slice(0,3).map(m=>'<div class="feature-task"><div class="feature-hero">'+m.icon+'</div><b>'+m.name+'</b><p>'+m.desc+'</p><button class="modal-btn" data-mut="'+m.id+'">ВЫБРАТЬ</button></div>').join(''):'<p>Все мутации уже открыты!</p>')+'</div><p>Активна: '+(FEATURE_MUTATIONS.find(m=>m.id===activeMutation)?.name||'нет')+'</p>';body.querySelectorAll('[data-mut]').forEach(b=>b.onclick=()=>{const m=FEATURE_MUTATIONS.find(x=>x.id===b.dataset.mut),price=getMutationCost();if(!m||mutationOwned.includes(m.id)||points<price){showToast('Недостаточно очков или мутация уже открыта');return;}points-=price;mutationOwned.push(m.id);activeMutation=m.id;persistFeatures();saveGame();updateUI();renderMutations();showToast('🧬 Мутация открыта и активирована!');});}
    function renderTechnologyTree(){
        const body=document.getElementById('technologyTreeBody');
        if(!body)return;
        body.innerHTML=TECHNOLOGY_NODES.map(node=>{
            const level=getTechnologyLevel(node.id),max=5,cost=Math.floor(node.baseCost*Math.pow(node.growth,level));
            const canUpgrade=level<max&&points>=cost;
            return '<div class="tech-node"><div class="tech-node-head"><span class="tech-node-icon">'+node.icon+'</span><div><b>'+node.name+'</b><small>'+node.description+'</small></div></div><div class="tech-node-progress"><span style="width:'+(level/max*100)+'%"></span></div><div class="tech-node-footer"><span>Уровень '+level+'/'+max+'</span><button class="modal-btn" data-tech="'+node.id+'" '+(canUpgrade?'':'disabled')+'>'+(level>=max?'МАКСИМУМ':'Исследовать · '+formatNumber(cost)+' 🧠')+'</button></div></div>';
        }).join('');
        body.querySelectorAll('[data-tech]').forEach(button=>button.onclick=()=>{
            const node=TECHNOLOGY_NODES.find(item=>item.id===button.dataset.tech);
            if(!node)return;
            const level=getTechnologyLevel(node.id),cost=Math.floor(node.baseCost*Math.pow(node.growth,level));
            if(level>=5||points<cost)return;
            points-=cost;
            technologyTreeState[node.id]=level+1;
            saveTechnologyTree();
            saveGame();
            updateUI();
            renderTechnologyTree();
            showToast('🌳 Технология улучшена: '+node.name);
        });
    }
    function openTechnologyTree(){document.getElementById('technologyTreeModal')?.classList.add('show');renderTechnologyTree();}
    function getFeatureMultiplier(){const mutationBonus=FEATURE_MUTATIONS.find(m=>m.id===activeMutation)?.mult||1;return (1+evolutionLevel*.05)*(1+(mutationBonus-1)*getLabMultiplier('mutation'));}
    function openFeature(kind){document.getElementById('neuralFeaturesModal').classList.add('show');if(kind==='tasks')renderDailyTasks();else if(kind==='evolution')renderEvolution();else renderMutations();}
    async function refreshVirusBattle(){const status=document.getElementById('virusBattleStatus');if(!supabaseClient){status.textContent='Нет подключения к серверу';return;}try{await supabaseClient.rpc('neural_virus_start');const r=await supabaseClient.from('neural_virus_events').select('*').order('id',{ascending:false}).limit(1).maybeSingle();if(r.error)throw r.error;const v=r.data;if(!v)return;status.textContent=v.is_defeated?'🏆 Вирус побеждён!':v.title+' · '+formatNumber(v.hp)+' / '+formatNumber(v.max_hp)+' HP';document.getElementById('virusHpFill').style.width=(v.hp/v.max_hp*100)+'%';const a=await supabaseClient.from('neural_virus_attacks').select('damage_total').eq('event_id',v.id);document.getElementById('virusBattleStats').textContent='Урон игроков: '+formatNumber((a.data||[]).reduce((s,x)=>s+Number(x.damage_total||0),0));document.getElementById('virusAttackBtn').disabled=!v.is_active;document.getElementById('virusClaimBtn').disabled=!v.is_defeated;}catch(e){status.textContent='Ошибка: '+e.message;}}
    async function attackGlobalVirus() {
        const button = document.getElementById('virusAttackBtn');
        if (!supabaseClient) { showToast('Нет подключения к серверу'); return; }
        if (button?.disabled) return;
        if (button) button.disabled = true;

        try {
            // getClickPower() уже учитывает бонусы эволюции и мутаций.
            const rawDamage = Number(getClickPower());
            const damage = Math.max(1, Math.min(100, Math.floor(Number.isFinite(rawDamage) ? rawDamage : 1)));
            const { data, error } = await supabaseClient.rpc('neural_virus_attack', {
                p_player_id: playerId,
                p_damage: damage
            });
            if (error) throw error;

            const result = Array.isArray(data) ? data[0] : data;
            const dealt = Number(result?.damage_dealt ?? damage);
            showToast('⚔️ Урон: ' + dealt);
        } catch (error) {
            const message = error?.message || 'Не удалось атаковать вирус';
            showToast('❌ ' + message);
            const status = document.getElementById('virusBattleStatus');
            if (status) status.textContent = 'Ошибка атаки: ' + message;
        } finally {
            await refreshVirusBattle();
        }
    }
    async function claimVirusReward(){const r=await supabaseClient.rpc('neural_virus_claim',{p_player_id:playerId});if(r.error){showToast(r.error.message);return;}const v=Array.isArray(r.data)?r.data[0]:r.data;if(v){points+=Number(v.reward_points);stars+=Number(v.reward_stars);totalStarsEarned+=Number(v.reward_stars);saveGame();updateUI();showToast('🏆 Награда получена!');}}
    document.getElementById('evolutionFeatureBtn').onclick=()=>openFeature('evolution');document.getElementById('dailyTasksBtn').onclick=()=>openFeature('tasks');document.getElementById('mutationFeatureBtn').onclick=()=>openFeature('mutations');document.getElementById('virusFeatureBtn').onclick=()=>{document.getElementById('virusBattleModal').classList.add('show');refreshVirusBattle();};document.getElementById('technologyTreeBtn').onclick=openTechnologyTree;document.getElementById('closeTechnologyTreeBtn').onclick=()=>document.getElementById('technologyTreeModal').classList.remove('show');document.getElementById('laboratoryBtn').onclick=openLaboratory;document.getElementById('closeLaboratoryBtn').onclick=()=>document.getElementById('laboratoryModal').classList.remove('show');document.getElementById('neuroContainersBtn').onclick=openNeuroContainers;document.getElementById('closeNeuroContainersBtn').onclick=()=>document.getElementById('neuroContainersModal').classList.remove('show');
    document.getElementById('closeNeuralFeatureBtn').onclick=()=>document.getElementById('neuralFeaturesModal').classList.remove('show');document.getElementById('closeVirusBattleBtn').onclick=()=>document.getElementById('virusBattleModal').classList.remove('show');document.getElementById('virusAttackBtn').onclick=attackGlobalVirus;document.getElementById('virusClaimBtn').onclick=claimVirusReward;
    setInterval(()=>{if(document.getElementById('virusBattleModal')?.classList.contains('show'))refreshVirusBattle();},5000);
    setInterval(()=>{if(document.getElementById('laboratoryModal')?.classList.contains('show'))renderLaboratory();},1000);
    function updateBrainEvolution() {
        const brain = document.getElementById('clickableObject');
        if (!brain) return;
        brain.classList.remove('evo-stage-1', 'evo-stage-2', 'evo-stage-3', 'evo-stage-4', 'evo-stage-5');
        if (purchasedCount < 200) brain.classList.add('evo-stage-1');
        else if (purchasedCount < 600) brain.classList.add('evo-stage-2');
        else if (purchasedCount < 1000) brain.classList.add('evo-stage-3');
        else if (purchasedCount < 1500) brain.classList.add('evo-stage-4');
        else brain.classList.add('evo-stage-5');
    }

    function renderShopNeurons() {
        const start = currentPage * ITEMS_PER_PAGE, end = Math.min(start + ITEMS_PER_PAGE, upgrades.length); let html = '';
        if (totalPages > 1) html += `<div class="pagination"><button class="page-btn" id="firstPageBtn">${t('first_page')}</button><button class="page-btn" id="prevPageBtn">${t('prev_page')}</button><span>${currentPage+1}/${totalPages}</span><button class="page-btn" id="nextPageBtn">${t('next_page')}</button><button class="page-btn" id="lastPageBtn">${t('last_page')}</button></div>`;
        for (let i = start; i < end; i++) {
            const u = upgrades[i];
            let finalPrice = u.price;
            if (saleData.active) finalPrice = Math.floor(finalPrice * (1 - saleData.discount_percent / 100));
            html += `<button type="button" class="shop-item ${u.purchased ? 'shop-item-purchased' : ''}" data-index="${i}" aria-pressed="${u.purchased ? 'true' : 'false'}"><span>${escapeHTML(u.name)} +${u.power}</span><span>${u.purchased ? '✅ КУПЛЕНО' : `💰 ${formatNumber(finalPrice)}`}</span></button>`;
        }
        if (totalPages > 1) html += `<div class="pagination"><button class="page-btn" id="firstPageBtn2">${t('first_page')}</button><button class="page-btn" id="prevPageBtn2">${t('prev_page')}</button><span>${currentPage+1}/${totalPages}</span><button class="page-btn" id="nextPageBtn2">${t('next_page')}</button><button class="page-btn" id="lastPageBtn2">${t('last_page')}</button></div>`;
        const shopContainer = document.getElementById('shopNeurons');
        // Магазин может быть не смонтирован, когда покупка завершилась из другого окна.
        // Не прерываем покупку и обновление прогресса из-за отсутствующего контейнера.
        if (!shopContainer) return;
        shopContainer.innerHTML = html;
        // Единая обработка кликов на уровне document в capture-фазе.
        // Срабатывает даже если обработчики промежуточных элементов блокируют событие.
        if (!document._neuronShopClickHandlerInstalled) {
            document._neuronShopClickHandlerInstalled = true;
            document.addEventListener('click', function neuronShopClickHandler(event) {
                const target = event.target instanceof Element ? event.target : event.target?.parentElement;
                const button = target?.closest('#shopNeurons button.shop-item[data-index]');
                if (!button) return;
                const index = Number(button.getAttribute('data-index'));
                if (!Number.isInteger(index) || index < 0 || index >= upgrades.length) return;
                event.preventDefault();
                event.stopImmediatePropagation();
                const upgrade = upgrades[index];
                if (!upgrade) return;
                if (upgrade.purchased === true) {
                    showToast(`✅ Нейросеть уже куплена: ${upgrade.name}`);
                    return;
                }
                buyUpgrade(index, button);
            }, true);
        }
        ['firstPageBtn', 'firstPageBtn2'].forEach(id => document.getElementById(id)?.addEventListener('click', () => { currentPage = 0; renderShopNeurons(); }));
        ['lastPageBtn', 'lastPageBtn2'].forEach(id => document.getElementById(id)?.addEventListener('click', () => { currentPage = totalPages - 1; renderShopNeurons(); }));
        ['prevPageBtn', 'prevPageBtn2'].forEach(id => document.getElementById(id)?.addEventListener('click', () => { if (currentPage > 0) { currentPage--; renderShopNeurons(); } }));
        ['nextPageBtn', 'nextPageBtn2'].forEach(id => document.getElementById(id)?.addEventListener('click', () => { if (currentPage < totalPages - 1) { currentPage++; renderShopNeurons(); } }));
    }

    function renderShopHelpers() {
        const container = document.getElementById('shopHelpers'); if (!container) return; let html = '';
        helpers.forEach(h => {
            const upgradePrice = Math.floor(h.basePrice * 1.5 * h.level);
            if (!h.bought) { html += `<div class="skin-item" data-id="${h.id}"><div class="skin-info"><div class="skin-name">${h.emoji} ${h.name}</div><div class="skin-mult">+${h.power} кликов/сек</div><div class="skin-price">💰 ${formatNumber(h.basePrice)}</div></div><button class="skin-btn helpers-buy-btn" data-id="${h.id}" style="background:#4caf50;">${t('helpers_buy')}</button></div>`; }
            else { html += `<div class="skin-item active" data-id="${h.id}"><div class="skin-info"><div class="skin-name">${h.emoji} ${h.name} (${t('helpers_level')} ${h.level})</div><div class="skin-mult">+${h.power * h.level} кликов/сек</div><div class="skin-price">💰 ${formatNumber(upgradePrice)}</div></div><button class="skin-btn helpers-up-btn" data-id="${h.id}" style="background:#ffaa00;">${t('helpers_upgrade')}</button></div>`; }
        });
        container.innerHTML = html;
        document.querySelectorAll('.helpers-buy-btn').forEach(btn => { btn.onclick = (e) => { const id = parseInt(e.target.dataset.id); const h = helpers[id]; if (points >= h.basePrice) { points -= h.basePrice; h.bought = true; updateUI(); saveGame(); renderShopHelpers(); showToast('✅ Помощник куплен!'); } else showToast(t('not_enough')); }; });
        document.querySelectorAll('.helpers-up-btn').forEach(btn => { btn.onclick = (e) => { const id = parseInt(e.target.dataset.id); const h = helpers[id]; const price = Math.floor(h.basePrice * 1.5 * h.level); if (points >= price) { points -= price; h.level++; updateUI(); saveGame(); renderShopHelpers(); showToast('✅ Прокачано!'); } else showToast(t('not_enough')); }; });
    }

    function renderShopSkins() {
        const container = document.getElementById('shopSkins'); if (!container) return; let html = '';
        SKINS.forEach(skin => {
            const isUnlocked = purchasedSkins.includes(skin.id) || skin.id === 'normal' || (skin.id === 'halloween' && isHalloween());
            const isEquipped = currentSkin === skin.id;
            const priceText = (skin.id === 'halloween' && isHalloween()) ? t('skin_event_free') : (skin.price > 0 ? `💰 ${skin.price}⭐` : t('skin_free'));
            const nameText = t('skin_' + skin.id); const emoji = skin.id === 'halloween' ? '🎃' : (skin.id === 'amethyst' ? '💎' : '🧠');
            let btnText = isEquipped ? t('skin_equipped') : (isUnlocked ? t('skin_equip') : `${t('skin_buy')}${skin.price}⭐`);
            let btnStyle = isEquipped ? 'background:#555; color:#aaa;' : (isUnlocked ? 'background:#4caf50;' : 'background:#ffaa00;');
            html += `<div class="skin-item ${isEquipped ? 'active' : ''}" data-id="${skin.id}"><div class="skin-info"><div class="skin-name">${nameText} ${emoji}</div><div class="skin-mult">${t('skin_mult')}${skin.mult}</div><div class="skin-price">${priceText}</div></div><button class="skin-btn" style="${btnStyle}" data-action="${isEquipped ? 'none' : (isUnlocked ? 'equip' : 'buy')}">${btnText}</button></div>`;
        });
        container.innerHTML = html;
        document.querySelectorAll('#shopSkins .skin-btn').forEach(btn => { btn.addEventListener('click', (e) => { e.stopPropagation(); const id = e.target.closest('.skin-item').dataset.id; if (btn.dataset.action === 'equip') { currentSkin = id; localStorage.setItem('currentSkin', id); applySkin(); saveGame(); showToast(t('skin_equipped_toast')); renderShopSkins(); } else if (btn.dataset.action === 'buy') buySkin(id); }); });
    }

    function buySkin(id) { const skin = SKINS.find(s => s.id === id); if (!skin) return; if (stars < skin.price) { showToast(`❌ ${t('need_stars')} ${skin.price}⭐`); return; } stars -= skin.price; purchasedSkins.push(id); localStorage.setItem('purchasedSkins', JSON.stringify(purchasedSkins)); currentSkin = id; localStorage.setItem('currentSkin', id); updateUI(); applySkin(); saveGame(); renderShopSkins(); showToast(`✅ ${t('skin_' + skin.id)} ${t('skin_bought')}`); playBuySound(); }
    const CUSTOM_BRAIN_PHOTO_KEY = 'customBrainPhotoV1';
    function applyCustomBrainPhoto() {
        const brain = document.getElementById('clickableObject');
        if (!brain) return;
        const savedPhoto = localStorage.getItem(CUSTOM_BRAIN_PHOTO_KEY);
        let image = brain.querySelector('.custom-brain-photo');
        if (savedPhoto) {
            if (!image) {
                image = document.createElement('img');
                image.className = 'custom-brain-photo';
                image.alt = 'Выбранное изображение мозга';
                image.draggable = false;
                brain.prepend(image);
            }
            if (image.src !== savedPhoto) image.src = savedPhoto;
            brain.classList.add('has-custom-image');
        } else {
            image?.remove();
            brain.classList.remove('has-custom-image');
        }
        const resetBtn = document.getElementById('resetBrainPhotoBtn');
        if (resetBtn) resetBtn.hidden = !savedPhoto;
    }
    function applySkin() {
        const brain = document.getElementById('clickableObject');
        if (!brain) return;
        brain.classList.remove('skin-normal', 'skin-halloween', 'skin-amethyst');
        brain.classList.add('skin-' + currentSkin);
        const emoji = document.getElementById('brainEmoji');
        const hasCustomPhoto = !!localStorage.getItem(CUSTOM_BRAIN_PHOTO_KEY);
        if (emoji) {
            if (hasCustomPhoto || currentSkin === 'amethyst') emoji.style.display = 'none';
            else { const brainText = emoji.firstChild; if (brainText && brainText.nodeType === Node.TEXT_NODE) brainText.nodeValue = currentSkin === 'halloween' ? '🎃' : '🧠'; emoji.style.display = 'block'; }
        }
        applyCustomBrainPhoto();
        updateBrainEvolution();
    }
    async function saveCustomBrainPhoto(file) {
        if (!file || !file.type.startsWith('image/')) throw new Error('Выбери файл изображения.');
        if (file.size > 8 * 1024 * 1024) throw new Error('Исходное фото должно быть меньше 8 МБ.');
        let bitmap;
        try { bitmap = await createImageBitmap(file); }
        catch (_) { throw new Error('Не удалось открыть это изображение.'); }
        try {
            const maxSide = 512, scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(bitmap.width * scale));
            canvas.height = Math.max(1, Math.round(bitmap.height * scale));
            const ctx = canvas.getContext('2d');
            if (!ctx) throw new Error('Браузер не поддерживает обработку фото.');
            ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
            const dataUrl = canvas.toDataURL('image/webp', 0.82);
            if (dataUrl.length > 650000) throw new Error('Фото слишком большое после обработки. Выбери другое.');
            localStorage.setItem(CUSTOM_BRAIN_PHOTO_KEY, dataUrl);
            applySkin();
            showToast('📷 Фото мозга обновлено!');
        } finally { bitmap.close?.(); }
    }
    function getSkinMultiplier() { return SKINS.find(s => s.id === currentSkin)?.mult || 1; }
    function buyUpgrade(index, clickedButton = null) {
        const u = upgrades[index];
        if (!u) return;
        if (u.purchased) { showToast(`✅ Уже куплено: ${u.name}`); return; }
        let finalPrice = u.price;
        if (saleData.active) finalPrice = Math.floor(finalPrice * (1 - saleData.discount_percent / 100));
        if (points < finalPrice) { showToast(t('not_enough')); return; }
        points -= finalPrice;
        u.purchased = true;
        purchasedCount = upgrades.filter(item => item.purchased === true).length;
         updateFeatureTaskProgress('networks');
        try {
            saveGame();
        } catch (saveError) {
            console.error('Не удалось сохранить покупку нейросети:', saveError);
            points += finalPrice;
            u.purchased = false;
            purchasedCount = upgrades.filter(item => item.purchased === true).length;
            showToast('❌ Не удалось сохранить покупку');
            return;
        }
        updateUI();
        // Обновляем именно ту кнопку, по которой нажал игрок.
        // В DOM могут быть скрытые/дублирующиеся контейнеры магазина, поэтому
        // поиск через document.getElementById/querySelector может обновить не ту копию.
        if (clickedButton?.isConnected) {
            clickedButton.classList.add('shop-item-purchased');
            clickedButton.setAttribute('aria-pressed', 'true');
            const labels = clickedButton.querySelectorAll('span');
            if (labels.length > 1) labels[1].textContent = '✅ КУПЛЕНО';
            clickedButton.disabled = true;
        }
        renderShopNeurons();
        updateBrainEvolution();
        showToast(`✅ Нейросеть куплена: ${u.name}`);
        playBuySound();
    }
    function buyAllAvailable() { const list = upgrades.map((u, i) => ({ u, i })).filter(x => !x.u.purchased).sort((a, b) => a.u.price - b.u.price); let bought = 0; for (const item of list) { let finalPrice = item.u.price; if (saleData.active) finalPrice = Math.floor(finalPrice * (1 - saleData.discount_percent / 100)); if (points >= finalPrice) { points -= finalPrice; item.u.purchased = true; bought++; } else break; } if (bought > 0) { purchasedCount = upgrades.filter(u => u.purchased).length; updateUI(); renderShopNeurons(); saveGame(); showToast(`💰 ${t('bought_count')}: ${bought}!`); playBuySound(); } else showToast(t('not_enough')); }

    const EXCHANGES = [{ id: 'exNew', type: 'pointsToStars', cost: 10, reward: 1, label: '10🧠 = 1⭐' },{ id: 'ex1', type: 'starsToPoints', cost: 500, reward: 10000000, label: '500⭐ = 10M🧠' },{ id: 'ex2', type: 'starsToPoints', cost: 450, reward: 1000000, label: '450⭐ = 1M🧠' },{ id: 'ex3', type: 'starsToPoints', cost: 250, reward: 100000, label: '250⭐ = 100K🧠' },{ id: 'ex4', type: 'pointsToStars', cost: 1000000, reward: 100, label: '1M🧠 = 100⭐' },{ id: 'soon', type: 'soon', label: 'soon', disabled: true }];
    function renderShopStars() { const container = document.getElementById('shopStars'); if (!container) return; let html = ''; EXCHANGES.forEach(ex => { html += `<div class="${ex.disabled ? 'exchange-item disabled' : 'exchange-item'}" data-ex="${ex.id}">${ex.disabled ? t('soon') : ex.label}</div>`; }); container.innerHTML = html; document.querySelectorAll('#shopStars .exchange-item').forEach(el => { const ex = EXCHANGES.find(e => e.id === el.dataset.ex); if (ex && !ex.disabled) el.addEventListener('click', () => doExchange(ex)); else el.addEventListener('click', () => showToast(t('soon_feature'))); }); }
    function doExchange(ex) { if (ex.type === 'starsToPoints') { if (stars < ex.cost) { showToast(`❌ ${t('need_stars')} ${ex.cost}⭐`); return; } stars -= ex.cost; points += ex.reward; updateUI(); saveGame(); showToast(`✅ -${ex.cost}⭐ → +${formatNumber(ex.reward)}🧠`); } else { if (points < ex.cost) { showToast(`❌ ${t('need_points')} ${formatNumber(ex.cost)}🧠`); return; } points -= ex.cost; stars += ex.reward; totalStarsEarned += ex.reward; updateUI(); saveGame(); showToast(`✅ -${formatNumber(ex.cost)}🧠 → +${ex.reward}⭐`); } playBuySound(); }

    async function renderShopRewards() {
        const box=document.getElementById('shopRewards'); if(!box) return;
        box.innerHTML='Загрузка подарков...';
        try {
            const data=await callGameAdmin({action:'get_available_gifts'});
            const gifts=data.gifts||[];
            if(!gifts.length){box.textContent='Пока нет глобальных подарков.';return;}
            const rewardLabels = { points: '🧠 Очки', stars: '⭐ Звёзды', data_crystals: '💠 Data Crystals' };
            box.innerHTML=gifts.map(g=>{
                const rewardItems = Object.entries(g.rewards || {}).filter(([key,value]) => Number(value)>0).map(([key,value])=>'<span class="neural-reward-chip">'+(rewardLabels[key]||escapeHTML(key))+': <b>+'+formatNumber(Number(value))+'</b></span>').join('');
                return '<article class="neural-reward-card"><div class="neural-reward-title">🎁 '+escapeHTML(g.title)+'</div><p>'+escapeHTML(g.message||'')+'</p><div class="neural-reward-values">'+rewardItems+'</div><button type="button" class="neural-reward-claim" data-claim-gift="'+g.id+'">🎁 ПОЛУЧИТЬ</button></article>';
            }).join('');
            box.querySelectorAll('[data-claim-gift]').forEach(btn=>btn.onclick=async()=>{btn.disabled=true;try{const result=await callGameAdmin({action:'claim_global_gift',gift_id:Number(btn.dataset.claimGift),player_id:playerId});applyServerReward(result.rewards);btn.textContent='Получено ✓';showToast('🎁 Подарок получен! '+(result.message||''));}catch(e){btn.disabled=false;showToast('❌ '+(e.message||'Не удалось получить подарок.'));}});
        } catch(error) { box.textContent='Не удалось загрузить подарки: '+(error.message||'ошибка'); }
    }

    function switchShopTab(tab) {
        const tn = document.querySelector('.shop-tab[data-tab="neurons"]'), th = document.querySelector('.shop-tab[data-tab="helpers"]'), ts = document.querySelector('.shop-tab[data-tab="stars"]'), tk = document.querySelector('.shop-tab[data-tab="skins"]'), tr = document.querySelector('.shop-tab[data-tab="rewards"]');
        const ln = document.getElementById('shopNeurons'), lh = document.getElementById('shopHelpers'), ls = document.getElementById('shopStars'), lk = document.getElementById('shopSkins'), lr = document.getElementById('shopRewards'), bb = document.getElementById('buyAllBtn');
        [tn, th, ts, tk, tr].forEach(t2 => t2?.classList.remove('active')); [ln, lh, ls, lk, lr].forEach(l => { if (l) l.style.display = 'none'; }); if (bb) bb.style.display = 'none';
        if (tab === 'helpers') { th?.classList.add('active'); if (lh) lh.style.display = 'block'; renderShopHelpers(); }
        else if (tab === 'stars') { ts?.classList.add('active'); if (ls) ls.style.display = 'block'; renderShopStars(); }
        else if (tab === 'skins') { tk?.classList.add('active'); if (lk) lk.style.display = 'block'; renderShopSkins(); }
        else if (tab === 'rewards') { tr?.classList.add('active'); if (lr) lr.style.display = 'block'; renderShopRewards(); }
        else { tn?.classList.add('active'); if (ln) ln.style.display = 'block'; if (bb) bb.style.display = ''; renderShopNeurons(); }
    }

    const ROULETTE_PRIZES = [{ emoji: '💰', type: 'points', min: 100000, max: 1000000 },{ emoji: '⭐', type: 'stars', min: 50, max: 200 },{ emoji: '🧠', type: 'points', min: 5000000, max: 25000000 },{ emoji: '🌟', type: 'stars', min: 10, max: 50 },{ emoji: '⚡', type: 'boost', duration: 15 * 60 * 1000 },{ emoji: '🎁', type: 'nothing' },{ emoji: '💥', type: 'points', min: 100000000, max: 500000000 },{ emoji: '👑', type: 'stars', min: 2000, max: 5000 }];
    function openRoulette() { document.getElementById('rouletteOverlay')?.classList.add('show'); }
    function spinRoulette() {
        if (rouletteSpinning) return;
        const wheel = document.getElementById('rouletteWheel');
        const slots = wheel ? Array.from(wheel.querySelectorAll('.roulette-slot')) : [];
        const btn = document.getElementById('rouletteSpinBtn');
        if (slots.length !== ROULETTE_PRIZES.length) { showToast('❌ Ошибка рулетки: проверьте призы.'); return; }
        if (stars < rouletteCost) { showToast(t('roulette_no_stars')); return; }
        rouletteSpinning = true;
        stars -= rouletteCost;
        if (btn) { btn.disabled = true; btn.innerText = t('roulette_spinning'); }
        slots.forEach(slot => slot.classList.remove('win'));
        updateUI(); saveGame();
        let step = 0;
        const finalIdx = Math.floor(Math.random() * slots.length);
        const totalSteps = 30 + finalIdx;
        const timer = setInterval(() => {
            slots.forEach(slot => slot.classList.remove('win'));
            slots[step % slots.length].classList.add('win');
            step++;
            playClickSound();
            if (step >= totalSteps) {
                clearInterval(timer);
                slots.forEach(slot => slot.classList.remove('win'));
                slots[finalIdx].classList.add('win');
                giveRoulettePrize(finalIdx);
                rouletteSpinning = false;
                if (btn) { btn.disabled = false; btn.innerText = t('roulette_spin'); }
            }
        }, 90);
    }
    function giveRoulettePrize(idx) {
        const emoji = document.querySelectorAll('#rouletteWheel .roulette-slot')[idx]?.innerText || '🎁'; let p = ROULETTE_PRIZES.find(x => x.emoji === emoji) || ROULETTE_PRIZES[0]; let msg = '';
        if (p.type === 'points') { const a = Math.floor(p.min + Math.random() * (p.max - p.min)); points += a; msg = `+${formatNumber(a)}🧠`; if (emoji === '💥') showJackpot(); }
        else if (p.type === 'stars') { const a = Math.floor(p.min + Math.random() * (p.max - p.min)); stars += a; totalStarsEarned += a; msg = `+${formatNumber(a)}⭐`; if (emoji === '👑') showJackpot(); }
        else if (p.type === 'nothing') { msg = t('roulette_nothing'); }
        else if (p.type === 'boost') { boostEndTime = Date.now() + p.duration; updateBoostUI(); updateBoostTimersPanel(); msg = `⚡ Буст X5 (15 мин)!`; }
        updateUI(); saveGame(); if (p.type !== 'nothing') showToast(`${t('roulette_win')}: ${emoji} ${msg}`); else showToast(msg); playBuySound();
    }
    function showJackpot() { showToast(t('roulette_jackpot')); document.body.style.filter = 'brightness(1.5) contrast(1.2)'; setTimeout(() => document.body.style.filter = '', 400); playBuySound(); setTimeout(playBuySound, 150); setTimeout(playBuySound, 300); }

    function isBoostActive() { return Date.now() < boostEndTime; } function getBoostRemaining() { return Math.max(0, boostEndTime - Date.now()); } function isBirthdayBoostActive() { return Date.now() < birthdayBoostEndTime; } function isMarch8BoostActive() { return Date.now() < march8BoostEndTime; } function isX10BoostActive() { return Date.now() < x10BoostEndTime; }
    function updateBoostUI() { const btn = document.getElementById('boostBtn'); if (!btn) return; if (isBoostActive()) { const ms = getBoostRemaining(); btn.innerText = `${t('boost_active')} ${Math.floor(ms / 60000)}:${Math.floor((ms % 60000) / 1000).toString().padStart(2, '0')}`; btn.classList.add('active'); } else { btn.innerText = t('boost'); btn.classList.remove('active'); } updateBoostTimersPanel(); }
    function updateBoostTimersPanel() {
        const panel = document.getElementById('boostTimerPanel');
        if (!panel) return;
        let html = '';
        const formatBoostTime = (ms) => {
            const totalSeconds = Math.ceil(Math.max(0, ms) / 1000);
            const hours = Math.floor(totalSeconds / 3600);
            const minutes = Math.floor((totalSeconds % 3600) / 60);
            const seconds = totalSeconds % 60;
            return hours > 0
                ? `${hours}:${String(minutes).padStart(2,'0')}:${String(seconds).padStart(2,'0')}`
                : `${String(minutes).padStart(2,'0')}:${String(seconds).padStart(2,'0')}`;
        };
        if (isBoostActive()) html += `<div class="boost-timer-item">⚡ БУСТ ×5 · ${formatBoostTime(getBoostRemaining())}</div>`;
        if (isBirthdayBoostActive()) html += `<div class="boost-timer-item">🎂 ×10 · ${formatBoostTime(birthdayBoostEndTime - Date.now())}</div>`;
        if (isMarch8BoostActive()) html += `<div class="boost-timer-item">🌷 ×15 · ${formatBoostTime(march8BoostEndTime - Date.now())}</div>`;
        if (isX10BoostActive()) html += `<div class="boost-timer-item">🧠 ×10 · ${formatBoostTime(x10BoostEndTime - Date.now())}</div>`;
        panel.innerHTML = html;
        panel.classList.toggle('hidden', !html);
        panel.style.setProperty('position', 'fixed', 'important');
        panel.style.setProperty('left', '12px', 'important');
        panel.style.setProperty('bottom', '12px', 'important');
        panel.style.setProperty('z-index', '2147483647', 'important');
        panel.style.setProperty('display', html ? 'flex' : 'none', 'important');
        panel.style.setProperty('visibility', html ? 'visible' : 'hidden', 'important');
        panel.style.setProperty('opacity', html ? '1' : '0', 'important');
    }
    function startBoostTimer() { if (boostInterval) clearInterval(boostInterval); updateBoostUI(); boostInterval = setInterval(() => { if (isBoostActive() || isBirthdayBoostActive() || isMarch8BoostActive() || isX10BoostActive()) updateBoostTimersPanel(); if (isBoostActive()) updateBoostUI(); else if (boostEndTime > 0) { boostEndTime = 0; showToast(t('boost_ended')); updateUI(); } }, 1000); }
    function buyBoost() { if (isBoostActive()) { showToast(t('boost_already')); return; } if (stars < BOOST_PRICE) { showToast(`❌ ${t('need_stars')} ${BOOST_PRICE}⭐`); return; } stars -= BOOST_PRICE; boostEndTime = Date.now() + BOOST_DURATION; updateUI(); updateBoostUI(); updateBoostTimersPanel(); saveGame(); showToast(t('boost_activated')); playBuySound(); }
    function updateAutoClickerUI() { const btn = document.getElementById('autoclickerBtn'); if (!btn) return; if (autoclickerBought) { btn.innerText = t('autoclicker_active'); btn.classList.add('active'); btn.style.background = 'linear-gradient(145deg, #2e7d32, #1a5a20)'; btn.style.borderColor = '#66cc66'; } else { btn.innerText = t('autoclicker'); btn.classList.remove('active'); btn.style.background = ''; btn.style.borderColor = ''; } }
    function buyAutoclicker() { if (autoclickerBought) { showToast(t('autoclicker_bought')); return; } if (stars < AUTOCLICKER_PRICE) { showToast(t('autoclicker_no_stars')); return; } stars -= AUTOCLICKER_PRICE; autoclickerBought = true; startAutoclicker(); updateAutoClickerUI(); updateUI(); saveGame(); showToast(t('autoclicker_bought')); playBuySound(); }
    function startAutoclicker() { if (autoclickerInterval) clearInterval(autoclickerInterval); if (!autoclickerBought) return; let rate = 10; if (autoclickerRateBonus > 0) rate = autoclickerRateBonus; autoclickerInterval = setInterval(() => { points += getClickPower(); totalClicks++; sessionClicks++; updateUI(); }, 1000 / rate); }
    setInterval(() => { let passive = 0; helpers.forEach(h => { if(h.bought) passive += (h.power * h.level); }); passive *= getCoreGlobalMultiplier() * (1 + neuralCoreHelperRank * 0.05) * (1 + coreEnergyResonanceRank * 0.02) * getTechHelperMultiplier() * getLabMultiplier('helpers') * (dcShopOwned.helperCore ? 1.20 : 1); if(passive > 0) { points += passive; updateUI(); } }, 1000);

    function canGetDailyGift() { return localStorage.getItem('dailyGiftDate') !== featureToday(); }
    async function claimDailyGift() {
        if (!supabaseClient || !window.authUserId) { showToast('❌ Нет защищённого подключения'); return; }
        const btn = document.getElementById('dailyGiftBtn');
        if (btn) btn.disabled = true;
        try {
            const { data, error } = await supabaseClient.rpc('claim_daily_gift');
            if (error) throw error;
            const result = Array.isArray(data) ? data[0] : data;
            if (!result || result.claimed !== true) { localStorage.setItem('dailyGiftDate', featureToday()); showToast(t('daily_gift_already')); updateDailyGiftUI(); return; }
            const rp = Number(result.reward_points), rs = Number(result.reward_stars), streak = Number(result.streak);
            if (!Number.isSafeInteger(rp) || !Number.isSafeInteger(rs) || streak < 1 || streak > 7) throw new Error('Некорректный ответ сервера');
            localStorage.setItem('dailyGiftDate', featureToday());
            localStorage.setItem('dailyGiftStreak', String(streak));
            points += rp; stars += rs; totalStarsEarned += rs;
            updateUI(); saveGame();
            showToast('🎁 Серия ' + streak + '/7: +' + formatNumber(rp) + '🧠 +' + rs + '⭐');
            playBuySound(); updateDailyGiftUI();
        } catch (error) { console.error('[DAILY GIFT] Claim failed:', error); showToast('❌ Не удалось получить подарок: ' + (error.message || 'ошибка')); }
        finally { if (btn) btn.disabled = false; }
    }
    function updateDailyGiftUI() { const btn = document.getElementById('dailyGiftBtn'); if (!btn) return; if (canGetDailyGift()) { btn.style.opacity = '1'; btn.style.animation = 'dailyGiftPulse 1.5s ease-in-out infinite'; } else { btn.style.opacity = '0.5'; btn.style.animation = 'none'; } }

    function checkAchievements() { let newUnlocked = false; ACHIEVEMENTS.forEach(ach => { if (!unlockedAchievements.includes(ach.id) && ach.condition()) { unlockedAchievements.push(ach.id); points += ach.points; stars += ach.stars; totalStarsEarned += ach.stars; newUnlocked = true; showToast(`${t('ach_unlocked')} ${ach.name}`); playBuySound(); } }); if (newUnlocked) { localStorage.setItem('neuralAch', JSON.stringify(unlockedAchievements)); renderAchievements(); } }
    function renderAchievements() { const list = document.getElementById('achList'); if (!list) return; let html = ''; ACHIEVEMENTS.forEach(ach => { const isUnlocked = unlockedAchievements.includes(ach.id); const hidden = ach.secret && !isUnlocked; html += `<div class="${isUnlocked ? 'ach-item unlocked' : 'ach-item locked'}"><div class="ach-info"><div class="ach-name">${isUnlocked ? '🏆' : '🔒'} ${hidden ? 'Секретное достижение' : ach.name}</div><div class="ach-desc">${hidden ? 'Условия неизвестны' : ach.desc}</div></div><div class="ach-reward">${hidden ? '???' : '+' + formatNumber(ach.points) + '🧠 +' + ach.stars + '⭐'}</div></div>`; }); list.innerHTML = html; }
    function spawnMeteor() { const el = document.createElement('div'); el.className = 'meteor'; el.innerText = '📢'; const startY = Math.random() * (window.innerHeight - 100); el.style.top = startY + 'px'; el.style.left = '-100px'; document.body.appendChild(el); el.addEventListener('click', () => { points += 5000; updateUI(); saveGame(); showToast(`${t('meteor_win')}5000🧠`); playBuySound(); el.remove(); }); let pos = -100; const int = setInterval(() => { pos += 6; el.style.left = pos + 'px'; if (pos > window.innerWidth + 50) { clearInterval(int); el.remove(); } }, 30); }
    function spawnPet() { const pet = document.getElementById('pet'); if (!pet || !pet.classList.contains('hidden')) return; pet.classList.remove('hidden'); pet.style.left = '-50px'; pet.style.top = (Math.random() * 60 + 20) + '%'; let pos = -50; const int = setInterval(() => { pos += 3; pet.style.left = pos + 'px'; if (pos > window.innerWidth) { clearInterval(int); pet.classList.add('hidden'); } }, 30); pet.onclick = () => { clearInterval(int); pet.classList.add('hidden'); stars += 50; totalStarsEarned += 50; updateUI(); saveGame(); showToast('✨ Питомец дал +50⭐!'); playBuySound(); }; }
    setInterval(spawnPet, 90000);

    // Локальный нейронный дождь: отдельный таймер на каждом устройстве, без запросов к Supabase.
    const NEURON_RAIN_INTERVAL = 5 * 60 * 1000;
    let neuronRainActive = false;
    function startNeuronRain() {
        if (neuronRainActive) return;
        neuronRainActive = true;
        const layer = document.createElement('div');
        layer.id = 'neuronRainLayer';
        layer.className = 'neuron-rain-layer';
        layer.setAttribute('aria-label', 'Нейронный дождь');
        document.body.appendChild(layer);
        showToast('🌧️ Начался нейронный дождь! Лови падающие нейроны!');
        let spawned = 0;
        const maxNeurons = 14;
        const spawnTimer = setInterval(() => {
            if (spawned >= maxNeurons || !layer.isConnected) {
                clearInterval(spawnTimer);
                return;
            }
            spawned++;
            const neuron = document.createElement('button');
            neuron.type = 'button';
            neuron.className = 'neuron-rain-drop';
            neuron.textContent = ['🔹','💠','🧠','✨'][Math.floor(Math.random() * 4)];
            neuron.setAttribute('aria-label', 'Поймать нейрон');
            neuron.style.left = (5 + Math.random() * 88) + 'vw';
            neuron.style.animationDuration = (3.2 + Math.random() * 1.8) + 's';
            neuron.addEventListener('click', () => {
                if (!neuron.isConnected) return;
                points += 2500;
                updateUI();
                saveGame();
                neuron.remove();
                showToast('💠 +2 500 🧠');
                playBuySound();
            }, { once: true });
            layer.appendChild(neuron);
            setTimeout(() => neuron.remove(), 5500);
        }, 650);
        setTimeout(() => {
            clearInterval(spawnTimer);
            layer.remove();
            neuronRainActive = false;
        }, 18000);
    }
    // Отсчёт начинается при загрузке игры и не сбрасывается при переходе в меню/разделы.
    setInterval(startNeuronRain, NEURON_RAIN_INTERVAL);


    let bossHp = 0, bossMaxHp = 0, bossActive = false;
    function spawnBoss(persistent = false) { if(bossActive) return; bossActive = true; bossMaxHp = 100 + totalClicks * 2; bossHp = bossMaxHp; const overlay = document.getElementById('bossOverlay'); const hpFill = document.getElementById('bossHpFill'); const emoji = document.getElementById('bossEmoji'); document.querySelector('.boss-title').innerText = t('boss_title'); document.querySelector('.boss-hint').innerText = t('boss_hint'); overlay.classList.add('show'); hpFill.style.width = '100%'; emoji.onclick = () => { if(!bossActive) return; bossHp--; hpFill.style.width = (bossHp/bossMaxHp*100) + '%'; playClickSound(); if(bossHp <= 0) { bossActive = false; overlay.classList.remove('show'); const reward = 50000; points += reward; stars += 100; totalStarsEarned += 100; updateUI(); saveGame(); showToast(`${t('boss_killed')} +${formatNumber(reward)}🧠 +100⭐`); playBuySound(); } }; if (!persistent) setTimeout(() => { if(bossActive){ bossActive = false; overlay.classList.remove('show'); } }, 15000); }

    const CORE_MAX_LEVEL = 50, CORE_MAX_BRANCH_RANK = 20;
    function getCoreLevelCost() { return Math.floor(5000 * Math.pow(1.7, neuralCoreLevel)); }
    function getCoreBranchCost(rank) { return Math.floor(2500 * Math.pow(1.75, rank) * Math.max(1, neuralCoreLevel)); }
    function getCoreGlobalMultiplier() { return (1 + neuralCoreLevel * 0.02) * (1 + coreEnergySurgeRank * 0.01); }
    function updateCoreUI() {
        const level = document.getElementById('neuralCoreLevel');
        if (!level) return;
        level.textContent = neuralCoreLevel;
        const bonus = document.getElementById('neuralCoreBonus');
        const cost = document.getElementById('neuralCoreCost');
        const progress = document.getElementById('neuralCoreProgress');
        if (bonus) bonus.textContent = '+' + Math.round(neuralCoreLevel * 2) + '%';
        if (cost) cost.textContent = neuralCoreLevel >= CORE_MAX_LEVEL ? t('core_max_level') : formatNumber(getCoreLevelCost()) + ' 🧠';
        if (progress) progress.style.width = (neuralCoreLevel / CORE_MAX_LEVEL * 100) + '%';
        [['click', neuralCoreClickRank], ['helper', neuralCoreHelperRank], ['crit', neuralCoreCritRank]].forEach(([kind, rank]) => {
            const value = document.getElementById('core-' + kind + '-rank');
            const price = document.getElementById('core-' + kind + '-cost');
            const button = document.getElementById('core-' + kind + '-buy');
            if (value) value.textContent = rank + '/' + CORE_MAX_BRANCH_RANK;
            if (price) price.textContent = rank >= CORE_MAX_BRANCH_RANK ? t('core_maxed') : formatNumber(getCoreBranchCost(rank)) + ' 🧠';
            if (button) button.disabled = neuralCoreLevel < 1 || rank >= CORE_MAX_BRANCH_RANK;
        });
        const energy = document.getElementById('coreEnergyAmount');
        if (energy) energy.textContent = formatNumber(coreEnergy) + ' / ' + formatNumber(getCoreEnergyCap()) + ' ⚡';
        const energyBranches = [['click', coreEnergyClickRank], ['storage', coreEnergyStorageRank], ['resonance', coreEnergyResonanceRank], ['surge', coreEnergySurgeRank], ['stability', coreEnergyStabilityRank]];
        energyBranches.forEach(([kind, rank]) => {
            const value = document.getElementById('core-energy-' + kind + '-rank');
            const price = document.getElementById('core-energy-' + kind + '-cost');
            const button = document.getElementById('core-energy-' + kind + '-buy');
            if (value) value.textContent = rank + '/' + CORE_ENERGY_MAX_RANK;
            if (price) price.textContent = rank >= CORE_ENERGY_MAX_RANK ? 'МАКС.' : formatNumber(getCoreEnergyCost(rank)) + ' ⚡';
            if (button) button.disabled = neuralCoreLevel < 1 || rank >= CORE_ENERGY_MAX_RANK || coreEnergy < getCoreEnergyCost(rank);
        });
        const hint = document.querySelector('.core-unlock-hint');
        if (hint) hint.style.display = neuralCoreLevel >= 1 ? 'none' : 'block';
        const levelButton = document.getElementById('neuralCoreUpgradeBtn');
        if (levelButton) levelButton.disabled = neuralCoreLevel >= CORE_MAX_LEVEL;
    }
    function upgradeNeuralCore() {
        if (neuralCoreLevel >= CORE_MAX_LEVEL) return;
        const cost = getCoreLevelCost();
        if (points < cost) { showToast(t('not_enough')); return; }
        points -= cost; neuralCoreLevel++;
        updateCoreUI(); updateUI(); saveGame(); playBuySound();
        showToast('🧠 ' + t('core_level_up') + ' ' + neuralCoreLevel);
    }
    function upgradeNeuralCoreBranch(kind) {
        if (neuralCoreLevel < 1) { showToast(t('core_unlock_hint')); return; }
        const rank = kind === 'click' ? neuralCoreClickRank : kind === 'helper' ? neuralCoreHelperRank : kind === 'crit' ? neuralCoreCritRank : null;
        if (rank === null || rank >= CORE_MAX_BRANCH_RANK) return;
        const cost = getCoreBranchCost(rank);
        if (points < cost) { showToast(t('not_enough')); return; }
        points -= cost;
        if (kind === 'click') neuralCoreClickRank++;
        if (kind === 'helper') neuralCoreHelperRank++;
        if (kind === 'crit') neuralCoreCritRank++;
        updateCoreUI(); updateUI(); saveGame(); playBuySound();
        showToast('✨ ' + t(kind === 'click' ? 'core_click' : kind === 'helper' ? 'core_helpers' : 'core_crit') + ' ' + (rank + 1) + '/' + CORE_MAX_BRANCH_RANK);
    }
    function upgradeCoreEnergy(kind) {
        const ranks = { click: coreEnergyClickRank, storage: coreEnergyStorageRank, resonance: coreEnergyResonanceRank, surge: coreEnergySurgeRank, stability: coreEnergyStabilityRank };
        const rank = ranks[kind];
        if (rank === undefined || rank >= CORE_ENERGY_MAX_RANK || neuralCoreLevel < 1) return;
        const cost = getCoreEnergyCost(rank);
        if (coreEnergy < cost) { showToast('⚡ Недостаточно энергии'); return; }
        coreEnergy -= cost;
        if (kind === 'click') coreEnergyClickRank++;
        if (kind === 'storage') { coreEnergyStorageRank++; coreEnergy = Math.min(getCoreEnergyCap(), coreEnergy + 50); }
        if (kind === 'resonance') coreEnergyResonanceRank++;
        if (kind === 'surge') coreEnergySurgeRank++;
        if (kind === 'stability') coreEnergyStabilityRank++;
        updateCoreUI(); updateUI(); saveGame(); playBuySound();
        showToast('⚡ Энергетическое ядро улучшено');
    }
    function openNeuralCore() { updateCoreUI(); document.getElementById('neuralCoreModal')?.classList.add('show'); }
    function getPrestigeMultiplier() { return 1 + prestigeLevel * PRESTIGE_BONUS_PER_LEVEL; }
    function updatePrestigeDisplay() { document.getElementById('prestigeLevelDisplay').innerText = prestigeLevel; document.getElementById('prestigeBonusDisplay').innerText = '+' + Math.round(prestigeLevel * PRESTIGE_BONUS_PER_LEVEL * 100) + '%'; document.getElementById('prestigeNeedDisplay').innerText = purchasedCount < upgrades.length ? 'Купи все сети' : 'ГОТОВО!'; }
    
    function doPrestige() { 
        if (purchasedCount < upgrades.length) { showToast(t('prestige_not_enough')); return; } 
        if (!confirm(t('prestige_confirm'))) return; 
        prestigeLevel++; points = 10; purchasedCount = 1; upgrades.forEach((u, i) => { u.purchased = (i === 0); }); updateUI(); renderShopNeurons(); updatePrestigeDisplay(); saveGame(); showToast(`🌟 ${t('prestige_done')} ${prestigeLevel}!`); playBuySound(); document.getElementById('prestigeModal')?.classList.remove('show'); 
    }
    
    function calculateOfflineIncome() { const awaySec = Math.min((Date.now() - lastSaveTime) / 1000, OFFLINE_MAX_HOURS * 3600); if (awaySec < 60) return 0; return Math.floor(getClickPower() * awaySec * OFFLINE_RATE); }
    function showOfflineReward(amount) { document.getElementById('offlineReward').innerText = '+' + formatNumber(amount) + ' 🧠'; document.getElementById('offlineOverlay')?.classList.add('show'); }

    const soundProfiles = [{ name: "Обычный", freq: 880, type: "sine" }, { name: "Пиксельный", freq: 1200, type: "square" }, { name: "Глубокий", freq: 440, type: "sawtooth" }, { name: "Аркадный", freq: 660, type: "triangle" }, { name: "Космический", freq: 1046, type: "sine" }, { name: "Ретро", freq: 520, type: "square" }, { name: "Мягкий", freq: 740, type: "triangle" }, { name: "Новый звук", src: "assets/sounds/clicksoundeffect.mp3" }];
    let currentSoundProfile = Math.max(0, Math.min(soundProfiles.length - 1, Number(localStorage.getItem('currentSoundProfile') || 0))), audioCtx = null, musicEnabled = localStorage.getItem('musicEnabled') === 'true';
    // Музыка меню отключена. Отдельный трек играет только во время игры.
    const gameMusic = new Audio('assets/sounds/musicgame1.mp3');
    gameMusic.loop = true;
    gameMusic.preload = 'auto';
    const modalSound = new Audio('assets/sounds/modal.mp3'); modalSound.preload = 'auto';
    const clickAudio = new Audio('assets/sounds/clicksoundeffect.mp3'); clickAudio.preload = 'auto';
    function initMusic() { if (audioCtx) return; try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch(e) {} }
    function syncGameMusic() {
        const game = document.getElementById('gameInterface');
        const gameVisible = game && !game.classList.contains('hidden');
        const pageActive = document.visibilityState === 'visible';
        if (musicEnabled && gameVisible && pageActive) {
            const p = gameMusic.play();
            if (p?.catch) p.catch(() => {});
        } else {
            gameMusic.pause();
            if (!gameVisible) gameMusic.currentTime = 0;
        }
    }
    const gameMusicStateObserver = new MutationObserver(() => syncGameMusic());
    ['mainMenu', 'gameInterface'].forEach(id => {
        const el = document.getElementById(id);
        if (el) gameMusicStateObserver.observe(el, { attributes: true, attributeFilter: ['class'] });
    });
    function playModalSound() { try { modalSound.currentTime = 0; const p = modalSound.play(); if (p?.catch) p.catch(() => {}); } catch(e) {} }
    function playClickSound() {
        if (soundProfiles[currentSoundProfile]?.src) { try { clickAudio.currentTime = 0; const p = clickAudio.play(); if (p?.catch) p.catch(() => {}); } catch(e) {} return; }
        if (!audioCtx) initMusic();
        if (audioCtx) { try { const p = soundProfiles[currentSoundProfile]; const o = audioCtx.createOscillator(); const g = audioCtx.createGain(); o.type = p.type; o.frequency.value = p.freq; g.gain.value = 0.08; g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.05); o.connect(g); g.connect(audioCtx.destination); o.start(); o.stop(audioCtx.currentTime + 0.05); } catch(e) {} }
    }
    const modalSoundObserver = new MutationObserver(mutations => {
        for (const m of mutations) if (m.attributeName === 'class' && m.target.classList?.contains('show') && !m.oldValue?.split(/\\s+/).includes('show')) playModalSound();
    });
    document.querySelectorAll('.modal-overlay, .neural-shop-overlay, .pass-overlay, .tourney-overlay, [id$="Overlay"], [id$="Modal"]').forEach(el => modalSoundObserver.observe(el, { attributes: true, attributeFilter: ['class'], attributeOldValue: true }));
    function playBuySound() { if (!audioCtx) initMusic(); if (audioCtx) { try { const o = audioCtx.createOscillator(); const g = audioCtx.createGain(); o.type = "triangle"; o.frequency.value = 523.25; g.gain.value = 0.08; g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.1); o.connect(g); g.connect(audioCtx.destination); o.start(); o.stop(audioCtx.currentTime + 0.1); } catch(e) {} } }

    const musicBtn = document.getElementById('musicToggle');
    if (musicBtn) { musicBtn.innerText = musicEnabled ? '🔊' : '🔇'; musicBtn.onclick = () => { musicEnabled = !musicEnabled; localStorage.setItem('musicEnabled', musicEnabled); musicBtn.innerText = musicEnabled ? '🔊' : '🔇'; syncGameMusic(); }; }
    document.addEventListener('pointerdown', () => { if (musicEnabled) syncGameMusic(); }, { once: true });
    document.querySelectorAll('.menu-btn').forEach((btn,i)=>{ btn.style.animationDelay=`${i*0.05}s`; });

    function spawnFloatText(x, y, text) { const el = document.createElement('div'); el.className = 'float-text'; el.innerText = text; el.style.left = (x - 20) + 'px'; el.style.top = (y - 10) + 'px'; document.body.appendChild(el); setTimeout(() => el.remove(), 1000); }
    function spawnParticles(x, y) {
        for (let i = 0; i < 7; i++) {
            const p = document.createElement('div');
            p.className = 'click-particle click-particle-enhanced';
            p.style.left = x + 'px';
            p.style.top = y + 'px';
            const angle = Math.random() * Math.PI * 2;
            const distance = 20 + Math.random() * 40;
            p.style.setProperty('--tx', Math.cos(angle) * distance + 'px');
            p.style.setProperty('--ty', Math.sin(angle) * distance + 'px');
            document.body.appendChild(p);
            setTimeout(() => p.remove(), 600);
        }
    }

    function updateStatsUI() { document.getElementById('statTotalClicks').innerText = formatNumber(totalClicks); document.getElementById('statNeuronsBought').innerText = purchasedCount; document.getElementById('statSessionClicks').innerText = formatNumber(sessionClicks); }
    function updatePlaytime() { const mins=Math.max(0,Math.floor((Date.now()-gameStartTime)/60000));const el=document.getElementById('playtime');if(el)el.innerText=mins;ensureDailyTasks();const task=dailyTasksState.tasks.find(x=>x.id==='minutes');if(task&&!task.claimed&&mins>task.progress){task.progress=Math.min(task.target,mins);persistFeatures();} }
    function startSleepMsgTimer() { if (sleepMsgTimer) clearTimeout(sleepMsgTimer); sleepMsgTimer = setTimeout(() => { if (!sleepMsgShowing) { sleepMsgShowing = true; document.getElementById('sleepMsg')?.classList.add('show'); } }, 45000); }
    function hideSleepMsg() { if (sleepMsgTimer) clearTimeout(sleepMsgTimer); if (sleepMsgShowing) { sleepMsgShowing = false; document.getElementById('sleepMsg')?.classList.remove('show'); } startSleepMsgTimer(); }

    function shareProgress() { const text = `🧠 ${t('title')}:\n🧠 ${formatNumber(points)}\n⭐ ${formatNumber(stars)}\n🖱️ ${formatNumber(totalClicks)}\n🧬 ${purchasedCount}/${upgrades.length}\n🌟 Перерождение: ${prestigeLevel}\n📅 ${GAME_VERSION}`; navigator.clipboard.writeText(text); showToast(t('copied')); }
    
    function getClickPower() {
        let base = 1; upgrades.forEach(u => { if (u.purchased) base += u.power; });
        if (godMode) base *= 10;
        if (isBoostActive()) base *= BOOST_MULTIPLIER;
        if (isBirthdayBoostActive()) base *= BIRTHDAY_BOOST_MULT;
        if (isMarch8BoostActive()) base *= MARCH8_BOOST_MULT;
        if (isX10BoostActive()) base *= X10_BOOST_MULT;
        if (globalEventMultiplier > 1) base *= globalEventMultiplier;
        
        if (globalBoost.active && globalBoost.type === 'points') { base *= globalBoost.multiplier; }

        base *= getPrestigeMultiplier(); base *= getSkinMultiplier();
        base *= getCoreGlobalMultiplier() * (1 + neuralCoreClickRank * 0.05) * (1 + coreEnergyClickRank * 0.02) * (1 + coreEnergyStabilityRank * 0.01);
        if (dcShopOwned.clickAmp) base *= 1.10;
        if (dcShopOwned.quantumCore) base *= 1.25;
        base *= getFeatureMultiplier() * getTechClickMultiplier() * getLabMultiplier('click');
        return Math.floor(base);
    }

    function updateUI() { updateCoreUI(); refreshNeuralShopBalances(); document.getElementById('points').innerText = formatNumber(points); document.getElementById('power').innerText = getClickPower(); document.getElementById('clickHint').innerHTML = godMode ? `+${formatNumber(getClickPower())} (БОГ)` : `+${formatNumber(getClickPower())}`; document.getElementById('stars').innerText = formatNumber(stars); const dcEl = document.getElementById('dataCrystals'); if (dcEl) dcEl.innerText = formatNumber(dataCrystals); updateStatsUI(); updatePlaytime(); document.getElementById('comboText')?.classList.remove('show'); updateBrainEvolution(); checkAchievements(); }
    function showToast(msg) {
        const toast = document.createElement('div');
        toast.className = 'toast';
        toast.textContent = String(msg);
        toast.style.cssText = 'position:fixed!important;left:50%!important;top:18px!important;bottom:auto!important;transform:translateX(-50%)!important;z-index:2147483647!important;display:block!important;visibility:visible!important;opacity:1!important;pointer-events:none!important;max-width:calc(100vw - 24px)!important;width:max-content!important;text-align:center!important;';
        document.body.appendChild(toast);
        setTimeout(() => toast.remove(), 3000);
    }

    // ===== НАДЁЖНОЕ ЛОКАЛЬНОЕ СОХРАНЕНИЕ v3 =====
    const SAVE_MIGRATION_KEYS = ['neuralEvoSave_test17','neuralEvoSave_test17_backup','neuralEvoSave_test','neuralEvoSave_test_backup'];

    function checkLocalStorageAvailability() {
        try {
            const testKey = '__neural_game_storage_test__';
            localStorage.setItem(testKey, 'ok');
            const works = localStorage.getItem(testKey) === 'ok';
            localStorage.removeItem(testKey);
            console.log('[SAVE] LocalStorage доступен:', works);
            if (!works) showToast('⚠️ Браузер не подтвердил сохранение. Проверь режим инкогнито и настройки сайта.');
            return works;
        } catch (error) {
            console.error('[SAVE] LocalStorage недоступен:', error);
            showToast('⚠️ Браузер блокирует LocalStorage. Прогресс может не сохраняться. Открой игру в обычном режиме Chrome.');
            return false;
        }
    }

    function readValidSave(raw) {
        if (!raw) {
            console.log('[SAVE] readValidSave: сохранение пустое');
            return null;
        }
        try {
            const data = JSON.parse(raw);
            // Старые сохранения могут не содержать новые поля. Проверяем только базовую структуру.
            if (!data || typeof data !== 'object' || Array.isArray(data)) {
                console.warn('[SAVE] Сохранение имеет неверный формат');
                return null;
            }
            console.log('[SAVE] Сохранение прочитано; поля:', Object.keys(data), 'версия:', data.gameVersion || 'старая');
            return data;
        } catch (error) {
            console.error('[SAVE] Не удалось разобрать сохранение:', error);
            return null;
        }
    }

    function saveGame() {
        console.log('[SAVE] saveGame запущена. Очки:', points, 'Куплено нейросетей:', purchasedCount);
        console.log('[SAVE] saveGame()', { points, key: SAVE_KEY, version: GAME_VERSION });
        lastSaveTime = Date.now();
        try {
        const saveData = {
            points, stars, dataCrystals, dcShopOwned, totalClicks, purchasedCount, totalStarsEarned, godMode,
            comboCounter, prestigeLevel, neuralCoreLevel, neuralCoreClickRank, neuralCoreHelperRank, neuralCoreCritRank, coreEnergy, coreEnergyClickRank, coreEnergyStorageRank, coreEnergyResonanceRank, coreEnergySurgeRank, coreEnergyStabilityRank, birthdayBoostEndTime, march8BoostEndTime,
            x10BoostEndTime, autoclickerBought, autoclickerLevel, unlockedAchievements,
            helpers: helpers.map(h => ({ bought: h.bought, level: h.level })),
            currentSkin, purchasedSkins,
            upgrades: upgrades.map(u => ({ purchased: u.purchased })),
            boostEndTime, gameStartTime,
            evolutionLevel, activeMutation, mutationOwned, dailyTasksState,
            currentSoundProfile, gameVersion: GAME_VERSION, lastSaveTime,
            saveFormat: 3, savedAt: Date.now()
        };
        const serialized = JSON.stringify(saveData);
            localStorage.setItem(SAVE_KEY, serialized);
            if (localStorage.getItem(SAVE_KEY) !== serialized) throw new Error('Проверка записи основного сохранения не пройдена');
            console.log('[SAVE] Основное сохранение записано и проверено. Размер:', serialized.length);
            localStorage.setItem(SAVE_KEY + '_backup', serialized);
            localStorage.setItem(SAVE_KEY + '_backup2', serialized);
            return true;
        } catch (error) {
            console.error('[SAVE] Не удалось надёжно сохранить игру:', error);
            try {
                localStorage.setItem(SAVE_KEY + '_backup2', serialized);
                if (localStorage.getItem(SAVE_KEY + '_backup2') === serialized) {
                    showToast('⚠️ Основное сохранение недоступно. Прогресс записан в резервную копию.');
                    return true;
                }
            } catch (backupError) { console.error('Не удалось записать резервную копию:', backupError); }
            showToast('❌ Браузер не смог сохранить прогресс. Не очищай данные сайта!');
            sendGameError('save_error', error.message || String(error), 'script.js:saveGame', 0, 0, error.stack || '');
            return false;
        }
    }

    function loadGame() {
        console.log('[SAVE] loadGame запущена. Ключ:', SAVE_KEY);
        checkLocalStorageAvailability();
        let selectedData = null;
        try {
            const candidates = [
                { key: SAVE_KEY, raw: localStorage.getItem(SAVE_KEY) },
                { key: SAVE_KEY + '_backup', raw: localStorage.getItem(SAVE_KEY + '_backup') },
                { key: SAVE_KEY + '_backup2', raw: localStorage.getItem(SAVE_KEY + '_backup2') },
                ...SAVE_MIGRATION_KEYS.map(key => ({ key, raw: localStorage.getItem(key) }))
            ];
            console.log('[SAVE] Найдены ключи сохранений:', candidates.map(item => ({key:item.key,exists:!!item.raw,bytes:item.raw?.length || 0})));
            const valid = candidates.map(item => ({ ...item, data: readValidSave(item.raw) })).filter(item => item.data);
            valid.sort((a,b) => Number(b.data.savedAt || b.data.lastSaveTime || 0) - Number(a.data.savedAt || a.data.lastSaveTime || 0));
            if (valid.length) {
                selectedData = valid[0].data;
                console.log('[SAVE] Загружаю сохранение из ключа:', valid[0].key, 'Очки:', selectedData.points, 'Версия:', selectedData.gameVersion || 'старая');

                if (valid[0].key !== SAVE_KEY) {
                    try {
                        localStorage.setItem(SAVE_KEY, valid[0].raw);
                        localStorage.setItem(SAVE_KEY + '_backup', valid[0].raw);
                    } catch (restoreError) { console.warn('Не удалось восстановить основное сохранение:', restoreError); }
                }
            } else {
                console.warn('[SAVE] Не найдено ни одного корректного сохранения. Будет новая игра.');
            }
        } catch (storageError) {
            console.error('[SAVE] Ошибка чтения LocalStorage:', storageError);
            showToast('❌ Нет доступа к памяти браузера. Проверь настройки сайта.');
        }

        if (selectedData) {
            try {
                const d = selectedData;
                evolutionLevel=Math.max(0,Math.min(5,Number(d.evolutionLevel)||evolutionLevel));
                activeMutation=FEATURE_MUTATIONS.some(m=>m.id===d.activeMutation)?d.activeMutation:activeMutation;
                if(Array.isArray(d.mutationOwned))mutationOwned=d.mutationOwned.filter(id=>FEATURE_MUTATIONS.some(m=>m.id===id));
                if(d.dailyTasksState&&typeof d.dailyTasksState==='object')dailyTasksState=d.dailyTasksState;
                persistFeatures();
                console.log('[SAVE] Восстановление прогресса началось.');
                points = d.points !== undefined ? Number(d.points) : 10;
                stars = d.stars !== undefined ? Number(d.stars) : (d.diamonds !== undefined ? Math.floor(d.diamonds / 10) : 0);
                dataCrystals = Math.max(0, Math.floor(Number(d.dataCrystals) || 0));
                dcShopOwned = { clickAmp: d.dcShopOwned?.clickAmp === true, helperCore: d.dcShopOwned?.helperCore === true, quantumCore: d.dcShopOwned?.quantumCore === true };
                totalClicks = d.totalClicks ?? 0;
                purchasedCount = d.purchasedCount ?? 1;
                totalStarsEarned = d.totalStarsEarned || d.totalDiamondsEarned || 0;
                godMode = d.godMode || false;
                comboCounter = d.comboCounter || 0;
                prestigeLevel = d.prestigeLevel || 0;
                neuralCoreLevel = Math.max(0, Math.min(CORE_MAX_LEVEL, Number(d.neuralCoreLevel) || 0));
                neuralCoreClickRank = Math.max(0, Math.min(CORE_MAX_BRANCH_RANK, Number(d.neuralCoreClickRank) || 0));
                neuralCoreHelperRank = Math.max(0, Math.min(CORE_MAX_BRANCH_RANK, Number(d.neuralCoreHelperRank) || 0));
                neuralCoreCritRank = Math.max(0, Math.min(CORE_MAX_BRANCH_RANK, Number(d.neuralCoreCritRank) || 0));
                coreEnergy = Math.max(0, Math.min(10000, Number(d.coreEnergy) || 0));
                coreEnergyClickRank = Math.max(0, Math.min(CORE_ENERGY_MAX_RANK, Number(d.coreEnergyClickRank) || 0));
                coreEnergyStorageRank = Math.max(0, Math.min(CORE_ENERGY_MAX_RANK, Number(d.coreEnergyStorageRank) || 0));
                coreEnergyResonanceRank = Math.max(0, Math.min(CORE_ENERGY_MAX_RANK, Number(d.coreEnergyResonanceRank) || 0));
                coreEnergySurgeRank = Math.max(0, Math.min(CORE_ENERGY_MAX_RANK, Number(d.coreEnergySurgeRank) || 0));
                coreEnergyStabilityRank = Math.max(0, Math.min(CORE_ENERGY_MAX_RANK, Number(d.coreEnergyStabilityRank) || 0));
                boostEndTime = d.boostEndTime || 0;
                birthdayBoostEndTime = d.birthdayBoostEndTime || 0;
                march8BoostEndTime = d.march8BoostEndTime || 0;
                x10BoostEndTime = d.x10BoostEndTime || 0;
                autoclickerBought = d.autoclickerBought || false;
                if (d.autoclickerLevel) autoclickerLevel = d.autoclickerLevel;
                if (Array.isArray(d.helpers)) d.helpers.forEach((hData,i) => { if (helpers[i]) { helpers[i].bought = !!hData.bought; helpers[i].level = Number(hData.level) || 1; } });
                if (d.lastSaveTime) lastSaveTime = d.lastSaveTime;
                if (d.currentSkin) currentSkin = d.currentSkin;
                if (Array.isArray(d.purchasedSkins)) purchasedSkins = d.purchasedSkins;
                if (Array.isArray(d.upgrades)) d.upgrades.forEach((data,i) => { if (upgrades[i]) upgrades[i].purchased = !!data.purchased; });
                if (d.gameStartTime) gameStartTime = d.gameStartTime;
                if (d.currentSoundProfile !== undefined) currentSoundProfile = d.currentSoundProfile;
                if (Array.isArray(d.upgrades)) purchasedCount = upgrades.filter(u => u.purchased).length;
                console.log('[SAVE] Прогресс восстановлен. Очки:', points, 'Нейросетей куплено:', purchasedCount);
                if (!String(d.gameVersion || '').startsWith('17.0')) {
                    // Миграция сохранения не должна сбрасывать время отсутствия до расчёта офлайн-дохода.
                    const offlineSavedAt = lastSaveTime;
                    saveGame();
                    lastSaveTime = offlineSavedAt;
                }
            } catch (loadError) {
                console.error('Ошибка восстановления прогресса:', loadError);
                showToast('⚠️ Не удалось полностью восстановить сохранение.');
            }
        }

        updateUI(); renderShopNeurons(); renderShopHelpers(); renderShopSkins(); updateStatsUI(); renderAchievements(); startBoostTimer(); updateBoostTimersPanel(); if (playtimeInterval) clearInterval(playtimeInterval); playtimeInterval = setInterval(() => updatePlaytime(), 60000); startSleepMsgTimer(); updateAutoClickerUI(); updateDailyGiftUI(); applyTheme(); applySkin(); applyButtonColor(localStorage.getItem('btnColor') || 'blue'); updatePrestigeDisplay();
        const offlineIncome = calculateOfflineIncome();
        if (offlineIncome > 0) { points += offlineIncome; setTimeout(() => showOfflineReward(offlineIncome), 2600); saveGame(); updateUI(); }
        if (isBirthday() && !isBirthdayBoostActive() && !localStorage.getItem('birthdayBoostUsed_' + new Date().toDateString())) { birthdayBoostEndTime = Date.now() + BIRTHDAY_BOOST_DURATION; localStorage.setItem('birthdayBoostUsed_' + new Date().toDateString(), 'true'); setTimeout(() => showToast(t('birthday_boost')), 3000); saveGame(); }
        if (isMarch8() && !isMarch8BoostActive() && !localStorage.getItem('march8BoostUsed_' + new Date().toDateString())) { march8BoostEndTime = Date.now() + MARCH8_BOOST_DURATION; localStorage.setItem('march8BoostUsed_' + new Date().toDateString(), 'true'); setTimeout(() => showToast(t('march8_boost')), 3000); saveGame(); }
        loadActiveAbuse();
    }

    document.getElementById('diamondRemovalOk')?.addEventListener('click', () => document.getElementById('diamondRemovalOverlay')?.classList.remove('show'));
    document.getElementById('offlineOkBtn')?.addEventListener('click', () => document.getElementById('offlineOverlay')?.classList.remove('show'));

    function exportProgress() { saveGame(); const saved = localStorage.getItem(SAVE_KEY); let data = {}; if (saved) try { data = JSON.parse(saved); } catch(e) {} data.gameVersion = GAME_VERSION; data.exportDate = new Date().toISOString(); const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }); const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "neural_evolution_save.json"; a.click(); showToast(t('saved')); }
    function importProgress(file) { const reader = new FileReader(); reader.onload = (e) => { try { const data = JSON.parse(e.target.result); data.gameVersion = GAME_VERSION; localStorage.setItem(SAVE_KEY, JSON.stringify(data)); showToast(t('loaded')); setTimeout(() => location.reload(), 1000); } catch { showToast(t('load_error')); } }; reader.readAsText(file); }
    const importInput = document.createElement('input'); importInput.type = 'file'; importInput.accept = '.json'; importInput.onchange = (e) => { if (e.target.files[0]) importProgress(e.target.files[0]); };

    const bgThemes = { early_autumn: "bg-early-autumn", golden: "bg-golden", rainy: "bg-rainy", late: "bg-late", forest: "bg-forest", park: "bg-park", mountains: "bg-mountains", village: "bg-village" };
    function setBodyBg(theme) { if (isHalloween() || snowGameEnabled || isHackerMode() || isBirthday() || isMarch8()) { applyTheme(); applyGameStyle(localStorage.getItem('gameVisualStyle') || 'normal', false); return; } document.body.className = ''; document.body.classList.add(bgThemes[theme] || 'bg-early-autumn'); document.body.classList.add('animated-background'); applyButtonColor(localStorage.getItem('btnColor') || 'blue'); applyGameStyle(localStorage.getItem('gameVisualStyle') || 'normal', false); localStorage.setItem('selectedBg', theme); applySkin(); applyAbuseEffects(); }

    function processSingleClick(gain, x, y) {
        hideSleepMsg(); comboCounter++; let finalGain = gain;
        const comboMultiplier = comboCounter % 25 === 0 ? 5 : comboCounter % 10 === 0 ? 3 : comboCounter % 5 === 0 ? 2 : 1;
        if (comboMultiplier > 1) {
            finalGain *= comboMultiplier;
            const comboText = document.getElementById('comboText');
            if (comboText) { comboText.innerText = '🔥 x' + comboMultiplier + ' КОМБО!'; comboText.classList.add('show'); setTimeout(() => comboText.classList.remove('show'), 900); }
            spawnFloatText(x, y - 40, '🔥 x' + comboMultiplier + '!');
        }
        const criticalRoll = Math.random();
        const coreCritBonus = neuralCoreCritRank * 0.005;
        if (criticalRoll < 0.015 + coreCritBonus) { finalGain *= 5; spawnFloatText(x, y - 55, '💥 СУПЕР-КРИТ x5!'); showToast('💥 СУПЕР-КРИТИЧЕСКИЙ КЛИК x5!'); playBuySound(); }
        else if (criticalRoll < 0.045 + coreCritBonus) { finalGain *= 3; spawnFloatText(x, y - 45, '⚡ КРИТ x3!'); showToast('⚡ Критический клик x3!'); playBuySound(); }
        else if (criticalRoll < 0.065 + coreCritBonus) { finalGain *= 2; spawnFloatText(x, y - 40, '✨ КРИТ x2!'); }
        if (criticalRoll < 0.065 + coreCritBonus) { const brain = document.getElementById('clickableObject'); if (brain) { brain.classList.remove('critical-hit'); void brain.offsetWidth; brain.classList.add('critical-hit'); setTimeout(() => brain.classList.remove('critical-hit'), 450); } }
        points += finalGain; dataCrystals += 1; addCoreEnergyFromClick(); totalClicks++; sessionClicks++; updateFeatureTaskProgress('clicks'); playClickSound();
        spawnParticles(x, y);
        
        if (Math.random() < starsData.chance) { 
            let starAmount = starsData.amount;
            if (globalBoost.active && globalBoost.type === 'stars') { starAmount *= globalBoost.multiplier; }
            stars += starAmount; 
            totalStarsEarned += starAmount; 
            showToast(`⭐ ЗВЁЗДЫ! +${starAmount}`); 
            playBuySound(); 
            spawnFloatText(x, y - 30, "⭐⭐⭐"); 
        }
        
        if (isHalloween() && Math.random() < 0.02) { stars += 5; totalStarsEarned += 5; showToast(t('pumpkin_click')); spawnFloatText(x, y - 50, "🎃 +5⭐"); playBuySound(); }
    }

    function handlePointerDown(e) { e.preventDefault(); if (e.pointerType === 'mouse' && e.button !== 0) return; const gain = getClickPower(); processSingleClick(gain, e.clientX, e.clientY); const brainEmoji = document.getElementById('brainEmoji'); if (brainEmoji) { brainEmoji.style.transform = 'scale(0.92)'; setTimeout(() => brainEmoji.style.transform = '', 120); } updateUI(); saveGame(); }
    const clickable = document.getElementById('brainEmoji'); if (clickable) { clickable.addEventListener('pointerdown', handlePointerDown); }
    const brainPhotoInput = document.getElementById('brainPhotoInput');
    document.getElementById('chooseBrainPhotoBtn')?.addEventListener('click', () => brainPhotoInput?.click());
    brainPhotoInput?.addEventListener('change', async () => {
        const file = brainPhotoInput.files?.[0];
        try { if (file) await saveCustomBrainPhoto(file); }
        catch (error) { console.error('[BRAIN PHOTO]', error); showToast('❌ ' + (error.message || 'Не удалось сохранить фото.')); }
        finally { brainPhotoInput.value = ''; }
    });
    document.getElementById('resetBrainPhotoBtn')?.addEventListener('click', () => {
        localStorage.removeItem(CUSTOM_BRAIN_PHOTO_KEY);
        applySkin();
        showToast('🧠 Обычный мозг восстановлен.');
    });


    const tutorialOverlay = document.getElementById('tutorialOverlay'), tutorialStep1 = document.getElementById('tutorialStep1'), tutorialStep2 = document.getElementById('tutorialStep2');
    function showTutorial() { tutorialStep1?.classList.remove('hidden'); tutorialStep2?.classList.add('hidden'); tutorialOverlay?.classList.add('show'); }
    function goToGame() { 
        syncGameMusic();
        document.getElementById('mainMenu').classList.add('hidden'); 
        document.getElementById('gameInterface').classList.remove('hidden'); 
        document.getElementById('newsBtn')?.classList.add('hidden'); 
        document.getElementById('chatBtn')?.classList.remove('hidden'); 
        document.getElementById('tourneyBtn')?.classList.remove('hidden'); 
    }
    document.getElementById('tutorialYes')?.addEventListener('click', () => { tutorialStep1.classList.add('hidden'); tutorialStep2.classList.remove('hidden'); });
    document.getElementById('tutorialNo')?.addEventListener('click', () => { localStorage.setItem('tutorialDone', 'true'); tutorialOverlay?.classList.remove('show'); goToGame(); });
    document.getElementById('tutorialOk')?.addEventListener('click', () => { localStorage.setItem('tutorialDone', 'true'); tutorialOverlay?.classList.remove('show'); goToGame(); });
    document.getElementById('playBtn')?.addEventListener('click', () => { if (!localStorage.getItem('tutorialDone')) { showTutorial(); return; } goToGame(); });
    document.getElementById('prestigeBtn')?.addEventListener('click', () => { updatePrestigeDisplay(); document.getElementById('prestigeModal')?.classList.add('show'); });
    document.getElementById('neuralCoreBtn')?.addEventListener('click', openNeuralCore);
    document.getElementById('closeNeuralCoreBtn')?.addEventListener('click', () => document.getElementById('neuralCoreModal')?.classList.remove('show'));
    document.getElementById('neuralCoreModal')?.addEventListener('click', e => { if (e.target.id === 'neuralCoreModal') e.currentTarget.classList.remove('show'); });
    document.getElementById('neuralCoreUpgradeBtn')?.addEventListener('click', upgradeNeuralCore);
    document.getElementById('core-click-buy')?.addEventListener('click', () => upgradeNeuralCoreBranch('click'));
    document.getElementById('core-helper-buy')?.addEventListener('click', () => upgradeNeuralCoreBranch('helper'));
    document.getElementById('core-crit-buy')?.addEventListener('click', () => upgradeNeuralCoreBranch('crit'));
    ['click','storage','resonance','surge','stability'].forEach(kind => document.getElementById('core-energy-' + kind + '-buy')?.addEventListener('click', () => upgradeCoreEnergy(kind)));
    document.getElementById('doPrestigeBtn')?.addEventListener('click', doPrestige);
    document.getElementById('closePrestigeBtn')?.addEventListener('click', () => document.getElementById('prestigeModal')?.classList.remove('show'));
    document.getElementById('backToMenu')?.addEventListener('click', () => { 
        document.getElementById('mainMenu').classList.remove('hidden'); 
        document.getElementById('gameInterface').classList.add('hidden'); 
        document.getElementById('newsBtn')?.classList.remove('hidden'); 
        document.getElementById('chatBtn')?.classList.add('hidden'); 
        document.getElementById('tourneyBtn')?.classList.add('hidden'); 
        syncGameMusic();
    });



    const neuralShopModal = document.getElementById('neuralShopModal');
    let neuralShopCategory = 'best';
    function refreshNeuralShopBalances() {
        const p = document.getElementById('neuralShopPoints'), st = document.getElementById('neuralShopStars'), dc = document.getElementById('neuralShopDC');
        if (p) p.textContent = formatNumber(points);
        if (st) st.textContent = formatNumber(stars);
        if (dc) dc.textContent = formatNumber(dataCrystals);
    }
    function neuralProduct(title, icon, desc, price, color, action, disabled=false) {
        return {title,icon,desc,price,color,action,disabled};
    }
    function buyDCShopItem(id) {
        const items = {
            clickAmp: { price: 10, name: 'Кристаллический усилитель' },
            helperCore: { price: 20, name: 'Процессор данных' },
            quantumCore: { price: 35, name: 'Квантовое ядро' }
        };
        const item = items[id];
        if (!item || dcShopOwned[id]) { showToast('✅ Уже приобретено'); return; }
        if (dataCrystals < item.price) { showToast('❌ Нужно ещё ' + (item.price - dataCrystals) + ' DC'); return; }
        dataCrystals -= item.price;
        dcShopOwned[id] = true;
        updateUI();
        saveGame();
        showToast('💠 Куплено: ' + item.name);
        playBuySound();
        renderNeuralShop();
    }

    function neuralShopProducts(category) {
        const products = {
            best: [
                neuralProduct('Буст ×5','⚡','Временное усиление кликов за звёзды',formatNumber(BOOST_PRICE)+' ⭐','green',()=>buyBoost(),isBoostActive()),
                neuralProduct('Автокликер','🤖','Автоматически нажимает за тебя',formatNumber(AUTOCLICKER_PRICE)+' ⭐','purple',()=>buyAutoclicker(),autoclickerBought),
                neuralProduct('Помощники','👷','Пассивный доход каждую секунду','ОТКРЫТЬ','gold',()=>{neuralShopCategory='helpers';renderNeuralShop();})
            ],
            premium: [],
            crystals: [
                neuralProduct('Кристаллический усилитель','💠','Постоянно увеличивает силу клика на 10%',dcShopOwned.clickAmp?'✅ КУПЛЕНО':'10 DC','purple',()=>buyDCShopItem('clickAmp'),dcShopOwned.clickAmp),
                neuralProduct('Процессор данных','🔷','Постоянно увеличивает доход помощников на 20%',dcShopOwned.helperCore?'✅ КУПЛЕНО':'20 DC','blue',()=>buyDCShopItem('helperCore'),dcShopOwned.helperCore),
                neuralProduct('Квантовое ядро','💎','Редкое ядро: постоянно увеличивает силу клика на 25%',dcShopOwned.quantumCore?'✅ КУПЛЕНО':'35 DC','green',()=>buyDCShopItem('quantumCore'),dcShopOwned.quantumCore)
            ],
            neurons: [],
            skins: [
                ...SKINS.map(skin=>{const owned=purchasedSkins.includes(skin.id)||skin.id==='normal';return neuralProduct(t('skin_'+skin.id),skin.id==='halloween'?'🎃':skin.id==='amethyst'?'💎':'🧠','Множитель скина ×'+skin.mult,owned?(currentSkin===skin.id?'ЭКИПИРОВАН':'ВЫБРАТЬ'):skin.price+' ⭐', 'gold',()=>{if(owned){currentSkin=skin.id;localStorage.setItem('currentSkin',skin.id);applySkin();saveGame();renderNeuralShop();}else buySkin(skin.id);},currentSkin===skin.id);})
            ],
            backgrounds: [
                neuralProduct('Обычный стиль','🌈','Стандартное оформление игры',localStorage.getItem('gameVisualStyle')==='normal'?'ВЫБРАНО':'ПРИМЕНИТЬ','blue',()=>{applyGameStyle('normal');renderNeuralShop();}),
                neuralProduct('Космический стиль','🌌','Космические кнопки и фон',localStorage.getItem('gameVisualStyle')==='cosmic'?'ВЫБРАНО':'ПРИМЕНИТЬ','purple',()=>{applyGameStyle('cosmic');renderNeuralShop();}),
                neuralProduct('Нейросетевой стиль','🧬','Неоновое оформление игры',localStorage.getItem('gameVisualStyle')==='neural'?'ВЫБРАНО':'ПРИМЕНИТЬ','green',()=>{applyGameStyle('neural');renderNeuralShop();})
            ],
            boosts: [
                neuralProduct('Буст ×5','⚡','Временное усиление кликов',formatNumber(BOOST_PRICE)+' ⭐','green',()=>buyBoost(),isBoostActive()),
                neuralProduct('Автокликер','🤖','Автоматические нажатия',formatNumber(AUTOCLICKER_PRICE)+' ⭐','purple',()=>buyAutoclicker(),autoclickerBought)
            ],
            special: [
                ...EXCHANGES.filter(ex => !ex.disabled).map(ex => neuralProduct('Обмен валюты','💱',ex.label,'ОБМЕНЯТЬ','gold',()=>doExchange(ex))),
                neuralProduct('Ежедневный подарок','🎁','Забери ежедневную награду','ЗАБРАТЬ','gold',()=>claimDailyGift(),!canGetDailyGift())
            ]
        };
        if (category === 'premium') return [];
        return products[category] || products.best;
    }
    function renderNeuralShop() {
        refreshNeuralShopBalances();
        document.querySelectorAll('.neural-category').forEach(b=>b.classList.toggle('active',b.dataset.shopCategory===neuralShopCategory));
        const grid=document.getElementById('neuralShopGrid'); if(!grid)return;
        if (neuralShopCategory === 'neurons') {
            const start=currentPage*ITEMS_PER_PAGE,end=Math.min(start+ITEMS_PER_PAGE,upgrades.length);
            let networkHtml='<div class="neural-network-pagination"><button type="button" data-network-page="prev" '+(currentPage===0?'disabled':'')+'>◀</button><strong>Страница '+(currentPage+1)+' / '+totalPages+'</strong><button type="button" data-network-page="next" '+(currentPage>=totalPages-1?'disabled':'')+'>▶</button></div>';
            for(let i=start;i<end;i++){const u=upgrades[i];let price=u.price;if(saleData.active)price=Math.floor(price*(1-saleData.discount_percent/100));networkHtml+='<article class="neural-product '+(u.purchased?'green':'blue')+'"><h3>'+escapeHTML(u.name)+'</h3><div class="product-icon">🧠</div><p>Сила +'+formatNumber(u.power)+' к клику</p><button type="button" data-network-buy="'+i+'" '+(u.purchased?'disabled':'')+'>'+(u.purchased?'✅ КУПЛЕНО':'💰 '+formatNumber(price))+'</button></article>';}
            grid.innerHTML=networkHtml;
            grid.querySelectorAll('[data-network-page]').forEach(btn=>btn.addEventListener('click',()=>{currentPage=Math.max(0,Math.min(totalPages-1,currentPage+(btn.dataset.networkPage==='next'?1:-1)));renderNeuralShop();}));
            grid.querySelectorAll('[data-network-buy]').forEach(btn=>btn.addEventListener('click',()=>{const index=Number(btn.dataset.networkBuy);buyUpgrade(index);if(upgrades[index]?.purchased===true)renderNeuralShop();}));
            return;
        }
        if (neuralShopCategory === 'helpers') {
            grid.innerHTML = helpers.map(h => {
                const price = h.bought ? Math.floor(h.basePrice * 1.5 * h.level) : h.basePrice;
                return '<article class="neural-product gold"><h3>'+escapeHTML(h.name)+'</h3><div class="product-icon">'+h.emoji+'</div><p>'+(h.bought ? '+'+formatNumber(h.power*h.level)+' кликов/сек · уровень '+h.level : '+'+formatNumber(h.power)+' кликов/сек')+'</p><button type="button" data-helper-id="'+h.id+'">'+(h.bought ? 'УЛУЧШИТЬ · '+formatNumber(price)+' 🧠' : 'КУПИТЬ · '+formatNumber(price)+' 🧠')+'</button></article>';
            }).join('');
            grid.querySelectorAll('[data-helper-id]').forEach(btn => btn.addEventListener('click', () => {
                const helper = helpers.find(h => h.id === Number(btn.dataset.helperId));
                if (!helper) return;
                const price = helper.bought ? Math.floor(helper.basePrice * 1.5 * helper.level) : helper.basePrice;
                if (points < price) { showToast(t('not_enough')); return; }
                points -= price; if (helper.bought) helper.level++; else helper.bought = true; updateUI(); saveGame(); renderNeuralShop(); showToast(helper.level > 1 ? '✅ Помощник улучшен!' : '✅ Помощник куплен!');
            }));
            return;
        }
        if (neuralShopCategory === 'rewards') { grid.innerHTML='<div id="shopRewards" class="neural-rewards-list"></div>'; renderShopRewards(); return; }
        if (neuralShopCategory === 'premium') { grid.innerHTML='<div class="neural-coming-soon"><div>👑</div><h2>СКОРО</h2><p>Новые премиальные товары появятся здесь!</p></div>'; return; }
        grid.innerHTML=neuralShopProducts(neuralShopCategory).map((p,i)=>'<article class="neural-product '+p.color+'"><h3>'+escapeHTML(p.title)+'</h3><div class="product-icon">'+p.icon+'</div><p>'+escapeHTML(p.desc)+'</p><button type="button" data-product-index="'+i+'" '+(p.disabled?'disabled':'')+'>'+escapeHTML(String(p.price))+'</button></article>').join('');
        grid.querySelectorAll('button[data-product-index]').forEach(btn=>btn.addEventListener('click',()=>{const product=neuralShopProducts(neuralShopCategory)[Number(btn.dataset.productIndex)];if(product&&!product.disabled){product.action();refreshNeuralShopBalances();if(neuralShopModal?.classList.contains('show'))renderNeuralShop();}}));
    }
    function openNeuralShop(){if(!neuralShopModal)return;neuralShopModal.classList.remove('shop-enter');void neuralShopModal.offsetWidth;neuralShopModal.classList.add('show','shop-enter');neuralShopModal.setAttribute('aria-hidden','false');neuralShopCategory='best';currentPage=0;renderNeuralShop();}
    function closeNeuralShop(){if(!neuralShopModal)return;neuralShopModal.classList.remove('show');neuralShopModal.setAttribute('aria-hidden','true');}
    document.getElementById('shopOrbBtn')?.addEventListener('click',openNeuralShop);
    document.getElementById('closeShopBtn')?.addEventListener('click',closeNeuralShop);
    neuralShopModal?.addEventListener('click',event=>{if(event.target===neuralShopModal)closeNeuralShop();});
    document.addEventListener('keydown',event=>{if(event.key==='Escape')closeNeuralShop();});
    document.querySelectorAll('.neural-category').forEach(button=>button.addEventListener('click',()=>{neuralShopCategory=button.dataset.shopCategory;renderNeuralShop();}));

    document.getElementById('buyAllBtn')?.addEventListener('click', buyAllAvailable);
    document.getElementById('dailyGiftBtn')?.addEventListener('click', claimDailyGift);
    document.getElementById('rouletteBtn')?.addEventListener('click', openRoulette);
    document.getElementById('rouletteSpinBtn')?.addEventListener('click', spinRoulette);
    document.getElementById('rouletteCloseBtn')?.addEventListener('click', () => document.getElementById('rouletteOverlay')?.classList.remove('show'));
    document.getElementById('achBtn')?.addEventListener('click', () => { renderAchievements(); document.getElementById('achOverlay')?.classList.add('show'); });
    document.getElementById('achCloseBtn')?.addEventListener('click', () => document.getElementById('achOverlay')?.classList.remove('show'));
    document.getElementById('factCloseBtn')?.addEventListener('click', () => document.getElementById('factOverlay')?.classList.remove('show'));
    document.getElementById('settingsBtn')?.addEventListener('click', () => document.getElementById('settingsModal').classList.add('show'));

    applyGameStyle(localStorage.getItem('gameVisualStyle') || 'normal', false);
    document.getElementById('closeSettings')?.addEventListener('click', () => document.getElementById('settingsModal').classList.remove('show'));
    document.getElementById('resetGameBtn')?.addEventListener('click', () => { if (confirm("Сбросить всё? / Reset all?")) { localStorage.clear(); location.reload(); } });
    
    document.getElementById('newsBtn')?.addEventListener('click', () => document.getElementById('newsModal').classList.add('show'));
    document.getElementById('closeNewsBtn')?.addEventListener('click', () => document.getElementById('newsModal').classList.remove('show'));

    document.getElementById('langRu')?.addEventListener('click', () => setLanguage('ru'));
    document.getElementById('langEn')?.addEventListener('click', () => setLanguage('en'));
    document.getElementById('setLangRu')?.addEventListener('click', () => setLanguage('ru'));
    document.getElementById('setLangEn')?.addEventListener('click', () => setLanguage('en'));

    document.querySelectorAll('.color-btn').forEach(btn => btn.addEventListener('click', () => { applyButtonColor(btn.dataset.color); showToast(`🎨 ${btn.dataset.color}`); }));
    document.querySelectorAll('.shop-tab').forEach(tab => tab.addEventListener('click', () => switchShopTab(tab.dataset.tab)));

    document.getElementById('exportSaveBtn')?.addEventListener('click', exportProgress);
    document.getElementById('importSaveBtn')?.addEventListener('click', () => importInput.click());
    document.getElementById('promoBtn')?.addEventListener('click', () => document.getElementById('promoModal').classList.add('show'));
    document.getElementById('closePromoBtn')?.addEventListener('click', () => document.getElementById('promoModal').classList.remove('show'));
    document.getElementById('shareBtn')?.addEventListener('click', shareProgress);

    const fullscreenBtn = document.getElementById('fullscreenBtn');
    if (fullscreenBtn) { fullscreenBtn.addEventListener('click', () => { const el = document.documentElement; const isFull = document.fullscreenElement || document.webkitFullscreenElement; if (!isFull) { if (el.requestFullscreen) el.requestFullscreen(); else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen(); fullscreenBtn.innerText = t('off'); showToast("⛶ " + t('fullscreen')); } else { if (document.exitFullscreen) document.exitFullscreen(); else if (document.webkitExitFullscreen) document.webkitExitFullscreen(); fullscreenBtn.innerText = t('on'); showToast("⛶ " + t('fullscreen')); } }); }

    function applyServerReward(reward) {
        if (!reward || typeof reward !== 'object') return false;
        if (Number.isFinite(Number(reward.points))) points += Number(reward.points);
        if (Number.isFinite(Number(reward.stars))) { stars += Number(reward.stars); totalStarsEarned += Number(reward.stars); }
        if (Number.isFinite(Number(reward.data_crystals))) dataCrystals += Number(reward.data_crystals);
        updateUI(); saveGame(); return true;
    }
    document.getElementById('activatePromoBtn')?.addEventListener('click', async () => {
        const input = document.getElementById('promoInput');
        const code = String(input?.value || '').trim().toLowerCase();
        if (!code) { showToast(t('promo_bad')); return; }
        const button = document.getElementById('activatePromoBtn');
        button.disabled = true;
        try {
            const result = await callGameAdmin({ action: 'redeem_promo', code, player_id: playerId });
            applyServerReward(result.reward);
            showToast('🎫 Промокод активирован!');
            input.value = '';
            document.getElementById('promoModal').classList.remove('show');
        } catch (error) { showToast('❌ ' + (error?.message || 'Промокод не сработал.')); }
        finally { button.disabled = false; }
    });
    document.getElementById('soundToggleBtn')?.addEventListener('click', () => { currentSoundProfile = (currentSoundProfile + 1) % soundProfiles.length; localStorage.setItem('currentSoundProfile', currentSoundProfile); document.getElementById('soundToggleBtn').innerText = `${t('sound_toggle')} (${soundProfiles[currentSoundProfile].name})`; playClickSound(); saveGame(); showToast(`🔊 ${soundProfiles[currentSoundProfile].name}`); });
    const soundButton = document.getElementById('soundToggleBtn');
    if (soundButton) soundButton.innerText = `${t('sound_toggle')} (${soundProfiles[currentSoundProfile].name})`;

    function moveEyes(e) { const x = e.touches ? e.touches[0].clientX : e.clientX, y = e.touches ? e.touches[0].clientY : e.clientY; document.querySelectorAll('.pupil').forEach(p => { const rect = p.parentElement.parentElement.getBoundingClientRect(); const dx = x - (rect.left + rect.width / 2), dy = y - (rect.top + rect.height / 2); const ang = Math.atan2(dy, dx), dist = Math.min(4, Math.hypot(dx, dy) / 20); p.style.transform = `translate(${Math.cos(ang) * dist}px, ${Math.sin(ang) * dist}px)`; }); }
    document.addEventListener('mousemove', moveEyes); document.addEventListener('touchmove', moveEyes);

    let reloadSeconds = reloadTimeMinutes * 60;
    setInterval(() => { if (reloadSeconds > 0) { reloadSeconds--; const el = document.getElementById('reloadCountdown'); if (el) el.innerText = `${Math.floor(reloadSeconds / 60)}:${(reloadSeconds % 60).toString().padStart(2, '0')}`; if (reloadSeconds === 0) { showToast(t('reload_toast')); saveGame(); setTimeout(() => location.reload(), 2000); } } }, 1000);
    setInterval(() => {
        // Не обновляем lastSaveTime, пока игра скрыта: иначе фоновый таймер
        // может постоянно сдвигать момент ухода и обнулять офлайн-доход.
        if (document.visibilityState !== 'visible') return;
        const ok = saveGame();
        if (!ok) console.error('[SAVE] Автосохранение не удалось');
    }, 5000);
    window.addEventListener('pagehide', saveGame);
    window.addEventListener('beforeunload', saveGame);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveGame(); syncGameMusic(); });

    function openAdminPasswordPanel() {
        if (!supabaseClient) { showToast('❌ Сервер недоступен.'); return; }
        supabaseClient.auth.getSession().then(async ({ data }) => {
            if (data?.session) {
                try {
                    await callGameAdmin({ action: 'authorize' });
                    openAdminPanel();
                    return;
                } catch (e) {
                    await supabaseClient.auth.signOut();
                }
            }
            document.getElementById('adminEmailInput').value = '';
            document.getElementById('adminPasswordInput').value = '';
            document.getElementById('adminAuthStatus').textContent = '';
            document.getElementById('adminPasswordOverlay')?.classList.add('show');
            document.getElementById('adminEmailInput')?.focus();
        }).catch(() => {
            document.getElementById('adminPasswordOverlay')?.classList.add('show');
        });
    }
    function closeAdminPasswordPanel() {
        document.getElementById('adminPasswordInput').value = '';
        document.getElementById('adminPasswordOverlay')?.classList.remove('show');
    }
    document.getElementById('adminPasswordCancel')?.addEventListener('click', closeAdminPasswordPanel);
    document.getElementById('adminLoginBtn')?.addEventListener('click', async () => {
        const email = document.getElementById('adminEmailInput').value.trim();
        const password = document.getElementById('adminPasswordInput').value;
        const status = document.getElementById('adminAuthStatus');
        const button = document.getElementById('adminLoginBtn');
        if (!email || !password) { status.textContent = 'Введи email и пароль Supabase Auth.'; return; }
        button.disabled = true;
        status.textContent = 'Проверяем права администратора...';
        try {
            const { error } = await supabaseClient.auth.signInWithPassword({ email, password });
            if (error) throw error;
            await callGameAdmin({ action: 'authorize' });
            closeAdminPasswordPanel();
            openAdminPanel();
            showToast('✅ Вход администратора выполнен.');
        } catch (e) {
            await supabaseClient.auth.signOut();
            status.textContent = e.message || 'Не удалось войти.';
        } finally {
            button.disabled = false;
        }
    });
    document.getElementById('adminPasswordInput')?.addEventListener('keydown', e => {
        if (e.key === 'Enter') document.getElementById('adminLoginBtn')?.click();
    });

    let adminCurrentTab = 'game';
    function renderAdminBody() {
        const body = document.getElementById('adminBody'); if (!body) return;
        if (adminCurrentTab === 'overview') {
            body.innerHTML = '<div class="admin-center-head"><strong>🎛️ Центр управления Neural Game</strong><button id="adminOverviewRefresh" type="button">Обновить</button></div><div class="admin-overview-grid"><div class="admin-overview-card"><span>🟢 Игроков онлайн</span><strong id="adminOverviewOnline">—</strong><small>Активность за последние 5 минут</small></div><div class="admin-overview-card"><span>⚡ Активных событий</span><strong id="adminOverviewEvents">—</strong><small>Глобальные эффекты сейчас</small></div><div class="admin-overview-card"><span>🛠️ Действий в истории</span><strong id="adminOverviewHistory">—</strong><small>Последние записи журнала</small></div><div class="admin-overview-card"><span>🐛 Неразобранных ошибок</span><strong id="adminOverviewErrors">—</strong><small>Отчёты об ошибках игры</small></div></div><div class="admin-overview-section"><strong>🔥 Активные события</strong><div id="adminOverviewActive" class="admin-center-list">Загрузка...</div></div><div class="admin-overview-section"><strong>🕘 Последние действия</strong><div id="adminOverviewHistoryList" class="admin-center-list">Загрузка...</div></div><div id="adminOverviewStatus" class="admin-overview-status" role="status">Загрузка данных...</div>';
            const refresh = async () => {
                const status = document.getElementById('adminOverviewStatus');
                status.textContent = 'Обновление данных...';
                try {
                    const data = await callGameAdmin({ action: 'get_admin_data' });
                    document.getElementById('adminOverviewOnline').textContent = data.online_count == null ? 'Недоступно' : String(data.online_count);
                    document.getElementById('adminOverviewEvents').textContent = String((data.active_events || []).length);
                    document.getElementById('adminOverviewHistory').textContent = String((data.history || []).length);
                    document.getElementById('adminOverviewErrors').textContent = data.unresolved_error_count == null ? 'Недоступно' : String(data.unresolved_error_count);
                    const eventLabels = { rainbow: 'Радужный фон', global_failure: 'Глобальный сбой', digital_rain: 'Цифровой дождь', star_rain: 'Звёздный дождь', brain_dialogue: 'Речь мозга', global_announcement: 'Глобальное объявление', global_boss: 'Глобальный босс', reality_flip: 'Переворот реальности' };
                    const events = data.active_events || [];
                    document.getElementById('adminOverviewActive').innerHTML = events.length ? events.slice(0,5).map(event => '<div class="admin-center-card"><strong>' + escapeHTML(eventLabels[event.feature] || event.feature) + '</strong><span>Запустил: ' + escapeHTML(event.started_by_name || 'Неизвестно') + '</span><small>' + (event.created_at ? new Date(event.created_at).toLocaleString() : 'Время неизвестно') + '</small></div>').join('') : '<div class="admin-overview-empty">Активных событий сейчас нет.</div>';
                    const history = data.history || [];
                    document.getElementById('adminOverviewHistoryList').innerHTML = history.length ? history.slice(0,5).map(item => '<div class="admin-center-card"><strong>' + escapeHTML(item.event_label || item.event_key || 'Действие') + '</strong><span>Администратор: ' + escapeHTML(item.actor_name || 'Неизвестно') + '</span><small>' + (item.created_at ? new Date(item.created_at).toLocaleString() : '') + ' · ' + (item.action === 'started' ? 'Запущено' : item.action === 'stopped' ? 'Остановлено' : 'Команда') + '</small>' + (item.details ? '<p>' + escapeHTML(item.details) + '</p>' : '') + '</div>').join('') : '<div class="admin-overview-empty">История пока пустая.</div>';
                    status.textContent = 'Данные обновлены: ' + new Date().toLocaleTimeString();
                } catch (error) {
                    status.textContent = 'Не удалось загрузить обзор: ' + (error?.message || 'ошибка');
                }
            };
            document.getElementById('adminOverviewRefresh').onclick = refresh;
            refresh();
        }
        else if (adminCurrentTab === 'game') { 
            body.innerHTML = `<div class="admin-item"><span>Дать очков:</span><input type="number" id="admPointsInput" class="admin-input" placeholder="1000"></div><div class="admin-item"><span></span><button id="admPoints">Дать</button></div><div class="admin-item"><span>Дать звёзд:</span><input type="number" id="admStarsInput" class="admin-input" placeholder="100"></div><div class="admin-item"><span></span><button id="admStars">Дать</button></div><div class="admin-item"><span>Купить все нейросети</span><button id="admBuyAll">Купить</button></div><div class="admin-item"><span>Секретный Босс</span><button id="admBoss">Спавн</button></div><div class="admin-item"><span>Сбросить прогресс</span><button id="admReset">Сброс</button></div>`; 
            document.getElementById('admPoints').onclick = () => { const v = parseInt(document.getElementById('admPointsInput').value) || 1000; points += v; updateUI(); saveGame(); showToast(`+${formatNumber(v)}🧠`); }; 
            document.getElementById('admStars').onclick = () => { const v = parseInt(document.getElementById('admStarsInput').value) || 100; stars += v; totalStarsEarned += v; updateUI(); saveGame(); showToast(`+${formatNumber(v)}⭐`); }; 
            document.getElementById('admBuyAll').onclick = () => { upgrades.forEach((u) => { if (!u.purchased) { u.purchased = true; purchasedCount++; } }); updateUI(); renderShopNeurons(); saveGame(); showToast(t('all_neurons')); }; 
            document.getElementById('admBoss').onclick = () => { spawnBoss(); showToast('🐛 Босс заспавнен!'); }; 
            document.getElementById('admReset').onclick = () => { if (confirm("Сброс?")) { localStorage.clear(); location.reload(); } }; 
        } 
        else if (adminCurrentTab === 'settings') {
            body.innerHTML = `<div class="admin-item"><span>Показать в игре кнопку «Админ панель»</span><button id="admShowAdminButton" style="background:#888;">Загрузка...</button></div><div class="admin-item"><span>Открыть все пасы</span><button onclick="alert('Функция в разработке')">Открыть</button></div>`;
            const visibilityButton = document.getElementById('admShowAdminButton');
            const loadVisibility = async () => {
                const { data, error } = await supabaseClient.from('admin_settings').select('show_admin_button').eq('id', 1).maybeSingle();
                if (error) { visibilityButton.textContent = 'Ошибка'; showToast('Не удалось загрузить настройку кнопки.'); return; }
                const enabled = data?.show_admin_button === true;
                visibilityButton.textContent = enabled ? 'Скрыть в игре' : 'Показать в игре';
                visibilityButton.style.background = enabled ? '#168c45' : '#888';
                const menuButton = document.getElementById('adminMenuButton');
                if (menuButton) menuButton.classList.toggle('hidden', !enabled);
                visibilityButton.onclick = async () => {
                    visibilityButton.disabled = true;
                    try {
                        await callGameAdmin({ action: 'set_admin_button_visibility', enabled: !enabled });
                        await loadVisibility();
                        showToast(!enabled ? 'Кнопка «Админ панель» показана в игре.' : 'Кнопка «Админ панель» скрыта.');
                    } catch (error) { showToast('Не удалось сохранить настройку: ' + (error?.message || 'ошибка')); }
                    finally { visibilityButton.disabled = false; }
                };
            };
            loadVisibility();
        }
        else if (adminCurrentTab === 'abuse') {
            body.innerHTML = `
                <div class="admin-item">
                    <span>Выдать награду по нику</span>
                    <div style="display:flex; flex-direction:column; gap:5px; width:100%;">
                        <input type="text" id="admTargetNick" class="admin-input" style="width:100%; text-align:left;" placeholder="Ник игрока...">
                        <input type="number" id="admTargetAmount" class="admin-input" style="width:100%;" placeholder="Сумма...">
                        <select id="admTargetType" class="admin-input" style="width:100%;">
                            <option value="give_points">Очки 🧠</option>
                            <option value="give_stars">Звёзды ⭐</option>
                        </select>
                        <button id="admTargetGive" style="background:#ffd700; color:#000; font-weight:bold;">Выдать</button>
                    </div>
                </div>
                <div class="admin-item">
                    <span>Переворот реальности</span>
                    <button id="admRealityFlipToggle" style="background:#888;">${activeAbuseEffects.includes('reality_flip') ? 'Отключить' : 'Запустить'}</button>
                </div>
                <div class="admin-item">
                    <span>Начать админ абьюз (радужный фон)</span>
                    <button id="admRainbowToggle" style="background:#888;">${activeAbuseEffects.includes('rainbow') ? 'Закончить' : 'Начать'}</button>
                </div>
                <div class="admin-item">
                    <span>Звёздный дождь</span>
                    <button id="admStarRain" style="background:#888;">Начать</button>
                </div>
                <div class="admin-item">
                    <span>Сказать от лица мозга</span>
                    <input type="text" id="admBrainText" class="admin-input" style="width:100px;" placeholder="Текст...">
                    <button id="admBrainSay" style="background:#888;">Начать</button>
                </div>
                <div class="admin-item">
                    <span>Глобальный сбой</span>
                    <button id="admGlobalFailureToggle" style="background:#888;">${activeAbuseEffects.includes('global_failure') ? 'Отключить' : 'Запустить'}</button>
                </div>
                <div class="admin-item">
                    <span>Цифровой дождь</span>
                    <button id="admDigitalRainToggle" style="background:#888;">${activeAbuseEffects.includes('digital_rain') ? 'Отключить' : 'Запустить'}</button>
                </div>
                <div class="admin-item">
                    <span>Глобальное объявление</span>
                    <div style="display:flex;flex-direction:column;gap:6px;width:100%;">
                        <textarea id="admAnnouncementText" class="admin-input" maxlength="300" rows="3" placeholder="Сообщение для всех игроков..." style="width:100%;text-align:left;resize:vertical;"></textarea>
                        <button id="admGlobalAnnouncement" style="background:#168c45;">${activeAbuseEffects.includes('global_announcement') ? 'Остановить объявление' : 'Отправить всем'}</button>
                    </div>
                </div>
                <div class="admin-item">
                    <span>Запустить босса</span>
                    <button id="admGlobalBoss" style="background:#888;">Начать</button>
                </div>
            `;
            
            document.getElementById('admTargetGive').onclick = async () => {
                const nick = document.getElementById('admTargetNick').value.trim();
                const amount = document.getElementById('admTargetAmount').value;
                const type = document.getElementById('admTargetType').value;
                if (!nick || !amount) { showToast('Заполни ник и сумму!'); return; }
                
                if (!supabaseClient) return;
                const { data } = await supabaseClient.from('player_profiles').select('player_name').eq('player_name', nick).maybeSingle();
                if (!data) { showToast('❌ Игрок с таким ником не найден!'); return; }
                
                await sendAdminCommand(type, amount, nick);
                showToast(`✅ Отправлено для ${nick}`);
                document.getElementById('admTargetNick').value = '';
                document.getElementById('admTargetAmount').value = '';
            };

            document.getElementById('admRealityFlipToggle').onclick = async () => {
                const enable = !activeAbuseEffects.includes('reality_flip');
                try { await toggleAbuseEffect('reality_flip', enable); await loadActiveAbuse(); renderAdminBody(); showToast(enable ? '🌀 Реальность перевёрнута!' : 'Реальность восстановлена.'); }
                catch (error) { showToast('❌ ' + (error?.message || 'Не удалось изменить эффект.')); }
            };
            document.getElementById('admRainbowToggle').onclick = async () => {
                const enable = !activeAbuseEffects.includes('rainbow');
                try {
                    await toggleAbuseEffect('rainbow', enable);
                    await loadActiveAbuse();
                    renderAdminBody();
                    showToast(enable ? '🌈 Радужный фон включён!' : 'Радужный фон выключен.');
                } catch (error) {
                    showToast('❌ ' + (error?.message || 'Не удалось изменить радужный фон.'));
                }
            };
            document.getElementById('admStarRain').onclick = async () => {
                const enable = !activeAbuseEffects.includes('star_rain');
                try { await toggleAbuseEffect('star_rain', enable); await loadActiveAbuse(); renderAdminBody(); showToast(enable ? '🌟 Звёздный дождь запущен!' : 'Звёздный дождь остановлен.'); }
                catch (error) { showToast('❌ ' + (error?.message || 'Ошибка переключения.')); }
            };
            document.getElementById('admBrainSay').onclick = async () => {
                const enable = !activeAbuseEffects.includes('brain_dialogue');
                try {
                    if (enable) { const v = document.getElementById('admBrainText').value.trim(); if (!v) { showToast('Введи текст для мозга.'); return; } await sendAdminCommand('dialogue', v); }
                    else await toggleAbuseEffect('brain_dialogue', false);
                    await loadActiveAbuse(); renderAdminBody(); showToast(enable ? 'Реплика мозга показана.' : 'Реплика мозга остановлена.');
                } catch (error) { showToast('❌ ' + (error?.message || 'Ошибка переключения.')); }
            };
            document.getElementById('admGlobalFailureToggle').onclick = async () => {
                const enable = !activeAbuseEffects.includes('global_failure');
                try {
                    await toggleAbuseEffect('global_failure', enable);
                    await loadActiveAbuse();
                    renderAdminBody();
                    showToast(enable ? '⚠️ Глобальный сбой запущен!' : 'Глобальный сбой остановлен.');
                } catch (error) { showToast('❌ ' + (error?.message || 'Не удалось изменить эффект.')); }
            };
            document.getElementById('admDigitalRainToggle').onclick = async () => {
                const enable = !activeAbuseEffects.includes('digital_rain');
                try {
                    await toggleAbuseEffect('digital_rain', enable);
                    await loadActiveAbuse();
                    renderAdminBody();
                    showToast(enable ? '💻 Цифровой дождь запущен!' : 'Цифровой дождь остановлен.');
                } catch (error) { showToast('❌ ' + (error?.message || 'Не удалось изменить эффект.')); }
            };
            document.getElementById('admGlobalAnnouncement').onclick = async () => {
                const input = document.getElementById('admAnnouncementText');
                const isActive = activeAbuseEffects.includes('global_announcement');
                try {
                    if (isActive) {
                        await toggleAbuseEffect('global_announcement', false);
                        await loadActiveAbuse();
                        renderAdminBody();
                        showToast('📢 Глобальное объявление остановлено.');
                        return;
                    }
                    const message = input?.value.trim();
                    if (!message) { showToast('Напиши текст объявления.'); return; }
                    await sendAdminCommand('global_announcement', message);
                    input.value = '';
                    await loadActiveAbuse();
                    renderAdminBody();
                    showToast('📢 Объявление отправлено всем игрокам!');
                } catch (error) { showToast('❌ ' + (error?.message || 'Не удалось изменить объявление.')); }
            };
            document.getElementById('admGlobalBoss').onclick = async () => {
                const enable = !activeAbuseEffects.includes('global_boss');
                try { await toggleAbuseEffect('global_boss', enable); await loadActiveAbuse(); renderAdminBody(); showToast(enable ? 'Босс запущен!' : 'Босс остановлен.'); }
                catch (error) { showToast('❌ ' + (error?.message || 'Ошибка переключения.')); }
            };
        }
        else if (adminCurrentTab === 'promos') {
            body.innerHTML = '<div class="admin-item"><span>Новый промокод</span><input id="admPromoCode" class="admin-input" placeholder="CODE"></div><div id="admPromoRewards"></div><div class="admin-item"><span>Лимит активаций (пусто — без лимита)</span><input id="admPromoLimit" class="admin-input" type="number" min="1" placeholder="∞"></div><div class="admin-promo-actions"><button id="admCreatePromo" class="admin-action-btn">Создать промокод</button><button id="admDeleteAllPromos" class="admin-danger-btn">Удалить все промокоды</button></div><div id="admPromoList">Загрузка...</div>';
            const rewardsBox = document.getElementById('admPromoRewards');
            const load = async () => {
                const catalog = await callGameAdmin({ action: 'get_reward_catalog' });
                const rewardCatalog = Object.fromEntries((catalog.rewards || []).map(r => [r.reward_key, { label: r.label, icon: r.icon }]));
                rewardsBox.innerHTML = (catalog.rewards || []).map(r => '<div class="admin-item"><span>' + escapeHTML(r.icon) + ' ' + escapeHTML(r.label) + '</span><input class="admin-input" type="number" min="0" data-reward-key="' + escapeHTML(r.reward_key) + '" placeholder="0"></div>').join('');
                const data = await callGameAdmin({ action: 'list_promos' });
                const list = document.getElementById('admPromoList');
                list.innerHTML = (data.promos || []).map(p => {
                    const rewardText = Object.entries(p.reward || {}).filter(([, value]) => Number(value) > 0).map(([key, value]) => {
                        const item = rewardCatalog[key];
                        return (item ? item.icon + ' ' + item.label : key) + ': ' + formatNumber(Number(value));
                    }).join(', ');
                    return '<div class="admin-item"><span>🎟️ ' + escapeHTML(p.code) + ' · ' + escapeHTML(rewardText || 'Награда не указана') + '</span><button type="button" class="admin-danger-btn" data-delete-promo="' + p.id + '">Удалить</button></div>';
                }).join('') || 'Промокодов пока нет.';
                list.querySelectorAll('[data-delete-promo]').forEach(btn => btn.onclick = async () => { if(!confirm('Удалить промокод? Его активации также будут удалены.')) return; btn.disabled=true; try { await callGameAdmin({ action:'delete_promo', id:Number(btn.dataset.deletePromo) }); showToast('🗑️ Промокод удалён.'); await load(); } catch(e) { showToast('❌ '+e.message); btn.disabled=false; } });
            };
            document.getElementById('admDeleteAllPromos').onclick = async () => {
                if (!confirm('Удалить ВСЕ промокоды и историю их активаций? Это действие нельзя отменить.')) return;
                const button=document.getElementById('admDeleteAllPromos'); button.disabled=true;
                try { const result=await callGameAdmin({action:'delete_all_promos'}); showToast('🗑️ Удалено промокодов: '+(result.deleted_count||0)); await load(); }
                catch(e) { showToast('❌ '+(e.message||'Ошибка удаления')); }
                finally { button.disabled=false; }
            };
            document.getElementById('admCreatePromo').onclick = async () => {
                const reward = {}; rewardsBox.querySelectorAll('[data-reward-key]').forEach(input => { const n=Number(input.value); if(n>0) reward[input.dataset.rewardKey]=n; });
                const button=document.getElementById('admCreatePromo'); button.disabled=true;
                try { await callGameAdmin({ action:'create_promo', code:document.getElementById('admPromoCode').value, reward, max_uses:document.getElementById('admPromoLimit').value || null }); showToast('✅ Промокод создан в Supabase.'); await load(); }
                catch(e) { showToast('❌ '+(e.message||'Ошибка')); } finally { button.disabled=false; }
            };
            load().catch(e => { document.getElementById('admPromoList').textContent='Ошибка: '+e.message; });
        }
        else if (adminCurrentTab === 'gifts') {
            body.innerHTML = '<div class="admin-item"><span>Название подарка</span><input id="admGiftTitle" class="admin-input" placeholder="Подарок всем"></div><div class="admin-item"><span>Сообщение игрокам</span><input id="admGiftMessage" class="admin-input" placeholder="Спасибо за игру!"></div><div id="admGiftRewards"></div><button id="admCreateGift" class="admin-action-btn">Отправить подарок всем</button><div id="admGiftList">Загрузка...</div>';
            const rewardsBox=document.getElementById('admGiftRewards');
            const load=async()=>{ const catalog=await callGameAdmin({action:'get_reward_catalog'}); rewardsBox.innerHTML=(catalog.rewards||[]).map(r=>'<div class="admin-item"><span>'+escapeHTML(r.icon)+' '+escapeHTML(r.label)+'</span><input class="admin-input" type="number" min="0" data-reward-key="'+escapeHTML(r.reward_key)+'" placeholder="0"></div>').join(''); const data=await callGameAdmin({action:'list_global_gifts'}); const list=document.getElementById('admGiftList'); list.innerHTML=(data.gifts||[]).map(g=>'<div class="admin-item"><span>🎁 '+escapeHTML(g.title)+' · '+escapeHTML(Object.entries(g.rewards||{}).map(([k,v])=>k+': '+v).join(', '))+'</span><button type="button" class="admin-danger-btn" data-delete-gift="'+g.id+'">Удалить подарок</button></div>').join('')||'Подарков пока нет.'; list.querySelectorAll('[data-delete-gift]').forEach(btn=>btn.onclick=async()=>{if(!confirm('Удалить этот подарок из Supabase?'))return;btn.disabled=true;try{await callGameAdmin({action:'delete_global_gift',id:Number(btn.dataset.deleteGift)});showToast('🗑️ Подарок удалён.');await load();}catch(e){showToast('❌ '+e.message);btn.disabled=false;}});};
            document.getElementById('admCreateGift').onclick=async()=>{const rewards={};rewardsBox.querySelectorAll('[data-reward-key]').forEach(input=>{const n=Number(input.value);if(n>0)rewards[input.dataset.rewardKey]=n;});const btn=document.getElementById('admCreateGift');btn.disabled=true;try{await callGameAdmin({action:'create_global_gift',title:document.getElementById('admGiftTitle').value,message:document.getElementById('admGiftMessage').value,rewards});showToast('🎁 Глобальный подарок опубликован!');await load();}catch(e){showToast('❌ '+(e.message||'Ошибка'));}finally{btn.disabled=false;}};
            load().catch(e=>{document.getElementById('admGiftList').textContent='Ошибка: '+e.message;});
        }
        else if (adminCurrentTab === 'bosses') {
            body.innerHTML = '<div class="admin-item"><span>Секретный босс</span><button id="admBossStart">Запустить</button><button id="admBossStop">Остановить</button></div><div id="admBossStatus">Загрузка...</div>';
            const refresh=async()=>{const data=await callGameAdmin({action:'get_admin_data'});const active=(data.active_events||[]).some(e=>e.feature==='global_boss');document.getElementById('admBossStatus').textContent=active?'Босс сейчас активен.':'Босс сейчас не активен.';};
            document.getElementById('admBossStart').onclick=async()=>{try{await callGameAdmin({action:'boss_control',enabled:true});await refresh();showToast('🐛 Босс запущен.');}catch(e){showToast('❌ '+e.message);}};
            document.getElementById('admBossStop').onclick=async()=>{try{await callGameAdmin({action:'boss_control',enabled:false});await refresh();showToast('Босс остановлен.');}catch(e){showToast('❌ '+e.message);}};
            refresh().catch(e=>{document.getElementById('admBossStatus').textContent='Ошибка: '+e.message;});
        }
        else if (adminCurrentTab === 'events' || adminCurrentTab === 'history') {
            body.innerHTML = '<div class="admin-center-head"><strong>' + (adminCurrentTab === 'events' ? 'Активные глобальные события' : 'История действий администратора') + '</strong><button id="adminCenterRefresh" type="button">Обновить</button></div><div id="adminCenterList" class="admin-center-list">Загрузка...</div>';
            const list = document.getElementById('adminCenterList');
            const loadAdminCenter = async () => {
                list.textContent = 'Загрузка...';
                try {
                    const data = await callGameAdmin({ action: 'get_admin_data' });
                    if (adminCurrentTab === 'events') {
                        const events = data.active_events || [];
                        if (!events.length) { list.textContent = 'Сейчас активных событий нет.'; return; }
                        const labels = { rainbow: 'Радужный фон', global_failure: 'Глобальный сбой', digital_rain: 'Цифровой дождь', star_rain: 'Звёздный дождь', brain_dialogue: 'Речь мозга', global_announcement: 'Глобальное объявление', global_boss: 'Глобальный босс', reality_flip: 'Переворот реальности' };
                        list.innerHTML = events.map(event => '<div class="admin-center-card"><strong>' + escapeHTML(labels[event.feature] || event.feature) + '</strong><span>Запустил: ' + escapeHTML(event.started_by_name || 'Неизвестно') + '</span><small>' + (event.created_at ? new Date(event.created_at).toLocaleString() : 'Время неизвестно') + '</small><button type="button" data-stop-event="' + escapeHTML(event.feature) + '">Остановить</button></div>').join('');
                        list.querySelectorAll('[data-stop-event]').forEach(button => button.onclick = async () => {
                            button.disabled = true;
                            try { await toggleAbuseEffect(button.dataset.stopEvent, false); await loadActiveAbuse(); await loadAdminCenter(); showToast('Событие остановлено.'); }
                            catch (error) { button.disabled = false; showToast('❌ ' + (error?.message || 'Ошибка остановки.')); }
                        });
                    } else {
                        const history = data.history || [];
                        if (!history.length) { list.textContent = 'История пока пустая.'; return; }
                        const labels = { rainbow: 'Радужный фон', global_failure: 'Глобальный сбой', digital_rain: 'Цифровой дождь', star_rain: 'Звёздный дождь', brain_dialogue: 'Речь мозга', global_announcement: 'Глобальное объявление', global_boss: 'Глобальный босс', reality_flip: 'Переворот реальности', give_points: 'Выдача очков', give_stars: 'Выдача звёзд', dialogue: 'Речь мозга', spawn_global_boss: 'Запуск босса' };
                        list.innerHTML = history.map(item => '<div class="admin-center-card"><strong>' + escapeHTML(labels[item.event_key] || item.event_label || item.event_key) + '</strong><span>Администратор: ' + escapeHTML(item.actor_name || 'Неизвестно') + '</span><small>' + (item.created_at ? new Date(item.created_at).toLocaleString() : '') + ' · ' + (item.action === 'started' ? 'Запущено' : item.action === 'stopped' ? 'Остановлено' : 'Команда') + '</small>' + (item.details ? '<p>' + escapeHTML(item.details) + '</p>' : '') + '</div>').join('');
                    }
                } catch (error) { list.textContent = 'Не удалось загрузить: ' + (error?.message || 'ошибка'); }
            };
            document.getElementById('adminCenterRefresh').onclick = loadAdminCenter;
            loadAdminCenter();
        }
    }
    // Скрытый второй способ открыть админ-панель: три быстрых нажатия на таймер перезагрузки.
    const reloadTimerElement = document.getElementById('reloadTimer');
    let reloadTimerAdminTapCount = 0;
    let reloadTimerAdminTapReset = null;
    reloadTimerElement?.addEventListener('click', () => {
        reloadTimerAdminTapCount++;
        if (reloadTimerAdminTapReset) clearTimeout(reloadTimerAdminTapReset);
        if (reloadTimerAdminTapCount >= 3) {
            reloadTimerAdminTapCount = 0;
            clearTimeout(reloadTimerAdminTapReset);
            reloadTimerAdminTapReset = null;
            openAdminPasswordPanel();
            return;
        }
        reloadTimerAdminTapReset = setTimeout(() => {
            reloadTimerAdminTapCount = 0;
            reloadTimerAdminTapReset = null;
        }, 1800);
    });

    document.getElementById('adminMenuButton')?.addEventListener('click', openAdminPasswordPanel);
    function openAdminPanel() { const overlay = document.getElementById('adminOverlay'); if (!overlay) return; adminCurrentTab = 'overview'; document.querySelectorAll('.admin-tab').forEach(t => t.classList.toggle('active', t.dataset.tab === 'overview')); renderAdminBody(); overlay.classList.add('show'); }
    const versionEl = document.getElementById('menuVersion'); if (versionEl) { versionEl.style.cursor = 'pointer'; versionEl.addEventListener('click', openAdminPasswordPanel); }
    document.querySelectorAll('.admin-tab').forEach(tab => { tab.addEventListener('click', () => { document.querySelectorAll('.admin-tab').forEach(t => t.classList.remove('active')); tab.classList.add('active'); adminCurrentTab = tab.dataset.tab; renderAdminBody(); }); });
    document.getElementById('adminCloseBtn')?.addEventListener('click', () => document.getElementById('adminOverlay')?.classList.remove('show'));
    document.getElementById('adminOverlay')?.addEventListener('click', (e) => { if (e.target.id === 'adminOverlay') document.getElementById('adminOverlay').classList.remove('show'); });

    applyTranslations(); loadGame(); checkDailyFact();

    // ===== НЕЙРОСЕТЬ-КЛОН: локальный автоматический сбор очков =====
    let neuralCloneLevel = Math.max(0, Number(localStorage.getItem('ngNeuralCloneLevel')) || 0);
    function renderNeuralClone() {
        const levelEl = document.getElementById('neuralCloneLevel');
        const rateEl = document.getElementById('neuralCloneRate');
        const upgradeBtn = document.getElementById('neuralCloneUpgrade');
        if (levelEl) levelEl.textContent = String(neuralCloneLevel);
        if (rateEl) rateEl.textContent = String(neuralCloneLevel * 5);
        if (upgradeBtn) {
            const cost = neuralCloneLevel === 0 ? 25000 : Math.floor(25000 * Math.pow(1.8, neuralCloneLevel));
            upgradeBtn.textContent = neuralCloneLevel === 0 ? 'Создать клона — ' + formatNumber(cost) + ' 🧠' : 'Улучшить — ' + formatNumber(cost) + ' 🧠';
            upgradeBtn.disabled = points < cost;
        }
    }
    document.getElementById('neuralCloneBtn')?.addEventListener('click', () => {
        renderNeuralClone();
        document.getElementById('neuralCloneModal')?.classList.add('show');
    });
    document.getElementById('neuralCloneClose')?.addEventListener('click', () => document.getElementById('neuralCloneModal')?.classList.remove('show'));
    document.getElementById('neuralCloneUpgrade')?.addEventListener('click', () => {
        const cost = neuralCloneLevel === 0 ? 25000 : Math.floor(25000 * Math.pow(1.8, neuralCloneLevel));
        if (points < cost) { showToast('Не хватает очков для клона.'); return; }
        points -= cost; neuralCloneLevel++; localStorage.setItem('ngNeuralCloneLevel', String(neuralCloneLevel));
        updateUI(); saveGame(); renderNeuralClone(); showToast('🧠 Нейросеть-клон улучшена!');
    });
    window.setInterval(() => {
        if (neuralCloneLevel <= 0) return;
        points += neuralCloneLevel * 5;
        updateUI();
        if (Date.now() % 5000 < 1000) saveGame();
    }, 1000);

    // ===== МИНИ-ИГРА «ПАМЯТЬ» =====
    let memorySequence = [], memoryInput = [], memoryRound = 0, memoryLocked = false;
    const memorySymbols = ['🧠','⚡','💎','⭐'];
    function renderMemoryButtons() {
        const grid = document.getElementById('memoryButtons');
        if (!grid) return;
        grid.innerHTML = memorySymbols.map((symbol,index) => '<button type="button" class="memory-symbol-btn" data-memory-index="' + index + '">' + symbol + '</button>').join('');
        grid.querySelectorAll('[data-memory-index]').forEach(button => button.onclick = () => {
            if (memoryLocked) return;
            const index = Number(button.dataset.memoryIndex);
            memoryInput.push(index);
            if (memoryInput[memoryInput.length - 1] !== memorySequence[memoryInput.length - 1]) {
                memoryLocked = true;
                document.getElementById('memoryStatus').textContent = 'Не получилось. Нажми «Начать заново».';
                document.getElementById('memoryRestart').hidden = false;
                return;
            }
            if (memoryInput.length === memorySequence.length) {
                if (memoryRound >= 3) {
                    points += 5000; stars += 10; totalStarsEarned += 10; updateUI(); saveGame();
                    document.getElementById('memoryStatus').textContent = 'Победа! Награда: +5 000 🧠 и +10 ⭐';
                    document.getElementById('memoryRestart').hidden = false;
                    memoryLocked = true;
                } else {
                    memoryRound++;
                    memorySequence.push(Math.floor(Math.random() * memorySymbols.length));
                    memoryInput = [];
                    document.getElementById('memoryStatus').textContent = 'Раунд ' + memoryRound + '/3. Повтори последовательность.';
                    window.setTimeout(showMemorySequence, 500);
                }
            }
        });
    }
    function showMemorySequence() {
        memoryLocked = true;
        const status = document.getElementById('memoryStatus');
        status.textContent = 'Запоминай последовательность...';
        const buttons = [...document.querySelectorAll('#memoryButtons [data-memory-index]')];
        memorySequence.forEach((value,index) => window.setTimeout(() => {
            buttons.forEach(button => button.classList.remove('memory-highlight'));
            buttons[value]?.classList.add('memory-highlight');
            if (index === memorySequence.length - 1) window.setTimeout(() => {
                buttons.forEach(button => button.classList.remove('memory-highlight'));
                memoryLocked = false;
                status.textContent = 'Твой ход!';
            }, 700);
        }, index * 850));
    }
    function startMemoryGame() {
        memoryRound = 1; memoryInput = []; memorySequence = [Math.floor(Math.random() * memorySymbols.length),Math.floor(Math.random() * memorySymbols.length),Math.floor(Math.random() * memorySymbols.length)];
        memoryLocked = true; document.getElementById('memoryRestart').hidden = true;
        renderMemoryButtons();
        document.getElementById('memoryStatus').textContent = 'Раунд 1/3. Повтори последовательность.';
        showMemorySequence();
    }
    document.getElementById('memoryGameBtn')?.addEventListener('click', () => { document.getElementById('memoryGameModal')?.classList.add('show'); startMemoryGame(); });
    document.getElementById('memoryGameClose')?.addEventListener('click', () => document.getElementById('memoryGameModal')?.classList.remove('show'));
    loadActiveAbuse();
});
