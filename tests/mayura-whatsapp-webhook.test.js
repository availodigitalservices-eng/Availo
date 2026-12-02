// Mayura on WhatsApp tests (26 Nov 2026, owner order — Mayura also
// answers customers on WhatsApp, not just on the site).
//
// Same Apps Script web app, same /exec URL. Meta verifies the webhook
// with a GET (?hub.mode=subscribe&hub.verify_token=...&hub.challenge=...)
// and delivers customer messages as POST JSON with `entry`. A text
// message is answered by the same mayuraAnswer_() used on the site
// (Telugu unless the text is clearly English) and the reply is sent
// back through the WhatsApp Cloud API (graph.facebook.com v21.0).
// The three WhatsApp values come ONLY from Script Properties
// (WHATSAPP_VERIFY_TOKEN, WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID) —
// never hardcoded. Statuses, reactions and media are ignored silently.
// Any failure still returns ok:true (Meta must never see a crash).
// Non-WhatsApp POSTs flow through the existing form-append path.
//
// Server-only tests (node vm): Code.gs run with mocked Apps Script
// globals — no real tokens, no network.
//
// Run:  node mayura-whatsapp-webhook.test.js   (from this directory)
//        npm test                              (runs all test files)

const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const vm = require('node:vm');

const CODE_GS = path.join(__dirname, '..', 'sheets-apps-script', 'Code.gs');
const CODE_GS_SOURCE = fs.readFileSync(CODE_GS, 'utf8');

// Build a vm sandbox with mocked Apps Script services. opts:
// { props: {KEY: value}, gemini: object|undefined, fetchThrows: bool,
//   logger: bool (default true — pass false to prove the webhook
//   survives with no Logger global at all) }
function loadCodeGs(opts) {
    opts = opts || {};
    const props = opts.props || {};
    const fetchCalls = [];
    const appendRowCalls = [];
    const logs = [];
    const sandbox = {
        console,
        JSON,
        PropertiesService: {
            getScriptProperties: () => ({
                getProperty: (k) => (k in props ? props[k] : null),
            }),
        },
        UrlFetchApp: {
            fetch: (url, req) => {
                fetchCalls.push({ url, req });
                if (opts.fetchThrows) throw new Error('network down');
                if (url.indexOf('generativelanguage.googleapis.com') >= 0) {
                    return { getContentText: () => JSON.stringify(opts.gemini || {}) };
                }
                // WhatsApp Cloud API send — Meta returns a message id.
                return { getContentText: () => JSON.stringify({ messages: [{ id: 'wamid.TEST' }] }) };
            },
        },
        ContentService: {
            MimeType: { JSON: 'application/json', TEXT: 'text/plain' },
            createTextOutput: (s) => {
                const out = { __text: s, __mime: null, setMimeType(m) { out.__mime = m; return out; } };
                return out;
            },
        },
        SpreadsheetApp: {
            getActiveSpreadsheet: () => ({
                getSheetByName: () => ({
                    getDataRange: () => ({ getDisplayValues: () => [] }),
                    getRange: () => ({ getValues: () => [[]], setValues: () => {}, setFontWeight: () => {} }),
                    appendRow: (row) => { appendRowCalls.push(row); },
                }),
                insertSheet: () => ({ appendRow: (row) => { appendRowCalls.push(row); } }),
            }),
        },
        LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
        DriveApp: {},
        Utilities: {},
    };
    if (opts.logger !== false) {
        sandbox.Logger = { log: (m) => { logs.push(m); } };
    }
    vm.createContext(sandbox);
    vm.runInContext(CODE_GS_SOURCE, sandbox);
    return { sandbox, fetchCalls, appendRowCalls, logs };
}

function doPostJson(sandbox, payload) {
    const out = sandbox.doPost({ postData: { contents: JSON.stringify(payload) } });
    return JSON.parse(out.__text);
}

function doGetParams(sandbox, params) {
    return sandbox.doGet({ parameter: params });
}

