// Conversational Mayura tests (24 Nov 2026, owner order, zero cost).
// Mic input + Gemini answer via the Apps Script proxy, canned fallback
// when the AI is unreachable, same deep male voice (pitch 0.76, rate
// 0.95) for spoken answers. Typed questions are answered in the panel
// the same way (mayuraSendText → mayuraAsk, 24 Nov 2026 owner order —
// the old WhatsApp Send was overridden; Send never opens WhatsApp).
//
// Part A (jsdom): the Mayura panel in index.html.
// Part B (node vm): the Mayura branch of sheets-apps-script/Code.gs,
// run with mocked Apps Script globals — no real key, no network.
//
// Run:  node mayura-conversational.test.js      (from this directory)
//        npm test                               (runs all test files)

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const INDEX_HTML = path.join(__dirname, '..', 'index.html');
const CODE_GS = path.join(__dirname, '..', 'sheets-apps-script', 'Code.gs');

const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// Part A — client (index.html inline script)
// ---------------------------------------------------------------------------

// Extract the single inline <script> (no src) from index.html.
function inlineScript() {
    const html = fs.readFileSync(INDEX_HTML, 'utf8');
    const m = html.match(/<script>([\s\S]*?)<\/script>/);
    assert.ok(m, 'inline script block not found in index.html');
    return { html, script: m[1] };
}

// Mock SpeechRecognition: tests drive onresult/onerror by hand.
function makeSpeechRecognition() {
    class MockSR {
        constructor() {
            MockSR.instances.push(this);
            this.lang = '';
            this.interimResults = false;
            this.maxAlternatives = 1;
            this.continuous = false;
            this.onresult = null;
            this.onerror = null;
            this.onend = null;
        }
        start() {}
        stop() {}
    }
    MockSR.instances = [];
    return MockSR;
}

// Build a fresh page. opts: { voices, speechRecognition, fetchImpl }
function loadPage(opts) {
    opts = opts || {};
    const { html, script } = inlineScript();
    const spoken = [];
    const audioPlayed = [];
    const opened = [];
    const sheetCalls = [];
    const fetchCalls = [];
    let voiceList = Array.isArray(opts.voices) ? opts.voices : [];
    let fetchImpl = opts.fetchImpl || null;

    const dom = new JSDOM(html, {
        url: 'https://availoservices.in/',
        runScripts: 'outside-only',
        pretendToBeVisual: true,
        beforeParse(window) {
            // jsdom has no Element.scrollTo; the services carousel
            // auto-advance calls it on a timer, which throws in long
            // tests (e.g. the 5 s proxy-timeout test) — stub it out.
            window.Element.prototype.scrollTo = function () {};
            if (opts.voices !== null) {
                window.speechSynthesis = {
                    getVoices: () => voiceList.slice(),
                    speak: u => { spoken.push(u); },
                    cancel: () => {},
                    onvoiceschanged: null,
                };
            }
            window.SpeechSynthesisUtterance = class {
                constructor(text) { this.text = text; this.lang = ''; this.voice = null; this.pitch = 1; this.rate = 1; this.onend = null; this.onerror = null; }
            };
            window.Audio = class {
                constructor(src) { this.src = src; this.onended = null; this.onerror = null; audioPlayed.push(this); }
                play() { return Promise.resolve(); }
                pause() {}
            };
            window.open = (url) => { opened.push(url); return null; };
            window.sendToSheet = (...args) => { sheetCalls.push(args); };
            window.AVAILO_SHEETS_URL = 'https://example.invalid/exec';
            if (opts.speechRecognition) window.SpeechRecognition = opts.speechRecognition;
            window.fetch = async (url, init) => {
                fetchCalls.push({ url, init });
                if (!fetchImpl) throw new Error('fetch not stubbed for this test');
                return fetchImpl(url, init);
            };
        },
    });
    dom.window.eval(script);
    return {
        window: dom.window, document: dom.window.document,
        spoken, audioPlayed, opened, sheetCalls, fetchCalls,
        setFetch(fn) { fetchImpl = fn; },
        setVoices(v) { voiceList = v; },
    };
}

const TE_MALE = [
    { name: 'Microsoft Ravi - Telugu (India)', lang: 'te-IN' },
    { name: 'English (India) Male', lang: 'en-IN' },
];

const tests = [];
function test(name, fn) { tests.push({ name, fn }); }

// --- (A1) Mic button exists and starts listening ---------------------------

test('panel has a mic button; tapping it starts recognition in te-IN', async () => {
    const SR = makeSpeechRecognition();
    const { window, document } = loadPage({ voices: TE_MALE, speechRecognition: SR });
    try {
        const btn = document.getElementById('mayuraMicBtn');
        assert.ok(btn, 'mic button #mayuraMicBtn must exist in the panel');
        assert.ok(btn.getAttribute('onclick') && btn.getAttribute('onclick').includes('mayuraStartListening'), 'mic button calls mayuraStartListening');
        window.mayuraStartListening();
        assert.equal(SR.instances.length, 1, 'recognition created');
        assert.equal(SR.instances[0].lang, 'te-IN', 'listens in Telugu');
        assert.equal(SR.instances[0].interimResults, false);
        assert.equal(SR.instances[0].continuous, false);
        assert.equal(btn.disabled, true, 'button disabled while listening');
        assert.ok(/వింటున్నాను/.test(btn.textContent), 'button shows listening state');
    } finally { window.close(); }
});

