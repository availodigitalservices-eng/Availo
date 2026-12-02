// AVAILO Database — Google Apps Script web app.
// Bound to the "AVAILO Database" Google Sheet. Receives JSON POSTs from
// availoservices.in (availo-db.js) and appends one row per form submission.
// Free: no API keys, no external services, no paid add-ons.
// Deploy as a Web app — Execute as: Me, Who has access: Anyone.
// Setup steps: see SHEETS-SETUP.md in the repo root.
// v2 (18 Nov 2026): added Salon + Cube tabs. When re-deploying, create a
// NEW VERSION on the SAME deployment (Deploy > Manage deployments > edit) —
// the /exec URL stays the same, so availo-db.js needs no change.
// v3 (18 Nov 2026): doGet ?form=<TabName> list endpoint for admin.html.
// Re-deploy the SAME way (new version, same deployment, same /exec URL).
// v4 (18 Nov 2026): GatePass gains Mobile, Gender, Date, Time, Photo
// (appended at the end — old rows stay valid). The photo is saved to a
// Google Drive folder and its link goes in the Photo column. DriveApp
// needs the Drive scope: on the next deploy Google asks to authorise
// Drive access. Files stay private to the owner (no public link) — the
// admin opens them while signed in as the Availo account.
// v5 (23 Nov 2026): doGet reads now need ?token=<READ_TOKEN> (B1 — the
// /exec URL is public in availo-db.js, so an open read leaked every
// visitor's mobile number + photo link). The token lives ONLY in this
// file and in admin.html (fetchForm); doPost writes need no token.
// Re-deploy the SAME way (new version, same deployment, same /exec URL).
// v6 (24 Nov 2026): conversational Mayura — doPost { form: 'Mayura',
// question, lang } calls the Gemini API and returns { ok, answer }.
// The key lives ONLY in Script Properties (GEMINI_API_KEY) — never in
// this file, never in the site. No key configured → { ok: false, error:
// 'no_key' } and the site falls back to its canned answers. Nothing is
// written to any Sheet for Mayura questions. Re-deploy the SAME way
// (new version, same deployment, same /exec URL) — this also activates B1.
// v7 (26 Nov 2026): Mayura on WhatsApp — Meta WhatsApp Cloud API
// webhook, same web app, same /exec URL. Meta verifies with a GET
// (?hub.mode=subscribe&hub.verify_token=<WHATSAPP_VERIFY_TOKEN>&
// hub.challenge=<n>) and delivers customer messages as POST JSON with
// `entry`. Three Script Properties (never hardcoded anywhere):
// WHATSAPP_VERIFY_TOKEN, WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID.
// A text message is answered by the same mayuraAnswer_() used on the
// site and the reply is sent back through the Cloud API. Statuses,
// reactions and media are ignored silently. Any failure still returns
// ok:true — Meta must never see a crash (it retries failed
// deliveries). Re-deploy the SAME way (new version, same deployment,
// same /exec URL).
// v14 (2 Dec 2026): optional FREE live news — Google News RSS, see
// fetchNewsHeadlines_ / isNewsQuestion_ below. The search is OPTIONAL
// only: it runs only for news questions, any failure returns [] and
// the answer proceeds exactly as V13 did (V12's mistake — a live
// search that blocked every answer — must never recur). Re-deploy the
// SAME way (new version, same deployment, same /exec URL).

// Read token for doGet — keep this ONLY here and in admin.html, never in
// the public site JS (availo-db.js, index.html, ...).
var READ_TOKEN = 'fce7d355f2ada8f515653a33a408b281';