// A Meta WhatsApp webhook delivery for one incoming message.
function waPayload(msg) {
    return {
        object: 'whatsapp_business_account',
        entry: [{
            id: 'WHATSAPP_BUSINESS_ACCOUNT_ID',
            changes: [{
                value: {
                    messaging_product: 'whatsapp',
                    metadata: { display_phone_number: '919966157369', phone_number_id: '123456789012345' },
                    contacts: [{ profile: { name: 'Test Customer' }, wa_id: '919966157369' }],
                    messages: [msg],
                },
                field: 'messages',
            }],
        }],
    };
}

const TEXT_MSG = {
    from: '919966157369', id: 'wamid.INCOMING', timestamp: '1795660000',
    type: 'text', text: { body: 'గేట్ పాస్ ఎలా తీసుకోవాలి?' },
};

const WA_PROPS = {
    WHATSAPP_VERIFY_TOKEN: 'VERIFY123',
    WHATSAPP_TOKEN: 'WA_TOKEN_TEST',
    WHATSAPP_PHONE_NUMBER_ID: '123456789012345',
    GEMINI_API_KEY: 'TEST_KEY_123',
};

const GEMINI_REPLY = {
    candidates: [{ content: { parts: [{ text: 'గేట్ పాస్ కోసం QR స్కాన్ చేయండి.' }] } }],
};

const tests = [];
function test(name, fn) { tests.push({ name, fn }); }

// --- Verification (doGet) ---------------------------------------------------

test('doGet verification: matching token returns the challenge as plain text', async () => {
    const { sandbox } = loadCodeGs({ props: WA_PROPS });
    const out = doGetParams(sandbox, {
        'hub.mode': 'subscribe',
        'hub.verify_token': 'VERIFY123',
        'hub.challenge': 'CHALLENGE_ABC',
    });
    assert.equal(out.__text, 'CHALLENGE_ABC', 'challenge returned verbatim');
    assert.equal(out.__mime, 'text/plain', 'plain text, not JSON');
});

test('doGet verification: wrong verify token falls through to unauthorized (no challenge)', async () => {
    const { sandbox } = loadCodeGs({ props: WA_PROPS });
    const out = doGetParams(sandbox, {
        'hub.mode': 'subscribe',
        'hub.verify_token': 'WRONG',
        'hub.challenge': 'CHALLENGE_ABC',
    });
    const r = JSON.parse(out.__text);
    assert.equal(r.ok, false);
    assert.equal(r.error, 'unauthorized');
    assert.equal(out.__mime, 'application/json');
});

test('doGet verification: verify token not configured → unauthorized, never the challenge', async () => {
    const { sandbox } = loadCodeGs({ props: { GEMINI_API_KEY: 'TEST_KEY_123' } });
    const out = doGetParams(sandbox, {
        'hub.mode': 'subscribe',
        'hub.verify_token': 'VERIFY123',
        'hub.challenge': 'CHALLENGE_ABC',
    });
    const r = JSON.parse(out.__text);
    assert.equal(r.ok, false);
    assert.equal(r.error, 'unauthorized');
});

test('doGet: existing token-gated read still works (verification did not break it)', async () => {
    const { sandbox } = loadCodeGs({ props: WA_PROPS });
    const m = CODE_GS_SOURCE.match(/var READ_TOKEN = '([^']+)'/);
    assert.ok(m, 'READ_TOKEN found in Code.gs');
    const out = doGetParams(sandbox, { token: m[1], form: 'Contact' });
    const r = JSON.parse(out.__text);
    assert.equal(r.ok, true);
    assert.equal(r.form, 'Contact');
    assert.deepEqual(r.rows, []);
    const noToken = doGetParams(sandbox, { form: 'Contact' });
    assert.equal(JSON.parse(noToken.__text).error, 'unauthorized', 'read without token still rejected');
});

// --- Routing (doPost) -------------------------------------------------------

