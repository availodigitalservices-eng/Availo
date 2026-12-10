// AVAILO Home Services — rate card data (SINGLE source of truth).
// HOW TO ADD A PRICE: put the starting price (a number, in rupees) in the
// `rate` field of the service below. Leave `rate: null` and the site shows
// "త్వరలో / Opening shortly / जल्द" — NEVER invent a price here.
// `unit` is shown after the price (e.g. "నుంచి / onwards", "మినిమమ్ / minimum").
// For services that PAY the customer (scrap, old clothes) use `priceText`
// instead of `rate` — it is shown as-is in the price column.
var AVAILO_RATES = [
  { key: 'electrician', name: { te: 'ఎలక్ట్రీషియన్', en: 'Electrician', hi: 'इलेक्ट्रीशियन' },
    desc: { te: 'స్విచ్, ఫ్యాన్, MCB, వైరింగ్ చెకప్', en: 'Switch, fan, MCB, wiring checkup', hi: 'स्विच, पंखा, MCB, वायरिंग चेकअप' },
    rate: 150, unit: { te: 'నుంచి', en: 'onwards', hi: 'से' } },
  { key: 'plumber', name: { te: 'ప్లంబర్', en: 'Plumber', hi: 'प्लंबर' },
    desc: { te: 'ట్యాప్, పైప్ లీకేజీ, ఫ్లష్ ట్యాంక్', en: 'Tap, pipe leakage, flush tank', hi: 'टैप, पाइप लीकेज, फ्लश टैंक' },
    rate: 150, unit: { te: 'నుంచి', en: 'onwards', hi: 'से' } },
  { key: 'acService', name: { te: 'ఏసీ సర్వీసెస్', en: 'AC Services', hi: 'एसी सर्विसेज़' },
    desc: { te: 'జనరల్ సర్వీస్, కూలింగ్ చెకప్; సామాన్లు, గ్యాస్ సపరేట్ ఛార్జీలు', en: 'General service, cooling checkup; parts and gas charged separately', hi: 'जनरल सर्विस, कूलिंग चेकअप; पुर्ज़े और गैस अलग शुल्क' },
    rate: 500, unit: { te: 'మినిమమ్', en: 'minimum', hi: 'न्यूनतम' } },
  { key: 'geyser', name: { te: 'గీజర్ సర్వీస్', en: 'Geyser Service', hi: 'गीज़र सर्विस' },
    desc: { te: 'ఉప్పునీటి డీ-స్కేలింగ్, కాయిల్ చెకప్; సామాన్లు సపరేట్ ఛార్జీలు', en: 'Salty-water de-scaling, coil checkup; parts charged separately', hi: 'खारे पानी की डी-स्केलिंग, कॉइल चेकअप; पुर्ज़े अलग शुल्क' },
    rate: 300, unit: { te: 'మినిమమ్', en: 'minimum', hi: 'न्यूनतम' } },
  { key: 'scrap', name: { te: 'స్క్రాప్ పికప్', en: 'Scrap Pickup', hi: 'स्क्रैप पिकअप' },
    desc: { te: 'ఆదివారం పికప్ — కేజీకి: ఇనుము ₹30, పేపర్ ₹15, రాగి ₹465, అల్యూమినియం ₹135, ఇత్తడి ₹300, స్టీల్ ₹30, ప్లాస్టిక్ ₹10, ఈ-వేస్ట్ ₹20; క్యాష్ / గిఫ్ట్ కూపన్ — కూపన్‌కి 10% ఎక్కువ', en: 'Sunday pickup — per kg: Iron ₹30, Paper ₹15, Copper ₹465, Aluminium ₹135, Brass ₹300, Steel ₹30, Plastic ₹10, E-waste ₹20; Cash / Gift Coupon — coupon gets 10% extra', hi: 'रविवार पिकअप — प्रति किलो: लोहा ₹30, काग़ज़ ₹15, तांबा ₹465, एल्युमिनियम ₹135, पीतल ₹300, स्टील ₹30, प्लास्टिक ₹10, ई-कचरा ₹20; नकद / गिफ्ट कूपन — कूपन पर 10% ज़्यादा' },
    rate: null, priceText: { te: 'క్యాష్ లేదా గిఫ్ట్ కూపన్', en: 'Cash or Gift Coupon', hi: 'नकद या गिफ्ट कूपन' }, unit: { te: '', en: '', hi: '' } },
  { key: 'oldClothes', name: { te: 'పాత బట్టలు', en: 'Old Clothes', hi: 'पुराने कपड़े' },
    desc: { te: '₹5/కేజీ విలువ; క్యాష్ / గిఫ్ట్ కూపన్ — కూపన్‌కి 10% ఎక్కువ', en: '₹5/kg value; Cash / Gift Coupon — coupon gets 10% extra', hi: '₹5/किलो मूल्य; नकद / गिफ्ट कूपन — कूपन पर 10% ज़्यादा' },
    rate: null, priceText: { te: 'క్యాష్ లేదా గిఫ్ట్ కూపన్', en: 'Cash or Gift Coupon', hi: 'नकद या गिफ्ट कूपन' }, unit: { te: '', en: '', hi: '' } },
  { key: 'plant', name: { te: 'ప్లాంట్ కేర్', en: 'Plant Care', hi: 'प्लांट केयर' },
    desc: { te: 'లాక్ & లీవ్ మొక్కల సంరక్షణ', en: 'Lock & Leave plant care', hi: 'लॉक और लीव पौधों की देखभाल' },
    rate: 500, unit: { te: 'విజిట్‌కి', en: 'per visit', hi: 'प्रति विज़िट' } },
  { key: 'medical', name: { te: 'నైట్ మెడికల్ SOS', en: 'Night Medical SOS', hi: 'रात में मेडिकल SOS' },
    desc: { te: 'రాత్రి వేళ అత్యవసర మందుల డెలివరీ; మందులు MRPకే', en: 'Night-time emergency medicine delivery; medicines at MRP', hi: 'रात में ज़रूरी दवाओं की डिलीवरी; दवाएँ MRP पर' },
    rate: 50, unit: { te: 'డెలివరీ ఫీజు', en: 'delivery fee', hi: 'डिलीवरी शुल्क' } },
  { key: 'applianceRepair', name: { te: 'అప్లయన్స్ రిపేర్', en: 'Appliance Repair', hi: 'अप्लायंस रिपेयर' },
    desc: { te: 'ఫ్రిజ్, వాషింగ్ మెషీన్, TV, మిక్సీ రిపేర్', en: 'Fridge, washing machine, TV, mixer repair', hi: 'फ्रिज, वाशिंग मशीन, टीवी, मिक्सर रिपेयर' },
    rate: 300, unit: { te: 'నుంచి', en: 'onwards', hi: 'से' } },
  { key: 'pestControl', name: { te: 'పెస్ట్ కంట్రోల్', en: 'Pest Control', hi: 'पेस्ट कंट्रोल' },
    desc: { te: 'బొద్దింకలు, దోమలు, ఎలుకలు, చెదలు నివారణ (1 BHK)', en: 'Cockroaches, mosquitoes, rats, termites control (1 BHK)', hi: 'कॉकरोच, मच्छर, चूहे, दीमक नियंत्रण (1 BHK)' },
    rate: 500, unit: { te: 'నుంచి', en: 'onwards', hi: 'से' } },
  { key: 'renovation', name: { te: 'రినోవేషన్', en: 'Renovation', hi: 'रेनोवेशन' },
    desc: { te: 'గోడలు, ఫ్లోరింగ్, కిచెన్ & బాత్రూమ్ మరమ్మతులు; ఇన్‌స్పెక్షన్ తర్వాత లిఖితపూర్వక కొటేషన్', en: 'Walls, flooring, kitchen & bathroom repairs; written quote after inspection', hi: 'दीवारें, फ्लोरिंग, किचन और बाथरूम मरम्मत; निरीक्षण के बाद लिखित कोटेशन' },
    rate: 500, unit: { te: 'మినిమమ్', en: 'minimum', hi: 'न्यूनतम' } }
];