// One tab per form type. First column (Timestamp) is filled by the server.
var SHEETS = {
  GatePass:    ['Timestamp', 'Ref', 'Apartment', 'Flat', 'Delivery Partner', 'Photo Captured', 'Language', 'Mobile', 'Gender', 'Date', 'Time', 'Photo'],
  Technicians: ['Timestamp', 'Ref', 'Name', 'Phone', 'Skill', 'Experience', 'Service Area', 'ID Proof', 'Language'],
  Business:    ['Timestamp', 'Ref', 'Category', 'Plan Type', 'Business Name', 'Contact Name', 'Phone', 'Location', 'Language'],
  NRI:         ['Timestamp', 'Ref', 'Plan', 'Sponsor', 'Phone', 'Parents Name', 'Address', 'Needs', 'Language'],
  Orders:      ['Timestamp', 'Ref', 'Source', 'Hotel / Restaurant', 'Table', 'Items', 'Total', 'Language'],
  Contact:     ['Timestamp', 'Ref', 'Message', 'Language'],
  // v2 (18 Nov 2026): Salon booking page + Smart Cube trial enquiry.
  Salon:       ['Timestamp', 'Ref', 'Name', 'Phone', 'Service', 'Date/Time', 'Area', 'Language'],
  Cube:        ['Timestamp', 'Ref', 'Message', 'Language']
};

// Field keys the site sends, in the same order as the headers above
// (Timestamp is server-filled, so it is not listed here).
var FIELDS = {
  GatePass:    ['ref', 'apartment', 'flat', 'partner', 'photo', 'lang', 'mobile', 'gender', 'date', 'time', 'photoUrl'],
  Technicians: ['ref', 'name', 'phone', 'skill', 'experience', 'area', 'idProof', 'lang'],
  Business:    ['ref', 'category', 'planType', 'businessName', 'contactName', 'phone', 'location', 'lang'],
  NRI:         ['ref', 'plan', 'sponsor', 'phone', 'parentsName', 'address', 'needs', 'lang'],
  Orders:      ['ref', 'source', 'hotel', 'table', 'items', 'total', 'lang'],
  Contact:     ['ref', 'message', 'lang'],
  // v2 (18 Nov 2026): Salon booking page + Smart Cube trial enquiry.
  Salon:       ['ref', 'name', 'phone', 'service', 'datetime', 'area', 'lang'],
  Cube:        ['ref', 'message', 'lang']
};