test('no SpeechRecognition in browser: mic tap shows the typed-fallback error, no throw', async () => {
    const { window, document } = loadPage({ voices: TE_MALE });
    try {
        assert.equal(typeof window.SpeechRecognition, 'undefined', 'harness has no SR');
        window.mayuraStartListening(); // must not throw
        const errEl = document.getElementById('mayuraErrorLine');
        assert.equal(errEl.style.display, 'block', 'error shows');
        assert.ok(/మైక్ వాయిస్ సపోర్ట్ లేదు/.test(errEl.textContent), 'error text: ' + errEl.textContent);
    } finally { window.close(); }
});

// --- (A2) Voice question → AI answer ----------------------------------------

test('voice question: AI answer is shown as text AND spoken in the deep male voice', async () => {
    const SR = makeSpeechRecognition();
    const page = loadPage({
        voices: TE_MALE,
        speechRecognition: SR,
        fetchImpl: async () => ({ json: async () => ({ ok: true, answer: 'గేట్ పాస్ కోసం QR స్కాన్ చేయండి.', source: 'ai' }) }),
    });
    const { window, document, spoken, fetchCalls } = page;
    try {
        window.mayuraStartListening();
        const rec = SR.instances[0];
        rec.onresult({ results: [[{ transcript: 'గేట్ పాస్ ఎలా తీసుకోవాలి?' }]] });
        await sleep(900);
        assert.equal(fetchCalls.length, 1, 'one proxy call');
        assert.equal(fetchCalls[0].url, 'https://example.invalid/exec', 'posts to the Apps Script /exec URL');
        const body = JSON.parse(fetchCalls[0].init.body);
        assert.equal(body.form, 'Mayura');
        assert.equal(body.question, 'గేట్ పాస్ ఎలా తీసుకోవాలి?');
        assert.equal(body.lang, 'te');
        assert.equal(document.getElementById('mayuraPanelText').textContent, 'గేట్ పాస్ కోసం QR స్కాన్ చేయండి.', 'answer shown as text in the panel');
        assert.equal(spoken.length, 1, 'answer spoken once');
        assert.equal(spoken[0].text, 'గేట్ పాస్ కోసం QR స్కాన్ చేయండి.');
        assert.equal(spoken[0].pitch, 0.76, 'deep, serious voice: pitch 0.76');
        assert.equal(spoken[0].rate, 0.95, 'rate 0.95');
        assert.equal(spoken[0].voice.name, 'Microsoft Ravi - Telugu (India)', 'same male voice as the greeting');
        assert.equal(spoken[0].lang, 'te-IN');
    } finally { window.close(); }
});

// --- (A3) AI unreachable / no key → canned fallback -------------------------

test('AI unreachable: canned gate-pass answer is shown and spoken', async () => {
    const SR = makeSpeechRecognition();
    const page = loadPage({
        voices: TE_MALE,
        speechRecognition: SR,
        fetchImpl: async () => { throw new Error('offline'); },
    });
    const { window, document, spoken } = page;
    try {
        window.mayuraStartListening();
        SR.instances[0].onresult({ results: [[{ transcript: 'గేట్ పాస్ ఎలా తీసుకోవాలి?' }]] });
        await sleep(900);
        const text = document.getElementById('mayuraPanelText').textContent;
        assert.ok(/గేట్ పాస్/.test(text) && /QR/.test(text), 'canned gate-pass answer: ' + text);
        assert.equal(spoken.length, 1);
        assert.equal(spoken[0].text, text, 'canned answer is spoken too');
        assert.equal(spoken[0].pitch, 0.76);
    } finally { window.close(); }
});

// --- (A3b) Proxy timeout is 5 s, not 20 s (25 Nov 2026 lag fix) ---------
// Gemini is overloaded and the proxy can be slow to answer
// ai_unavailable, so every question used to show "ఆలోచిస్తున్నాను…"
// for up to 20 s before the canned answer appeared. The proxy fetch
// in mayuraAsk must abort after 5000 ms.

test('mayuraAsk proxy timeout is 5000 ms in source', async () => {
    const { script } = inlineScript();
    const start = script.indexOf('async function mayuraAsk(question)');
    assert.ok(start >= 0, 'mayuraAsk found in index.html');
    const end = script.indexOf('// Mic input (24 Nov 2026', start);
    assert.ok(end > start, 'mayuraAsk block ends at the mic-input comment');
    const block = script.slice(start, end);
    assert.ok(/setTimeout\(\(\) => ctrl\.abort\(\), 5000\)/.test(block), 'proxy abort timeout is 5000 ms in mayuraAsk');
    assert.ok(!/20000/.test(block), 'no 20 s timeout remains in mayuraAsk');
});

test('hung proxy: canned answer appears after ~5 s, not ~20 s', async () => {
    const page = loadPage({
        voices: TE_MALE,
        // Never resolves on its own; rejects only when the abort signal fires.
        fetchImpl: (url, init) => new Promise((resolve, reject) => {
            const sig = init && init.signal;
            if (sig) sig.addEventListener('abort', () => reject(new Error('The user aborted a request.')));
        }),
    });
    const { window, document, spoken } = page;
    try {
        const t0 = Date.now();
        await window.mayuraAsk('గేట్ పాస్ ఎలా తీసుకోవాలి?');
        const took = Date.now() - t0;
        assert.ok(took >= 4500, 'proxy was given its 5 s before falling back; took ' + took + ' ms');
        assert.ok(took < 10000, 'canned fallback must arrive well before the old 20 s wait; took ' + took + ' ms');
        const text = document.getElementById('mayuraPanelText').textContent;
        assert.ok(/గేట్ పాస్/.test(text) && /QR/.test(text), 'canned gate-pass answer after timeout: ' + text);
        // speakMayuraText speaks inside a 150 ms setTimeout, so wait
        // briefly after mayuraAsk returns before counting utterances.
        await sleep(400);
        assert.equal(spoken.length, 1, 'canned answer is spoken once');
        assert.equal(spoken[0].text, text);
    } finally { window.close(); }
});