// Renders the rate card into the element with the given id.
// `lang` must be 'te', 'en' or 'hi'. Call again after a language change.
function renderRateCard(containerId, lang) {
  var box = document.getElementById(containerId);
  if (!box || typeof AVAILO_RATES === 'undefined') return;
  lang = (lang === 'en' || lang === 'hi') ? lang : 'te';
  var soon = { te: 'త్వరలో', en: 'Opening shortly', hi: 'जल्द' }[lang];
  var html = '<table style="width:100%;border-collapse:collapse;font-size:13px;">'
    + '<thead><tr>'
    + '<th style="text-align:left;padding:9px 8px;border-bottom:2px solid #e2e8f0;color:#0f2a5c;">' + ({ te: 'సర్వీస్', en: 'Service', hi: 'सेवा' }[lang]) + '</th>'
    + '<th style="text-align:right;padding:9px 8px;border-bottom:2px solid #e2e8f0;color:#0f2a5c;">' + ({ te: 'ప్రారంభ ధర', en: 'Starting price', hi: 'शुरुआती कीमत' }[lang]) + '</th>'
    + '</tr></thead><tbody>';
  AVAILO_RATES.forEach(function (s) {
    var price = s.priceText
      ? '<strong>' + s.priceText[lang] + '</strong>'
      : (s.rate === null || s.rate === undefined)
        ? '<span style="color:#b45309;font-weight:800;">' + soon + '</span>'
        : '<strong>₹' + s.rate + '</strong> <span style="color:#64748b;font-size:12px;">' + (s.unit[lang] || '') + '</span>';
    html += '<tr>'
      + '<td style="padding:9px 8px;border-bottom:1px solid #f1f5f9;"><strong>' + s.name[lang] + '</strong><br><span style="color:#64748b;font-size:12px;">' + s.desc[lang] + '</span></td>'
      + '<td style="padding:9px 8px;border-bottom:1px solid #f1f5f9;text-align:right;white-space:nowrap;">' + price + '</td>'
      + '</tr>';
  });
  html += '</tbody></table>';
  html += '<p style="font-size:12px;color:#64748b;margin-top:10px;line-height:1.6;">'
    + ({ te: 'గమనిక: వచ్చి చూడటానికి ఛార్జీలు మినిమమ్ ఛార్జీలు. సామాన్లు గాని, గ్యాస్ గాని, ఏదైనా గాని సపరేట్ ఛార్జీలు. సర్వీస్‌కు ముందు ధర నిర్ధారించి చెప్తాం — ధర కోసం WhatsAppలో అడగండి.',
         en: 'Note: visit and checkup charges are minimum charges. Parts, gas or anything else are charged separately. We confirm the price before the service — ask on WhatsApp for the price.',
         hi: 'नोट: आकर देखने का शुल्क न्यूनतम शुल्क है। पुर्ज़े, गैस या कुछ भी अलग से शुल्क होगा। सेवा से पहले कीमत पक्की करके बताएँगे — कीमत के लिए WhatsApp पर पूछें।' }[lang])
    + '</p>';
  box.innerHTML = html;
  // The static sub-line above this card in index.html still says prices are
  // "coming soon". Rates are now published (9 Dec 2026), so hide that stale
  // line at render time — index.html itself cannot be deployed right now
  // (Guntur wording decision pending), so rates.js carries this fix.
  var anyPriced = AVAILO_RATES.some(function (s) {
    return (s.rate !== null && s.rate !== undefined) || !!s.priceText;
  });
  if (anyPriced) {
    var sub = box.previousElementSibling;
    if (sub && sub.tagName === 'P') sub.style.display = 'none';
  }
}