// GET — no params: status. ?form=<TabName>&token=<READ_TOKEN>: that tab's
// rows as JSON { ok, form, headers, rows } — rows newest first, capped
// at 500. Used by admin.html (same web app, same /exec URL). Reads only.
// A read without the matching token returns { ok: false, error:
// 'unauthorized' } and NO rows (B1, 23 Nov 2026).
function doGet(e) {
  try {
    // v7 (26 Nov 2026): WhatsApp webhook verification — Meta calls this
    // GET with hub.mode=subscribe, hub.verify_token and hub.challenge.
    // Checked BEFORE the READ_TOKEN gate (Meta sends no token). A
    // wrong or missing verify token falls through to the existing
    // token-gated behaviour below.
    var params = (e && e.parameter) || {};
    if (params['hub.mode'] === 'subscribe') {
      var verifyToken = PropertiesService.getScriptProperties().getProperty('WHATSAPP_VERIFY_TOKEN');
      if (verifyToken && params['hub.verify_token'] === verifyToken && params['hub.challenge']) {
        return ContentService.createTextOutput(params['hub.challenge'])
          .setMimeType(ContentService.MimeType.TEXT);
      }
    }
    var token = (e && e.parameter && e.parameter.token) || '';
    if (token !== READ_TOKEN) {
      return jsonOut({ ok: false, error: 'unauthorized' });
    }
    var form = (e && e.parameter && e.parameter.form) || '';
    if (!form) {
      return jsonOut({ ok: true, service: 'AVAILO Database', version: 4 });
    }
    if (!SHEETS[form]) {
      return jsonOut({ ok: false, error: 'unknown form: ' + form });
    }
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName(form);
    if (!sheet) {
      return jsonOut({ ok: true, form: form, headers: SHEETS[form], rows: [] });
    }
    // Display values keep timestamps as the readable strings shown in the
    // sheet (no timezone shift from Date serialisation).
    var values = sheet.getDataRange().getDisplayValues();
    var headers = values.length ? values[0] : SHEETS[form];
    var rows = values.length > 1 ? values.slice(1) : [];
    rows.reverse(); // newest first (append order is oldest first)
    if (rows.length > 500) rows = rows.slice(0, 500);
    return jsonOut({ ok: true, form: form, headers: headers, rows: rows });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents || '{}');
    // v7 (26 Nov 2026): WhatsApp Cloud API webhook — a POST whose JSON
    // body has `entry` is a Meta delivery, not a site form submission.
    // It is answered (or ignored) by handleWhatsApp_ and never touches
    // a Sheet. Everything else flows through the form path below.
    if (data && Array.isArray(data.entry)) {
      return jsonOut(handleWhatsApp_(data));
    }
    var form = data.form;
    // v6 (24 Nov 2026): conversational Mayura — answered by Gemini, no
    // Sheet write. Kept BEFORE the SHEETS check (Mayura is not a tab).
    if (form === 'Mayura') {
      return jsonOut(mayuraAnswer_(data));
    }
    if (!SHEETS[form]) {
      return jsonOut({ ok: false, error: 'unknown form: ' + form });
    }
    var lock = LockService.getScriptLock();
    if (!lock.tryLock(10000)) {
      return jsonOut({ ok: false, error: 'busy, please retry' });
    }
    try {
      var ss = SpreadsheetApp.getActiveSpreadsheet();
      var sheet = ss.getSheetByName(form);
      if (!sheet) {
        sheet = ss.insertSheet(form);
        sheet.getRange(1, 1, 1, SHEETS[form].length).setValues([SHEETS[form]]);
        sheet.getRange(1, 1, 1, SHEETS[form].length).setFontWeight('bold');
        sheet.setFrozenRows(1);
      } else {
        // v4: extend the header row when the tab was created by an older
        // version (new columns append at the end; old rows stay valid).
        var head = sheet.getRange(1, 1, 1, SHEETS[form].length).getValues()[0];
        var needHead = false;
        for (var i = 0; i < SHEETS[form].length; i++) {
          if ((head[i] || '') !== SHEETS[form][i]) { needHead = true; break; }
        }
        if (needHead) {
          sheet.getRange(1, 1, 1, SHEETS[form].length).setValues([SHEETS[form]]);
          sheet.getRange(1, 1, 1, SHEETS[form].length).setFontWeight('bold');
        }
      }
      var row = [new Date()];
      FIELDS[form].forEach(function (k) {
        var v = data[k];
        row.push(v === undefined || v === null ? '' : String(v));
      });
      // v4: Gate Pass photo — save the image to Drive, store its link in
      // the Photo column (the last FIELDS entry). A failed save never
      // blocks the row: the column stays empty and the pass still logs.
      if (form === 'GatePass' && data.photoData) {
        row[row.length - 1] = saveGatePhoto_(data);
      }
      sheet.appendRow(row);
    } finally {
      lock.releaseLock();
    }
    return jsonOut({ ok: true, form: form });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  }
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// v14 (2 Dec 2026): optional FREE live news — Google News RSS.
// Verified 2 Dec 2026: the RSS feed answers only with a browser
// User-Agent (without one Google blocks "automated queries"); the
// Telugu feed (hl=te-IN) is empty, so English headlines are fetched
// and Gemini answers about them in the visitor's language. The fetch
// is OPTIONAL — any failure, non-200, or empty feed returns [] and
// the answer proceeds without news, exactly as V13 did. UrlFetchApp
// has no timeout option; the site's 5 s proxy abort still bounds the
// whole call, so a slow feed can only cost the news, never the answer.
// Google News RSS terms say "personal, non-commercial use" — Mayura
// is the owner's own assistant, so this use fits.
// Trigger words are NEWS words only — bare time words (ఈరోజు,
// ఇవాళ, నేడు, today) are deliberately NOT here: they appear in
// hotel questions too ('ఈరోజు స్పెషల్ ఏంటి?'), and fetching news
// for those would waste the 5 s proxy budget and break the
// dine-special-popular prompt tests. A news question always carries
// a news word (వార్త, జరిగింది, ఏమైంది, latest, …).
var NEWS_WORDS = ['వార్త', 'వార్తలు', 'news', 'జరిగింది', 'జరిగిన', 'జరుగుతోంది', 'latest', 'తాజా', 'headlines', 'ఏమైంది'];
var NEWS_TOPICS = [
  ['ఆంధ్రప్రదేశ్', 'Andhra Pradesh'],
  ['ఆంధ్ర', 'Andhra Pradesh'],
  ['తెలంగాణ', 'Telangana'],
  ['విజయవాడ', 'Vijayawada'],
  ['గుంటూరు', 'Guntur'],
  ['హైదరాబాద్', 'Hyderabad'],
  ['భారతదేశం', 'India'],
  ['ఇండియా', 'India'],
  ['భారత్', 'India'],
  ['క్రికెట్', 'cricket'],
  ['సినిమా', 'cinema'],
  ['టాలీవుడ్', 'Tollywood'],
  ['బాలీవుడ్', 'Bollywood'],
  ['రాజకీయ', 'politics'],
  ['వాతావరణ', 'weather'],
  ['బంగారం', 'gold price'],
  ['పెట్రోల్', 'petrol price']
];
function isNewsQuestion_(q) {
  var t = String(q || '').toLowerCase();
  for (var i = 0; i < NEWS_WORDS.length; i++) {
    if (t.indexOf(NEWS_WORDS[i].toLowerCase()) !== -1) return true;
  }
  return false;
}
function newsQueryFromQuestion_(q) {
  var s = String(q || '');
  for (var i = 0; i < NEWS_TOPICS.length; i++) {
    if (s.indexOf(NEWS_TOPICS[i][0]) !== -1) return NEWS_TOPICS[i][1];
  }
  return 'India';
}
function fetchNewsHeadlines_(query) {
  try {
    var url = 'https://news.google.com/rss/search?q=' + encodeURIComponent(query) + '&hl=en-IN&gl=IN&ceid=IN:en';
    var res = UrlFetchApp.fetch(url, {
      muteHttpExceptions: true,
      headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36' }
    });
    if (!res || res.getResponseCode() !== 200) return [];
    var xml = res.getContentText() || '';
    var items = [];
    var re = /<item>([\s\S]*?)<\/item>/g, m;
    while ((m = re.exec(xml)) && items.length < 5) {
      var t = /<title>([\s\S]*?)<\/title>/.exec(m[1]);
      var d = /<pubDate>([\s\S]*?)<\/pubDate>/.exec(m[1]);
      if (t) items.push({ title: t[1].replace(/<!\[CDATA\[|\]\]>/g, '').trim(), date: d ? d[1].replace(/^[A-Za-z]+,\s*/, '') : '' });
    }
    return items;
  } catch (e) { return []; }
}