test('AI returns no_key: canned dine answer for a menu question', async () => {
    const { window, document, spoken } = loadPage({
        voices: TE_MALE,
        fetchImpl: async () => ({ json: async () => ({ ok: false, error: 'no_key' }) }),
    });
    try {
        await window.mayuraAsk('మెనూలో ఏమేమి ఉన్నాయి?');
        await sleep(900);
        const text = document.getElementById('mayuraPanelText').textContent;
        assert.ok(/Dine/.test(text) && /QR/.test(text), 'canned dine answer: ' + text);
        assert.equal(spoken.length, 1);
        assert.equal(spoken[0].text, text);
    } finally { window.close(); }
});

// --- (A4) Off-topic while offline → honest live-unavailable, nothing opens --
// (2 Dec 2026: Mayura now answers ANY question via live AI, like ChatGPT —
// the canned fallback can only say the live answer is not coming right now.)

test('off-topic question while offline: live answer unavailable, no WhatsApp opened', async () => {
    const { window, document, opened, spoken } = loadPage({
        voices: TE_MALE,
        fetchImpl: async () => { throw new Error('offline'); },
    });
    try {
        await window.mayuraAsk('క్రికెట్ స్కోర్ ఎంత?');
        await sleep(900);
        const text = document.getElementById('mayuraPanelText').textContent;
        assert.ok(/లైవ్ సమాధానం ఇప్పుడు రావడం లేదు/.test(text), 'offline text: ' + text);
        assert.ok(/9966157369/.test(text), 'decline offers WhatsApp');
        assert.equal(opened.length, 0, 'decline must not open WhatsApp by itself');
        assert.equal(spoken.length, 1);
    } finally { window.close(); }
});

// --- (A5) Canned answers never invent prices -------------------------------

test('canned answers never invent prices and never say flash', async () => {
    const { window } = loadPage({ voices: TE_MALE });
    try {
        const questions = [
            'రేట్లు ఎంత?', 'మెనూలో ఏముంది?', 'గేట్ పాస్ ఎలా?',
            'టేబుల్ బుకింగ్ కావాలి', 'సెలూన్ టోకెన్ ఎలా?',
            'ప్లంబర్ కావాలి', 'మీ ఫోన్ నంబర్ ఏంటి?',
            'AVAILO అంటే ఏంటి?', 'క్రికెట్ స్కోర్ ఎంత?',
        ];
        for (const q of questions) {
            const a = window.mayuraCannedAnswer(q, 'te');
            assert.ok(a && a.length > 10, 'answer for: ' + q);
            assert.ok(!/₹/.test(a), 'no rupee sign in canned answer for: ' + q + ' — ' + a);
            assert.ok(!/flash/i.test(a), 'never say flash: ' + a);
            assert.ok(!/\b\d{2,3}\s*(రూ|rs|inr)\b/i.test(a), 'no invented price: ' + a);
        }
        const rates = window.mayuraCannedAnswer('బిర్యానీ ధర ఎంత?', 'te');
        assert.ok(/ఖరారు కాలేదు/.test(rates), 'rates answer says not fixed: ' + rates);
        const contact = window.mayuraCannedAnswer('ఫోన్ నంబర్ ఏంటి?', 'te');
        assert.ok(/9966157369/.test(contact), 'contact answer has the real number');
        // English + Hindi variants exist for the same topics.
        assert.ok(/Dine/.test(window.mayuraCannedAnswer('menu please', 'en')));
        assert.ok(/Dine/.test(window.mayuraCannedAnswer('मेनू क्या है?', 'hi')));
    } finally { window.close(); }
});

// --- (A6) Empty question + functions present -------------------------------

test('empty question shows the ask-first error', async () => {
    const { window, document } = loadPage({ voices: TE_MALE });
    try {
        await window.mayuraAsk('   ');
        const errEl = document.getElementById('mayuraErrorLine');
        assert.equal(errEl.style.display, 'block');
        assert.equal(errEl.textContent, 'ముందుగా ఏదైనా అడగండి.');
    } finally { window.close(); }
});

test('conversational functions are present; dead mayuraListen stays absent (M-V1)', async () => {
    const { window } = loadPage({ voices: TE_MALE });
    try {
        assert.equal(typeof window.mayuraStartListening, 'function');
        assert.equal(typeof window.mayuraAsk, 'function');
        assert.equal(typeof window.mayuraCannedAnswer, 'function');
        assert.equal(typeof window.speakMayuraText, 'function');
        assert.equal(typeof window.mayuraPickVoice, 'function');
        assert.equal(typeof window.mayuraListen, 'undefined', 'dead mic code deleted (M-V1) — new mic is mayuraStartListening');
        assert.equal(typeof window.speakMayuraGreeting, 'function', 'greeting still present');
    } finally { window.close(); }
});