test('doPost WhatsApp text: routed to the handler — Gemini asked, exact send payload, no Sheet write', async () => {
    const { sandbox, fetchCalls, appendRowCalls } = loadCodeGs({ props: WA_PROPS, gemini: GEMINI_REPLY });
    const r = doPostJson(sandbox, waPayload(TEXT_MSG));
    assert.equal(r.ok, true, 'webhook returns ok:true');
    assert.equal(fetchCalls.length, 2, 'exactly two outbound calls: Gemini + WhatsApp send, got ' + fetchCalls.length);
    assert.equal(fetchCalls[0].url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent', 'first call is Gemini');
    const geminiBody = JSON.parse(fetchCalls[0].req.payload);
    assert.ok(geminiBody.contents[0].parts[0].text.includes('గేట్ పాస్ ఎలా తీసుకోవాలి?'), 'question sent to Gemini');
    assert.equal(fetchCalls[1].url, 'https://graph.facebook.com/v21.0/123456789012345/messages', 'send URL uses the phone-number ID from Script Properties');
    assert.equal(fetchCalls[1].req.method, 'post');
    assert.equal(fetchCalls[1].req.contentType, 'application/json');
    assert.equal(fetchCalls[1].req.headers.Authorization, 'Bearer WA_TOKEN_TEST', 'token travels as a Bearer header');
    assert.ok(!fetchCalls[1].url.includes('WA_TOKEN_TEST'), 'token must never be in the URL');
    const sent = JSON.parse(fetchCalls[1].req.payload);
    assert.deepEqual(sent, {
        messaging_product: 'whatsapp',
        to: '919966157369',
        type: 'text',
        text: { body: 'గేట్ పాస్ కోసం QR స్కాన్ చేయండి.', preview_url: false },
    });
    assert.equal(appendRowCalls.length, 0, 'a WhatsApp message is never written to a Sheet');
});

test('doPost WhatsApp text: ASCII-only text is asked in English', async () => {
    const { sandbox, fetchCalls } = loadCodeGs({ props: WA_PROPS, gemini: GEMINI_REPLY });
    const msg = Object.assign({}, TEXT_MSG, { text: { body: 'What is on the menu today?' } });
    const r = doPostJson(sandbox, waPayload(msg));
    assert.equal(r.ok, true);
    const geminiBody = JSON.parse(fetchCalls[0].req.payload);
    // V13 prompt wording is "answer ONLY in English" (was "answer in
    // English" before the general-assistant rewrite) — match that.
    assert.ok(/answer ONLY in English/.test(geminiBody.contents[0].parts[0].text), 'English prompt for ASCII text: ' + geminiBody.contents[0].parts[0].text.slice(0, 120));
});

test('doPost WhatsApp: non-text message (image) ignored silently — no send, no Sheet write', async () => {
    const { sandbox, fetchCalls, appendRowCalls } = loadCodeGs({ props: WA_PROPS, gemini: GEMINI_REPLY });
    const img = { from: '919966157369', id: 'wamid.IMG', timestamp: '1795660000', type: 'image', image: { mime_type: 'image/jpeg', id: '123' } };
    const r = doPostJson(sandbox, waPayload(img));
    assert.equal(r.ok, true, 'ignored, still ok:true');
    assert.equal(fetchCalls.length, 0, 'no Gemini call and no send for a non-text message');
    assert.equal(appendRowCalls.length, 0);
});

test('doPost WhatsApp: status payload (no messages) ignored silently', async () => {
    const { sandbox, fetchCalls, appendRowCalls } = loadCodeGs({ props: WA_PROPS, gemini: GEMINI_REPLY });
    const payload = {
        object: 'whatsapp_business_account',
        entry: [{ id: 'X', changes: [{ value: { messaging_product: 'whatsapp', statuses: [{ id: 'wamid.S', status: 'delivered', recipient_id: '919966157369' }] }, field: 'messages' }] }],
    };
    const r = doPostJson(sandbox, payload);
    assert.equal(r.ok, true);
    assert.equal(fetchCalls.length, 0, 'no outbound call for a status update');
    assert.equal(appendRowCalls.length, 0);
});

test('doPost form payload still appends to the Sheet (existing path intact)', async () => {
    const { sandbox, fetchCalls, appendRowCalls } = loadCodeGs({ props: WA_PROPS, gemini: GEMINI_REPLY });
    const r = doPostJson(sandbox, { form: 'Contact', ref: 'AV-1', message: 'hello', lang: 'te' });
    assert.equal(r.ok, true);
    assert.equal(r.form, 'Contact');
    assert.equal(appendRowCalls.length, 1, 'one row appended');
    assert.equal(fetchCalls.length, 0, 'form path never calls Gemini or WhatsApp');
});

test('doPost WhatsApp: missing WhatsApp Script Properties → no crash, ok:true, no fetch at all', async () => {
    // No Logger global either — the handler must survive without it.
    const { sandbox, fetchCalls, appendRowCalls, logs } = loadCodeGs({ props: { GEMINI_API_KEY: 'TEST_KEY_123' }, gemini: GEMINI_REPLY, logger: false });
    const r = doPostJson(sandbox, waPayload(TEXT_MSG));
    assert.equal(r.ok, true, 'missing properties still return ok:true');
    assert.equal(fetchCalls.length, 0, 'no Gemini call and no send without the WhatsApp properties');
    assert.equal(appendRowCalls.length, 0);
    assert.equal(logs.length, 0, 'no Logger global, so nothing logged — and nothing threw');
});

test('doPost WhatsApp: Gemini down (no_key) → polite Telugu fallback sent, still ok:true', async () => {
    // WhatsApp properties set, but NO Gemini key — mayuraAnswer_ returns
    // no_key without calling Gemini.
    const props = {
        WHATSAPP_VERIFY_TOKEN: 'VERIFY123',
        WHATSAPP_TOKEN: 'WA_TOKEN_TEST',
        WHATSAPP_PHONE_NUMBER_ID: '123456789012345',
    };
    const { sandbox, fetchCalls } = loadCodeGs({ props, gemini: {} });
    const r = doPostJson(sandbox, waPayload(TEXT_MSG));
    assert.equal(r.ok, true);
    assert.equal(fetchCalls.length, 1, 'only the WhatsApp send — no Gemini call without a key');
    assert.ok(fetchCalls[0].url.indexOf('graph.facebook.com') >= 0, 'the one call is the send');
    const sent = JSON.parse(fetchCalls[0].req.payload);
    assert.equal(sent.to, '919966157369');
    assert.ok(/క్షమించండి/.test(sent.text.body), 'fallback apologises in Telugu: ' + sent.text.body);
    assert.ok(/మళ్ళీ అడగండి/.test(sent.text.body), 'fallback asks to retry: ' + sent.text.body);
});

test('doPost WhatsApp: UrlFetchApp failure while sending → still ok:true, webhook never crashes', async () => {
    const { sandbox } = loadCodeGs({ props: WA_PROPS, gemini: GEMINI_REPLY, fetchThrows: true });
    // Gemini itself throws first (mayuraAnswer_ catches it → ai_unavailable
    // → fallback answer), then the send throws inside handleWhatsApp_,
    // which must still return ok:true.
    const r = doPostJson(sandbox, waPayload(TEXT_MSG));
    assert.equal(r.ok, true);
});

// --- No hardcoded secrets ---------------------------------------------------

test('Code.gs holds no hardcoded WhatsApp token, phone ID or verify token', async () => {
    assert.ok(/getProperty\('WHATSAPP_TOKEN'\)/.test(CODE_GS_SOURCE), 'token read only from Script Properties');
    assert.ok(/getProperty\('WHATSAPP_PHONE_NUMBER_ID'\)/.test(CODE_GS_SOURCE), 'phone ID read only from Script Properties');
    assert.ok(/getProperty\('WHATSAPP_VERIFY_TOKEN'\)/.test(CODE_GS_SOURCE), 'verify token read only from Script Properties');
    assert.ok(!/WHATSAPP_TOKEN\s*=/.test(CODE_GS_SOURCE), 'token never assigned a literal value');
    assert.ok(!/WHATSAPP_PHONE_NUMBER_ID\s*=/.test(CODE_GS_SOURCE), 'phone ID never assigned a literal value');
    assert.ok(!/WHATSAPP_VERIFY_TOKEN\s*=/.test(CODE_GS_SOURCE), 'verify token never assigned a literal value');
    assert.ok(!/EAAG[0-9A-Za-z]/.test(CODE_GS_SOURCE), 'no Meta access-token string in Code.gs');
    assert.ok(/graph\.facebook\.com\/v21\.0\/' \+ phoneId \+ '\/messages/.test(CODE_GS_SOURCE), 'send URL built from the property value, not a literal');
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