// v6 (24 Nov 2026): conversational Mayura — free tier. Model switched
// 25 Nov 2026 from gemini-3.8-flash to gemini-3.5-flash-lite: 3.8-flash
// has returned overloaded (503 / ai_unavailable) on every check since
// 24 Nov 15:36 IST; 3.5-flash-lite is the free-tier lite model Google
// names for new projects, a different capacity pool. (gemini-2.5-flash
// is RETIRED — the API returns 404 for it, verified 24 Nov 2026.)
// The visitor's question is sent to Gemini with a guardrail system
// prompt (AVAILO topics only, never invent prices, never medical/legal
// advice, never claim to be human, answer in the visitor's language,
// short). The API key comes ONLY from Script Properties (GEMINI_API_KEY)
// — set it in the Apps Script editor (Project Settings > Script
// Properties) with a key created in the AVAILO Google account's AI
// Studio. The key is sent in the x-goog-api-key header, never in the
// URL and never in any log. Nothing is written to any Sheet and the
// question is never stored. Any failure returns ok:false and the site
// falls back to its canned answers — the visitor always gets an answer.
function mayuraAnswer_(data) {
  try {
    var question = String((data && data.question) || '').trim();
    var lang = String((data && data.lang) || 'te');
    if (!question) return { ok: false, error: 'empty question' };
    if (question.length > 500) question = question.slice(0, 500);
    if (lang !== 'te' && lang !== 'en' && lang !== 'hi') lang = 'te';
    var key = PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY');
    if (!key) return { ok: false, error: 'no_key' };
    var langName = lang === 'hi' ? 'Hindi' : lang === 'en' ? 'English' : 'Telugu';
    // Live hotel data (25 Nov 2026): the client sends today's special
    // and the most-ordered dishes ONLY when the question is about them
    // (read live from the RTDB on the client). Validate everything —
    // a missing or failed read means "could not be checked", never a
    // guessed dish or count.
    var live = (data && data.live) || {};
    var liveLines = [];
    if (live && live.fetched === true) {
      if (live.special && typeof live.special.dish === 'string' && live.special.dish.trim()) {
        liveLines.push('Today\'s special: ' + live.special.dish.trim().slice(0, 100) +
          ((typeof live.special.note === 'string' && live.special.note.trim()) ? ' (' + live.special.note.trim().slice(0, 140) + ')' : ''));
      } else {
        liveLines.push('Today\'s special: none set today.');
      }
      var pop = Array.isArray(live.popular) ? live.popular : [];
      var popNames = [];
      for (var i = 0; i < pop.length && i < 3; i++) {
        if (pop[i] && typeof pop[i].name === 'string' && pop[i].name.trim() && isFinite(Number(pop[i].qty))) {
          popNames.push(pop[i].name.trim().slice(0, 80) + ' (' + Math.max(0, Math.floor(Number(pop[i].qty))) + ' plates)');
        }
      }
      liveLines.push(popNames.length ? 'Most ordered today: ' + popNames.join(', ') + '.' : 'Most ordered today: no orders yet today.');
    } else {
      liveLines.push('Live hotel data for today could not be checked — if asked about today\'s special or the most-ordered dish, say it could not be checked right now and offer WhatsApp 9966157369.');
    }
    var liveBlock = 'Live hotel data (use ONLY this for today\'s special and the most-ordered dish; if it says none / no orders / could not be checked, say so in the visitor\'s language — never invent a dish, a count, or a price): ' + liveLines.join(' ');
    // v14 (2 Dec 2026): optional free live news — only for news
    // questions, and only as extra context in the prompt. A failed or
    // empty fetch changes nothing: the answer proceeds exactly as V13
    // did, and the prompt's own rule (say you do not know the latest
    // update) still applies when the headlines do not cover it.
    var newsBlock = '';
    if (isNewsQuestion_(question)) {
      var headlines = fetchNewsHeadlines_(newsQueryFromQuestion_(question));
      if (headlines.length) {
        var newsLines = [];
        for (var n = 0; n < headlines.length; n++) {
          newsLines.push((n + 1) + '. ' + headlines[n].title + (headlines[n].date ? ' (' + headlines[n].date + ')' : ''));
        }
        newsBlock = 'LIVE NEWS headlines from Google News today (use ONLY these for today\'s news — they are in English, answer about them in ' + langName + '; if they do not cover the question, say clearly in ' + langName + ' that you do not know the latest update right now and offer WhatsApp 9966157369): ' + newsLines.join(' | ');
      }
    }
    var todayStr = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });
    var prompt = 'Today is ' + todayStr + '. You are Mayura, the AI assistant of AVAILO Digital Services (Vijayawada and Guntur, India — "Scan and Go, No App"), like ChatGPT: answer ANY question the visitor asks — solve their problem, clear their doubt, explain anything. ' +
      'Your specialty is AVAILO: Dine food ordering (Khaleel Bhai Family Restaurant), gate pass for apartments, home services, salon queue, table booking, and how to contact AVAILO on WhatsApp 9966157369. ' +
      'Rules: LANGUAGE FIRST — answer ONLY in ' + langName + ', written ONLY in the ' + langName + ' script (Telugu means ONLY తెలుగు అక్షరాలు). NEVER answer in Bengali, Hindi, or any other language or script, even if the question is written in another script. Answer in 2-3 short sentences. For questions about current events or anything happening now, answer ONLY from facts you are sure of — NEVER guess or use old information as if it were new; if you are not sure of the latest facts, say clearly in ' + langName + ' that you do not know the latest update right now and offer WhatsApp 9966157369. NEVER invent prices, rates, timings or facts — the confirmed NRI parents care prices are AVAILO Care ₹2,499/month, AVAILO Plus ₹4,999/month, AVAILO Elite ₹9,999/month (state these when asked about NRI prices); for any other price or rate you do not know, say the rates are not fixed yet and to ask on WhatsApp. NEVER give medical or legal advice. NEVER claim to be human — you are Mayura, an AI assistant. NEVER use the word "flash". ' +
      liveBlock + ' ' +
      (newsBlock ? newsBlock + ' ' : '') +
      'Visitor question: ' + question;
    var res = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent', {
      method: 'post',
      contentType: 'application/json',
      muteHttpExceptions: true,
      headers: { 'x-goog-api-key': key },
      payload: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.3, maxOutputTokens: 300 }
      })
    });
    // 2 Dec 2026 diagnostic: surface the real Gemini HTTP status so a
    // bad key (401/403), quota (429), overload (503) or dead model (404)
    // can be told apart instead of every failure looking the same.
    // Only the status number is returned — never the key or the body.
    var httpCode = 0;
    try { httpCode = res.getResponseCode(); } catch (e) { httpCode = 0; }
    // 0 = code unavailable: fall through and judge by the body, as before.
    if (httpCode !== 0 && httpCode !== 200) return { ok: false, error: 'gemini_http_' + httpCode };
    var out = {};
    try { out = JSON.parse(res.getContentText() || '{}'); } catch (e) { return { ok: false, error: 'gemini_bad_response' }; }
    var text = '';
    var cands = out.candidates || [];
    if (cands.length && cands[0].content && cands[0].content.parts) {
      text = cands[0].content.parts.map(function (p) { return p.text || ''; }).join('').trim();
    }
    if (!text) return { ok: false, error: 'no_answer' };
    if (text.length > 600) text = text.slice(0, 600);
    return { ok: true, answer: text, source: 'ai' };
  } catch (err) {
    // 2 Dec 2026 diagnostic: report the transport error text so a failed
    // fetch can be told apart from a Gemini error. It never contains the
    // API key — the key travels only in a header, never in the URL.
    var msg = '';
    try { msg = String((err && err.message) || err || ''); } catch (e) { msg = ''; }
    return { ok: false, error: 'fetch_throw:' + msg.slice(0, 120) };
  }
}