test('typed Send: AI answer appears in the panel as a Mayura message, question as user message, no WhatsApp', async () => {
    const page = loadPage({
        voices: TE_MALE,
        fetchImpl: async () => ({ json: async () => ({ ok: true, answer: 'గేట్ పాస్ కోసం QR స్కాన్ చేయండి.', source: 'ai' }) }),
    });
    const { window, document, spoken, opened, fetchCalls } = page;
    try {
        const input = document.getElementById('mayuraTextInput');
        input.value = 'గేట్ పాస్ ఎలా తీసుకోవాలి?';
        window.mayuraSendText();
        await sleep(900);
        assert.equal(opened.length, 0, 'typed Send must never open WhatsApp');
        assert.equal(fetchCalls.length, 1, 'one proxy call for the typed question');
        assert.equal(JSON.parse(fetchCalls[0].init.body).question, 'గేట్ పాస్ ఎలా తీసుకోవాలి?');
        const log = document.getElementById('mayuraChatLog');
        assert.equal(log.style.display, 'block', 'chat log shows once a question is asked');
        assert.equal(log.children.length, 2, 'user message + Mayura message');
        assert.ok(log.children[0].textContent.includes('గేట్ పాస్ ఎలా తీసుకోవాలి?'), 'user message shows the typed question: ' + log.children[0].textContent);
        assert.ok(log.children[1].textContent.includes('గేట్ పాస్ కోసం QR స్కాన్ చేయండి.'), 'Mayura message shows the AI answer: ' + log.children[1].textContent);
        assert.equal(document.getElementById('mayuraPanelText').textContent, 'గేట్ పాస్ కోసం QR స్కాన్ చేయండి.', 'answer also shown in the panel text box');
        assert.equal(spoken.length, 1, 'answer spoken once');
        assert.equal(spoken[0].text, 'గేట్ పాస్ కోసం QR స్కాన్ చేయండి.');
        assert.equal(spoken[0].pitch, 0.76);
        assert.equal(input.value, '', 'input cleared after send');
    } finally { window.close(); }
});

test('typed Send with AI down: canned answer in the panel, spoken, no WhatsApp', async () => {
    const page = loadPage({
        voices: TE_MALE,
        fetchImpl: async () => { throw new Error('offline'); },
    });
    const { window, document, spoken, opened } = page;
    try {
        const input = document.getElementById('mayuraTextInput');
        input.value = 'మెనూలో ఏమేమి ఉన్నాయి?';
        window.mayuraSendText();
        await sleep(900);
        assert.equal(opened.length, 0, 'typed Send must never open WhatsApp');
        const log = document.getElementById('mayuraChatLog');
        assert.equal(log.children.length, 2, 'user message + Mayura message');
        assert.ok(log.children[0].textContent.includes('మెనూలో ఏమేమి ఉన్నాయి?'), 'user message: ' + log.children[0].textContent);
        const text = document.getElementById('mayuraPanelText').textContent;
        assert.ok(/Dine/.test(text) && /QR/.test(text), 'canned dine answer: ' + text);
        assert.ok(log.children[1].textContent.includes(text), 'Mayura message carries the canned answer');
        assert.equal(spoken.length, 1);
        assert.equal(spoken[0].text, text, 'canned answer is spoken too');
        assert.equal(spoken[0].pitch, 0.76);
    } finally { window.close(); }
});

test('typed Send never shows the WhatsApp-sent confirmation anywhere in the panel', async () => {
    const page = loadPage({
        voices: TE_MALE,
        fetchImpl: async () => { throw new Error('offline'); },
    });
    const { window, document, opened } = page;
    try {
        document.getElementById('mayuraTextInput').value = 'మెనూలో ఏమేమి ఉన్నాయి?';
        window.mayuraSendText();
        await sleep(900);
        assert.equal(opened.length, 0, 'no WhatsApp tab');
        const listenEl = document.getElementById('mayuraListenLine');
        assert.equal(listenEl.style.display, 'none', 'listen line stays hidden after a typed question');
        const panelText = document.getElementById('mayuraPanel').textContent;
        assert.ok(!/పంపబడింది/.test(panelText), 'no WhatsApp-sent text in the panel');
        assert.ok(!/Sent on WhatsApp/.test(panelText), 'no WhatsApp-sent text in the panel');
    } finally { window.close(); }
});

test('mic question also appears as a user message in the chat log', async () => {
    const SR = makeSpeechRecognition();
    const page = loadPage({
        voices: TE_MALE,
        speechRecognition: SR,
        fetchImpl: async () => ({ json: async () => ({ ok: true, answer: 'గేట్ పాస్ కోసం QR స్కాన్ చేయండి.', source: 'ai' }) }),
    });
    const { window, document } = page;
    try {
        window.mayuraStartListening();
        SR.instances[0].onresult({ results: [[{ transcript: 'గేట్ పాస్ ఎలా తీసుకోవాలి?' }]] });
        await sleep(900);
        const log = document.getElementById('mayuraChatLog');
        assert.equal(log.children.length, 2, 'user message + Mayura message');
        assert.ok(log.children[0].textContent.includes('గేట్ పాస్ ఎలా తీసుకోవాలి?'), 'heard question shown as user message: ' + log.children[0].textContent);
        assert.ok(log.children[1].textContent.includes('గేట్ పాస్ కోసం QR స్కాన్ చేయండి.'), 'Mayura message shows the answer');
    } finally { window.close(); }
});