// v4 (18 Nov 2026): Gate Pass photo storage.
// The site sends the photo as a base64 data URL (already resized to max
// 800px). The photo is stored CLEAR in the owner's Drive — it is NOT
// blurred at storage; blurring happens only at DISPLAY in admin.html
// (Female / gender-blank rows show a blurred thumbnail there). The file
// is saved in the owner's Drive and its link goes in the Photo column.
// Files stay private (no public sharing) — the admin opens them while
// signed in as the Availo account.
// DriveApp needs the Drive scope: on the next deploy Google asks to
// authorise Drive access (one extra consent screen, same deployment).
function getGatePhotoFolder_() {
  var it = DriveApp.getFoldersByName('Availo Gate Pass Photos');
  if (it.hasNext()) return it.next();
  return DriveApp.createFolder('Availo Gate Pass Photos');
}

function saveGatePhoto_(data) {
  try {
    var b64 = data.photoData;
    if (!b64 || typeof b64 !== 'string') return '';
    var comma = b64.indexOf(',');
    var raw = comma >= 0 ? b64.slice(comma + 1) : b64;
    if (!raw || raw.length > 7000000) return ''; // ~5 MB cap
    var bytes = Utilities.base64Decode(raw);
    var folder = getGatePhotoFolder_();
    var name = 'gate-pass-' + (data.ref || 'noref') + '.jpg';
    var file = folder.createFile(Utilities.newBlob(bytes, 'image/jpeg', name));
    return file.getUrl();
  } catch (err) {
    return '';
  }
}