test('panel has a small WhatsApp link; Send never opens it, the link does', async () => {
    const { window, document, opened, sheetCalls } = loadPage({ voices: TE_MALE });
    try {
        const link = document.getElementById('mayuraWhatsAppLink');
        assert.ok(link, 'secondary WhatsApp link #mayuraWhatsAppLink must exist in the panel');
        assert.ok(/WhatsApp లో అడగండి/.test(link.textContent), 'link text: ' + link.textContent);
        const onclick = link.getAttribute('onclick') || '';
        assert.ok(onclick.includes('waLink'), 'link routes through waLink');
        assert.ok(onclick.includes('నమస్తే AVAILO, నాకు సహాయం కావాలి'), 'link message: ' + onclick);
        document.getElementById('mayuraTextInput').value = 'మెనూలో ఏమేమి ఉన్నాయి?';
        window.mayuraSendText();
        await sleep(900);
        assert.equal(opened.length, 0, 'Send itself opens nothing');
        // jsdom does not fire inline onclick handlers on click(), so invoke
        // exactly what the link calls and assert the WhatsApp tab opens.
        window.waLink('నమస్తే AVAILO, నాకు సహాయం కావాలి', 'Hello AVAILO, I need help', 'नमस्ते AVAILO, मुझे मदद चाहिए');
        assert.equal(opened.length, 1, 'the WhatsApp link opens WhatsApp when the customer taps it');
        assert.ok(opened[0].startsWith('https://wa.me/919966157369?text='), 'wa.me link: ' + opened[0]);
        assert.ok(opened[0].includes(encodeURIComponent('నమస్తే AVAILO, నాకు సహాయం కావాలి')), 'link message in the wa.me URL');
        assert.equal(sheetCalls.length, 1, 'link tap logged to Sheets');
    } finally { window.close(); }
});

test('typed Send with empty input shows the type-first error and opens nothing', async () => {
    const { window, document, opened } = loadPage({ voices: TE_MALE });
    try {
        document.getElementById('mayuraTextInput').value = '   ';
        window.mayuraSendText();
        assert.equal(opened.length, 0, 'nothing should open');
        const errEl = document.getElementById('mayuraErrorLine');
        assert.equal(errEl.style.display, 'block', 'error shows');
        assert.equal(errEl.textContent, 'ముందుగా ఏదైనా టైప్ చేయండి.');
        assert.equal(document.getElementById('mayuraChatLog').children.length, 0, 'no chat message for an empty question');
    } finally { window.close(); }
});

// ---------------------------------------------------------------------------
// Part B — server (Code.gs Mayura branch, mocked Apps Script globals)
// ---------------------------------------------------------------------------

const CODE_GS_SOURCE = fs.readFileSync(CODE_GS, 'utf8');

// Build a vm sandbox with mocked Apps Script services. opts:
// { key: string|null, gemini: object|undefined, fetchThrows: bool, httpCode: number|undefined }
function loadCodeGs(opts) {
    opts = opts || {};
    const fetchCalls = [];
    const appendRowCalls = [];
    const sandbox = {
        console,
        JSON,
        PropertiesService: {
            getScriptProperties: () => ({
                getProperty: (k) => (k === 'GEMINI_API_KEY' ? (opts.key || null) : null),
            }),
        },
        UrlFetchApp: {
            fetch: (url, req) => {
                fetchCalls.push({ url, req });
                if (opts.fetchThrows) throw new Error('network down');
                // V14 (2 Dec 2026): the Google News RSS fetch gets its
                // own stubbed response (newsXml / newsHttpCode /
                // newsFails); the Gemini mock below answers only the
                // Gemini URL.
                if (url.indexOf('news.google.com') !== -1) {
                    if (opts.newsFails) throw new Error('news fetch failed');
                    return {
                        getContentText: () => (opts.newsXml || ''),
                        getResponseCode: () => (typeof opts.newsHttpCode === 'number' ? opts.newsHttpCode : 200),
                    };
                }
                return {
                    getContentText: () => JSON.stringify(opts.gemini || {}),
                    getResponseCode: () => (opts.httpCode || 200),
                };
            },
        },
        ContentService: {
            MimeType: { JSON: 'application/json' },
            createTextOutput: (s) => {
                const out = { __json: s, setMimeType: () => out };
                return out;
            },
        },
        SpreadsheetApp: {
            getActiveSpreadsheet: () => ({
                getSheetByName: () => ({
                    getDataRange: () => ({ getDisplayValues: () => [] }),
                    appendRow: (row) => { appendRowCalls.push(row); },
                }),
                insertSheet: () => ({ appendRow: (row) => { appendRowCalls.push(row); } }),
            }),
        },
        LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
        DriveApp: {},
        Utilities: {},
    };
    vm.createContext(sandbox);
    vm.runInContext(CODE_GS_SOURCE, sandbox);
    return { sandbox, fetchCalls, appendRowCalls };
}

function doPostJson(sandbox, payload) {
    const out = sandbox.doPost({ postData: { contents: JSON.stringify(payload) } });
    return JSON.parse(out.__json);
}

test('server: Mayura with key + Gemini reply returns the AI answer', async () => {
    const { sandbox, fetchCalls, appendRowCalls } = loadCodeGs({
        key: 'TEST_KEY_123',
        gemini: { candidates: [{ content: { parts: [{ text: 'గేట్ పాస్ కోసం QR స్కాన్ చేయండి.' }] } }] },
    });
    const r = doPostJson(sandbox, { form: 'Mayura', question: 'గేట్ పాస్ ఎలా తీసుకోవాలి?', lang: 'te' });
    assert.equal(r.ok, true);
    assert.equal(r.answer, 'గేట్ పాస్ కోసం QR స్కాన్ చేయండి.');
    assert.equal(r.source, 'ai');
    assert.equal(fetchCalls.length, 1, 'one Gemini call');
    assert.equal(fetchCalls[0].url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');
    assert.equal(fetchCalls[0].req.method, 'post');
    assert.equal(fetchCalls[0].req.headers['x-goog-api-key'], 'TEST_KEY_123', 'key travels in the header');
    assert.ok(!fetchCalls[0].url.includes('TEST_KEY_123'), 'key must never be in the URL');
    const payload = JSON.parse(fetchCalls[0].req.payload);
    assert.ok(payload.contents[0].parts[0].text.includes('గేట్ పాస్ ఎలా తీసుకోవాలి?'), 'question sent to Gemini');
    assert.ok(/Mayura/.test(payload.contents[0].parts[0].text), 'system prompt names Mayura');
    assert.ok(/9966157369/.test(payload.contents[0].parts[0].text), 'system prompt has the WhatsApp number');
    assert.equal(payload.generationConfig.maxOutputTokens, 300);
    assert.equal(appendRowCalls.length, 0, 'a Mayura question is never written to a Sheet');
});

test('server: Mayura without a key returns no_key and never calls Gemini', async () => {
    const { sandbox, fetchCalls } = loadCodeGs({ key: null, gemini: {} });
    const r = doPostJson(sandbox, { form: 'Mayura', question: 'మెనూ ఏంటి?', lang: 'te' });
    assert.equal(r.ok, false);
    assert.equal(r.error, 'no_key');
    assert.equal(fetchCalls.length, 0, 'no Gemini call without a key');
});

test('server: Mayura empty question returns an error without calling Gemini', async () => {
    const { sandbox, fetchCalls } = loadCodeGs({ key: 'TEST_KEY_123', gemini: {} });
    const r = doPostJson(sandbox, { form: 'Mayura', question: '   ', lang: 'te' });
    assert.equal(r.ok, false);
    assert.equal(r.error, 'empty question');
    assert.equal(fetchCalls.length, 0);
});

test('server: Gemini with no candidates returns no_answer', async () => {
    const { sandbox } = loadCodeGs({ key: 'TEST_KEY_123', gemini: { candidates: [] } });
    const r = doPostJson(sandbox, { form: 'Mayura', question: 'మెనూ ఏంటి?', lang: 'te' });
    assert.equal(r.ok, false);
    assert.equal(r.error, 'no_answer');
});

test('server: Gemini HTTP 503 returns gemini_http_503', async () => {
    const { sandbox } = loadCodeGs({ key: 'TEST_KEY_123', gemini: {}, httpCode: 503 });
    const r = doPostJson(sandbox, { form: 'Mayura', question: 'మెనూ ఏంటి?', lang: 'te' });
    assert.equal(r.ok, false);
    assert.equal(r.error, 'gemini_http_503');
});

test('server: UrlFetchApp failure reports the transport error', async () => {
    const { sandbox } = loadCodeGs({ key: 'TEST_KEY_123', gemini: {}, fetchThrows: true });
    const r = doPostJson(sandbox, { form: 'Mayura', question: 'మెనూ ఏంటి?', lang: 'te' });
    assert.equal(r.ok, false);
    assert.ok(r.error.indexOf('fetch_throw:') === 0, 'error names the transport failure, got: ' + r.error);
    assert.ok(r.error.indexOf('network down') !== -1, 'error carries the transport message, got: ' + r.error);
    assert.ok(r.error.indexOf('TEST_KEY_123') === -1, 'error never carries the key');
});

// --- V14 (2 Dec 2026): optional FREE live news via Google News RSS ---
// The search runs only for news questions, any failure returns [] and
// the answer proceeds exactly as V13 did — a failed search must NEVER
// block the answer (V12's mistake). Headlines are English (the Telugu
// feed is empty); Gemini answers about them in the visitor's language.

const NEWS_XML = '<?xml version="1.0" encoding="UTF-8"?>' +
    '<rss version="2.0"><channel>' +
    '<item><title>Google to set up AI hub in Andhra Pradesh, invest $15 billion</title><pubDate>Wed, 02 Dec 2026 08:00:00 GMT</pubDate></item>' +
    '<item><title>Andhra Pradesh cabinet approves new industrial policy</title><pubDate>Tue, 01 Dec 2026 18:30:00 GMT</pubDate></item>' +
    '</channel></rss>';

test('server V14: news question fetches Google News RSS first, then Gemini with the headlines in the prompt', async () => {
    const { sandbox, fetchCalls } = loadCodeGs({
        key: 'TEST_KEY_123',
        gemini: { candidates: [{ content: { parts: [{ text: 'ఈరోజు గూగుల్ ఆంధ్రప్రదేశ్‌లో AI హబ్ ప్రకటించింది.' }] } }] },
        newsXml: NEWS_XML,
    });
    const r = doPostJson(sandbox, { form: 'Mayura', question: 'ఈరోజు ఆంధ్రప్రదేశ్‌లో ఏం జరిగింది?', lang: 'te' });
    assert.equal(r.ok, true, 'answer still comes through: ' + JSON.stringify(r));
    assert.equal(r.answer, 'ఈరోజు గూగుల్ ఆంధ్రప్రదేశ్‌లో AI హబ్ ప్రకటించింది.');
    assert.equal(fetchCalls.length, 2, 'news fetch + Gemini call, got: ' + fetchCalls.map(c => c.url).join(' | '));
    assert.ok(fetchCalls[0].url.indexOf('news.google.com/rss/search?q=Andhra%20Pradesh') !== -1, 'news query is the mapped English topic: ' + fetchCalls[0].url);
    assert.ok(fetchCalls[0].url.indexOf('hl=en-IN') !== -1, 'English feed (Telugu feed is empty): ' + fetchCalls[0].url);
    assert.ok(fetchCalls[0].req.headers['User-Agent'] && /Mozilla\/5\.0/.test(fetchCalls[0].req.headers['User-Agent']), 'browser User-Agent required, else Google blocks automated queries');
    assert.equal(fetchCalls[1].url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');
    const payload = JSON.parse(fetchCalls[1].req.payload);
    const prompt = payload.contents[0].parts[0].text;
    assert.ok(/LIVE NEWS headlines from Google News today/.test(prompt), 'prompt carries the LIVE NEWS block');
    assert.ok(/Google to set up AI hub in Andhra Pradesh/.test(prompt), 'headline reaches Gemini: ' + prompt.slice(0, 400));
    assert.ok(/Andhra Pradesh cabinet approves/.test(prompt), 'second headline too');
    assert.ok(!/TEST_KEY_123/.test(fetchCalls[0].url), 'key never in the news URL');
});

test('server V14: a general question never touches Google News', async () => {
    const { sandbox, fetchCalls } = loadCodeGs({
        key: 'TEST_KEY_123',
        gemini: { candidates: [{ content: { parts: [{ text: 'భారతదేశ రాజధాని న్యూఢిల్లీ.' }] } }] },
        newsXml: NEWS_XML,
    });
    const r = doPostJson(sandbox, { form: 'Mayura', question: 'భారతదేశ రాజధాని ఏది?', lang: 'te' });
    assert.equal(r.ok, true);
    assert.equal(fetchCalls.length, 1, 'only the Gemini call, got: ' + fetchCalls.map(c => c.url).join(' | '));
    assert.ok(fetchCalls[0].url.indexOf('generativelanguage.googleapis.com') !== -1, 'Gemini only');
    const prompt = JSON.parse(fetchCalls[0].req.payload).contents[0].parts[0].text;
    assert.ok(!/LIVE NEWS/.test(prompt), 'no news block for a general question');
});

test('server V14: a hotel question with ఈరోజు is NOT a news question (no wasted RSS fetch)', async () => {
    const { sandbox, fetchCalls } = loadCodeGs({
        key: 'TEST_KEY_123',
        gemini: { candidates: [{ content: { parts: [{ text: 'స్పెషల్ బిర్యానీ.' }] } }] },
        newsXml: NEWS_XML,
    });
    // 'ఈరోజు స్పెషల్ ఏంటి?' carries a bare time word but no news
    // word — it is answered from the live hotel data, never from news.
    const r = doPostJson(sandbox, {
        form: 'Mayura', question: 'ఈరోజు స్పెషల్ ఏంటి?', lang: 'te',
        live: { fetched: true, special: { dish: 'చికెన్ దమ్ బిర్యానీ', note: '' }, popular: [] },
    });
    assert.equal(r.ok, true);
    assert.equal(fetchCalls.length, 1, 'only the Gemini call — no news fetch for a hotel question, got: ' + fetchCalls.map(c => c.url).join(' | '));
    const prompt = JSON.parse(fetchCalls[0].req.payload).contents[0].parts[0].text;
    assert.ok(prompt.includes("Today's special: చికెన్ దమ్ బిర్యానీ"), 'special still in prompt');
    assert.ok(!/LIVE NEWS/.test(prompt), 'no news block for a hotel question');
});

test('server V14: news fetch failure never blocks the answer (V12 must not recur)', async () => {
    const { sandbox, fetchCalls } = loadCodeGs({
        key: 'TEST_KEY_123',
        gemini: { candidates: [{ content: { parts: [{ text: 'తాజా సమాచారం ఇప్పుడు తెలియదు.' }] } }] },
        newsFails: true,
    });
    const r = doPostJson(sandbox, { form: 'Mayura', question: 'ఈరోజు ఆంధ్రప్రదేశ్‌లో ఏం జరిగింది?', lang: 'te' });
    assert.equal(r.ok, true, 'answer comes through despite the failed news fetch: ' + JSON.stringify(r));
    assert.equal(r.answer, 'తాజా సమాచారం ఇప్పుడు తెలియదు.');
    assert.equal(fetchCalls.length, 2, 'news attempt + Gemini call');
    const prompt = JSON.parse(fetchCalls[1].req.payload).contents[0].parts[0].text;
    assert.ok(!/LIVE NEWS/.test(prompt), 'no news block when the fetch failed');
});

test('server V14: news fetch non-200 is treated as no news, answer still comes', async () => {
    const { sandbox, fetchCalls } = loadCodeGs({
        key: 'TEST_KEY_123',
        gemini: { candidates: [{ content: { parts: [{ text: 'తాజా సమాచారం ఇప్పుడు తెలియదు.' }] } }] },
        newsXml: NEWS_XML,
        newsHttpCode: 403,
    });
    const r = doPostJson(sandbox, { form: 'Mayura', question: 'ఈరోజు వార్తలు చెప్పు', lang: 'te' });
    assert.equal(r.ok, true);
    assert.equal(fetchCalls.length, 2, 'news attempt + Gemini call');
    const prompt = JSON.parse(fetchCalls[1].req.payload).contents[0].parts[0].text;
    assert.ok(!/LIVE NEWS/.test(prompt), 'no news block on a blocked feed');
});

test('server V14: isNewsQuestion_ and newsQueryFromQuestion_ mapping', async () => {
    const { sandbox } = loadCodeGs({ key: 'TEST_KEY_123', gemini: {} });
    assert.equal(sandbox.isNewsQuestion_('ఈరోజు ఆంధ్రప్రదేశ్‌లో ఏం జరిగింది?'), true);
    assert.equal(sandbox.isNewsQuestion_('ఇవాళ వార్తలు చెప్పు'), true);
    assert.equal(sandbox.isNewsQuestion_("What's the news today?"), true);
    assert.equal(sandbox.isNewsQuestion_('ఈరోజు తాజా వార్త ఏంటి?'), true);
    assert.equal(sandbox.isNewsQuestion_('భారతదేశ రాజధాని ఏది?'), false);
    assert.equal(sandbox.isNewsQuestion_('గేట్ పాస్ ఎలా తీసుకోవాలి?'), false);
    assert.equal(sandbox.isNewsQuestion_('మెనూలో ఏమేమి ఉన్నాయి?'), false);
    // Bare time words alone are NOT news: 'ఈరోజు స్పెషల్ ఏంటి?' is a
    // hotel question (regression: it broke dine-special-popular).
    assert.equal(sandbox.isNewsQuestion_('ఈరోజు స్పెషల్ ఏంటి?'), false);
    assert.equal(sandbox.isNewsQuestion_('ఇవాళ మెనూ ఏంటి?'), false);
    assert.equal(sandbox.newsQueryFromQuestion_('ఈరోజు ఆంధ్రప్రదేశ్‌లో ఏం జరిగింది?'), 'Andhra Pradesh');
    assert.equal(sandbox.newsQueryFromQuestion_('ఇవాళ తెలంగాణ వార్తలు'), 'Telangana');
    assert.equal(sandbox.newsQueryFromQuestion_('ఈరోజు విజయవాడలో ఏం జరిగింది?'), 'Vijayawada');
    assert.equal(sandbox.newsQueryFromQuestion_('ఈరోజు వార్తలు చెప్పు'), 'India');
    assert.equal(sandbox.newsQueryFromQuestion_(''), 'India');
});

test('server V14: fetchNewsHeadlines_ parses RSS items and returns [] on empty feed', async () => {
    const { sandbox } = loadCodeGs({ key: 'TEST_KEY_123', gemini: {}, newsXml: NEWS_XML });
    const items = sandbox.fetchNewsHeadlines_('Andhra Pradesh');
    assert.equal(items.length, 2, 'two items parsed');
    assert.equal(items[0].title, 'Google to set up AI hub in Andhra Pradesh, invest $15 billion');
    assert.equal(items[0].date, '02 Dec 2026 08:00:00 GMT', 'weekday stripped from pubDate: ' + items[0].date);
    assert.equal(items[1].title, 'Andhra Pradesh cabinet approves new industrial policy');
    const empty = loadCodeGs({ key: 'TEST_KEY_123', gemini: {}, newsXml: '' });
    // NOTE: no deepEqual — arrays built inside the vm realm have a
    // different prototype, so strict deep equality fails on them.
    assert.equal(empty.sandbox.fetchNewsHeadlines_('India').length, 0, 'empty feed returns []');
});

test('server: Code.gs holds no hardcoded API key anywhere', async () => {
    assert.ok(!/AIza[0-9A-Za-z_\-]{10,}/.test(CODE_GS_SOURCE), 'no Google API key string in Code.gs');
    assert.ok(!/\?key=/.test(CODE_GS_SOURCE), 'no ?key= in any URL in Code.gs');
    const keyUses = (CODE_GS_SOURCE.match(/GEMINI_API_KEY/g) || []).length;
    assert.ok(keyUses >= 1, 'GEMINI_API_KEY referenced');
    assert.ok(/getProperty\('GEMINI_API_KEY'\)/.test(CODE_GS_SOURCE), 'key read only from Script Properties');
    assert.ok(!/GEMINI_API_KEY\s*=/.test(CODE_GS_SOURCE), 'key never assigned a literal value');
});

test('server: unknown form still errors (existing doPost branch intact)', async () => {
    const { sandbox } = loadCodeGs({ key: null, gemini: {} });
    const r = doPostJson(sandbox, { form: 'Nope', ref: 'AV-1' });
    assert.equal(r.ok, false);
    assert.equal(r.error, 'unknown form: Nope');
});

// --- Runner -----------------------------------------------------------------

(async () => {
    let passed = 0;
    for (const { name, fn } of tests) {
        try {
            await fn();
            passed++;
            console.log('PASS  ' + name);
        } catch (e) {
            console.log('FAIL  ' + name);
            console.log('      ' + (e && e.message ? e.message.split('\n')[0] : e));
        }
    }
    console.log(`\n${passed}/${tests.length} tests passed`);
    process.exit(passed === tests.length ? 0 : 1);
})();