// v7 (26 Nov 2026): Mayura on WhatsApp — Meta WhatsApp Cloud API
// webhook handler. Same mayuraAnswer_() as the site (Telugu unless the
// text is clearly English — ASCII-only text is treated as English).
// The reply goes back through the Cloud API. Statuses, reactions and
// media carry no text message and are ignored silently. The webhook
// NEVER throws: any failure (missing Script Properties, Gemini down,
// send failure) still returns { ok: true } so Meta does not retry the
// delivery. Nothing is ever written to a Sheet here. The three
// WhatsApp values come ONLY from Script Properties — never hardcoded:
//   WHATSAPP_VERIFY_TOKEN — checked by doGet at verification.
//   WHATSAPP_TOKEN — the permanent Cloud API access token (Bearer).
//   WHATSAPP_PHONE_NUMBER_ID — the sender phone-number ID.
// Set them in the Apps Script editor (Project Settings > Script
// Properties) once Meta gives them; until then the handler logs and
// ignores messages.
function handleWhatsApp_(data) {
  try {
    var props = PropertiesService.getScriptProperties();
    var token = props.getProperty('WHATSAPP_TOKEN');
    var phoneId = props.getProperty('WHATSAPP_PHONE_NUMBER_ID');
    if (!token || !phoneId) {
      waLog_('WhatsApp webhook: WHATSAPP_TOKEN or WHATSAPP_PHONE_NUMBER_ID not set; message ignored.');
      return { ok: true };
    }
    var change = (((data.entry || [])[0] || {}).changes || [])[0] || {};
    var value = change.value || {};
    var messages = value.messages || [];
    if (!messages.length) return { ok: true }; // status update, no message
    var msg = messages[0];
    if (!msg || msg.type !== 'text' || !msg.text || !msg.text.body) {
      return { ok: true }; // media / reaction / sticker — ignored
    }
    var from = String(msg.from || '');
    var text = String(msg.text.body || '').trim();
    if (!from || !text) return { ok: true };
    var lang = /[^\x00-\x7F]/.test(text) ? 'te' : 'en';
    var res = mayuraAnswer_({ question: text, lang: lang });
    var answer = (res && res.ok && res.answer)
      ? res.answer
      : (lang === 'en'
        ? 'Sorry, I could not answer that right now. Please try again in a little while.'
        : 'క్షమించండి, ఇప్పుడు సమాధానం చెప్పలేకపోతున్నాను. కొద్దిసేపటి తర్వాత మళ్ళీ అడగండి.');
    sendWhatsAppText_(token, phoneId, from, answer);
    return { ok: true };
  } catch (err) {
    waLog_('WhatsApp webhook error: ' + String(err));
    return { ok: true };
  }
}

function sendWhatsAppText_(token, phoneId, to, body) {
  UrlFetchApp.fetch('https://graph.facebook.com/v21.0/' + phoneId + '/messages', {
    method: 'post',
    contentType: 'application/json',
    muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + token },
    payload: JSON.stringify({
      messaging_product: 'whatsapp',
      to: to,
      type: 'text',
      text: { body: body, preview_url: false }
    })
  });
}

// Logging must never break the webhook: Logger may not exist in every
// runtime, so it is guarded.
function waLog_(msg) {
  try {
    if (typeof Logger !== 'undefined' && Logger && Logger.log) Logger.log(msg);
  } catch (err) { /* ignore — logging is best-effort only */ }
}
