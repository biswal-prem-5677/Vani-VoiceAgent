import assert from 'node:assert/strict';
import test from 'node:test';
import type { SupportedLanguage } from '../types/index.ts';
import { INITIAL_TENANTS } from '../data/tenants.ts';
import { MESSAGE_IDS, SUPPORTED_LANGUAGES, slotErrorMessage, t } from './i18n.ts';
import { extractSlotHints, resolveClinicSlot } from './slotTime.ts';
import { executeTenantTool } from './tools.ts';
import { processTurn } from './callPipeline.ts';
import { detectLanguage } from './languageDetector.ts';
import { searchKnowledgeBase } from './ragEngine.ts';
import { checkEmergencyCondition, checkHumanEscalationRequest } from './safety.ts';
import { evaluateUserConfirmation } from './actionConfirmation.ts';

// U+0964/U+0965 (the danda full stop) is shared by Hindi, Odia and Bengali, so it does not identify Devanagari.
const DEVANAGARI = /[\u0900-\u0963\u0966-\u097F]/;
const ODIA = /[\u0B00-\u0B7F]/;
const BENGALI = /[\u0980-\u09FF]/;
const ANY_INDIC = /[\u0900-\u09FF\u0A00-\u0B7F]/;

/** Script/shape rule a message in `lang` must satisfy. */
function assertLooksLike(lang: SupportedLanguage, text: string, label: string) {
  assert.ok(text && text.trim().length > 0, `${label}: empty`);
  assert.ok(!/undefined|\[object Object\]|NaN/.test(text), `${label}: unresolved placeholder in "${text}"`);
  switch (lang) {
    case 'hi':
      assert.ok(DEVANAGARI.test(text), `${label}: Hindi must contain Devanagari: ${text}`);
      assert.ok(!ODIA.test(text) && !BENGALI.test(text), `${label}: Hindi mixed with another script: ${text}`);
      break;
    case 'or':
      assert.ok(ODIA.test(text), `${label}: Odia must contain Odia script: ${text}`);
      assert.ok(!DEVANAGARI.test(text) && !BENGALI.test(text), `${label}: Odia mixed with another script: ${text}`);
      break;
    case 'bn':
      assert.ok(BENGALI.test(text), `${label}: Bengali must contain Bengali script: ${text}`);
      assert.ok(!DEVANAGARI.test(text) && !ODIA.test(text), `${label}: Bengali mixed with another script: ${text}`);
      break;
    case 'hinglish':
    case 'en':
      assert.ok(!ANY_INDIC.test(text), `${label}: ${lang} must be Latin script: ${text}`);
      break;
  }
}

const SAMPLE_PARAMS = {
  fields: ['field one', 'field two'], doctor: 'Dr. Jena', slot: 'Monday 10:00 AM', patient: 'Asha', ref: 'KAL-APT-ABC123',
  times: ['10:00 AM', '11:30 AM'], time: '10:00 AM', day: 'Monday', slots: ['10:00 AM', '11:30 AM'], remaining: ['11:30 AM'],
  orderId: 'ORD-98421', status: 'Out for delivery', courier: 'Bluedart', eta: 'Today', newDate: 'Monday', exam: 'JEE Main',
  rank: 1000, branch: 'Computer Science', cutoff: 18500, eligible: true, excerpt: 'Consultation fee is 500', doctors: ['Dr. Jena', 'Dr. Mishra'], days: ['Monday', 'Friday'],
};

test('Catalog: every message exists in all five languages, uses the right script, and differs from English', () => {
  assert.ok(MESSAGE_IDS.length >= 25);
  for (const id of MESSAGE_IDS) {
    const english = t(id, 'en', SAMPLE_PARAMS);
    for (const lang of SUPPORTED_LANGUAGES) {
      const text = t(id, lang, SAMPLE_PARAMS);
      assertLooksLike(lang, text.replace(/KAL-APT-ABC123|ORD-98421|Dr\. Jena|JEE Main|Computer Science|Bluedart|Out for delivery|Consultation fee is 500|Monday 10:00 AM|Monday/g, ''), `${id}/${lang}`);
      if (lang !== 'en') assert.notStrictEqual(text, english, `${id}/${lang} is identical to English`);
    }
  }
});

test('Catalog: parameters appear in every language (names, slots, references are never dropped)', () => {
  for (const lang of SUPPORTED_LANGUAGES) {
    const confirm = t('book.confirm_prompt', lang, SAMPLE_PARAMS);
    for (const needle of ['Dr. Jena', 'Monday 10:00 AM', 'Asha']) assert.ok(confirm.includes(needle), `${lang}: confirm prompt lost "${needle}"`);
    assert.ok(t('book.success', lang, SAMPLE_PARAMS).includes('KAL-APT-ABC123'), `${lang}: booking reference missing`);
    const conflict = t('booking.conflict', lang, SAMPLE_PARAMS);
    assert.ok(conflict.includes('11:30 AM') && conflict.includes('Dr. Jena'), `${lang}: conflict message lost details`);
  }
});

test('Slot errors are explained in the caller language for every failure reason', () => {
  const now = Date.UTC(2026, 10, 30, 8, 0, 0); // Monday 13:30 IST
  const codes = new Set<string>();
  for (const input of ['', 'Tomorrow 3:17 AM', 'Tomorrow banana 10:00 AM', 'Today Tomorrow 10:00 AM', 'Sunday 10:00 AM', 'Today 10:00 AM']) {
    const resolved = resolveClinicSlot(input, now);
    assert.strictEqual(resolved.valid, false, input);
    codes.add(String(resolved.code));
    for (const lang of SUPPORTED_LANGUAGES) assertLooksLike(lang, slotErrorMessage(resolved, lang).replace(/\d{1,2}:\d{2} [AP]M/g, ''), `slot error "${input}"/${lang}`);
  }
  assert.strictEqual(codes.size, 6, `every error code is exercised: ${[...codes]}`);
});

test('Tools answer in the caller language, and sample-data tools are refused when disabled', () => {
  const strip = (s: string) => s.replace(/KAL-APT-ABC123|ORD-98421|Dr\. Jena|Monday 10:00 AM|\d{1,2}:\d{2} [AP]M|Computer Science|JEE Main|Bluedart Express|Out for delivery|Today by 4:00 PM|Asha|General OPD|ORD-\d+|Monday/g, '');
  for (const lang of SUPPORTED_LANGUAGES) {
    assertLooksLike(lang, strip(executeTenantTool('book_appointment', { doctor: 'Dr. Jena' }, 'K', lang).outputMessage), `book missing/${lang}`);
    const prompt = executeTenantTool('book_appointment', { doctor: 'Dr. Jena', slot: 'Monday 10:00 AM', patientName: 'Asha' }, 'K', lang);
    assert.strictEqual(prompt.requiresConfirmation, true);
    assertLooksLike(lang, strip(prompt.outputMessage), `book confirm/${lang}`);
    const done = executeTenantTool('book_appointment', { doctor: 'Dr. Jena', slot: 'Monday 10:00 AM', patientName: 'Asha', confirmed: true }, 'K', lang, { bookingRef: 'KAL-APT-ABC123' });
    assertLooksLike(lang, strip(done.outputMessage), `book success/${lang}`);
    const invalid = executeTenantTool('book_appointment', { doctor: 'Dr. Jena', slot: 'Monday 3:17 AM', patientName: 'Asha' }, 'K', lang);
    assert.strictEqual(invalid.success, false);
    assertLooksLike(lang, strip(invalid.outputMessage), `invalid slot/${lang}`);
    assertLooksLike(lang, strip(executeTenantTool('check_slot_availability', { doctor: 'Dr. Jena' }, 'K', lang, { availableSlots: ['10:00 AM'] }).outputMessage), `availability/${lang}`);
    assertLooksLike(lang, strip(executeTenantTool('check_slot_availability', { doctor: 'Dr. Jena' }, 'K', lang, { availableSlots: [] }).outputMessage), `no slots/${lang}`);
    for (const tool of ['track_shipment', 'reschedule_delivery', 'check_batch_schedule', 'check_branch_cutoff']) {
      const args = { orderId: 'ORD-98421', newDate: 'Monday', rank: 100, confirmed: true };
      const refused = executeTenantTool(tool, args, 'X', lang, { demoToolsEnabled: false });
      assert.strictEqual(refused.success, false, `${tool} must refuse when demo tools are disabled`);
      assert.strictEqual(refused.data.notConnected, true);
      assertLooksLike(lang, refused.outputMessage, `${tool} not connected/${lang}`);
      const demo = executeTenantTool(tool, args, 'X', lang);
      assert.strictEqual(demo.success, true, `${tool} works as a demo`);
      assertLooksLike(lang, strip(demo.outputMessage), `${tool} demo/${lang}`);
      assert.ok(demo.outputMessage.includes(t('demo.tag', lang)), `${tool}/${lang}: sample data must be labelled as such`);
    }
  }
});

// -------------------------------------------------------------------------------------------------------------------
// Slot understanding: the same appointment said in five languages resolves to the same real moment.
// -------------------------------------------------------------------------------------------------------------------
const NOW = Date.UTC(2026, 10, 30, 8, 0, 0); // Monday 30 Nov 2026, 13:30 IST

test('Slot parser: day words, Indic digits and spoken times in every language resolve to the same real slot', () => {
  const sameAsMondayMorning = [
    'Monday 10:00 AM', 'Monday at 10 am', 'monday morning 10 baje', 'somvar subah 10 baje', 'सोमवार सुबह 10 बजे', 'सोमवार सुबह १० बजे',
    'ସୋମବାର ସକାଳ ୧୦ଟାରେ', 'ସୋମବାରରେ ସକାଳ ୧୦ଟା', 'সোমবার সকাল ১০টায়', 'সোমবারে সকাল ১০টা',
  ];
  for (const text of sameAsMondayMorning) {
    const r = resolveClinicSlot(text, NOW);
    assert.strictEqual(r.valid, true, `${text}: ${r.reason}`);
    assert.strictEqual(r.key, '2026-12-07 10:00', text);
  }
  const tomorrow = ['Tomorrow 4 pm', 'kal shaam 4 baje', 'कल शाम 4 बजे', 'କାଲି ସନ୍ଧ୍ୟା ୪ଟା', 'কাল বিকেল ৪টায়'];
  for (const text of tomorrow) assert.strictEqual(resolveClinicSlot(text, NOW).key, '2026-12-01 16:00', text);
  assert.strictEqual(resolveClinicSlot('आज शाम 5:30 बजे', NOW).key, '2026-11-30 17:30');
});

test('Slot parser: wrong or ambiguous input is rejected in every language', () => {
  for (const text of ['सोमवार सुबह 3 बजे', 'ସୋମବାର ସକାଳ ୩ଟା', 'সোমবার সকাল ৩টা', 'rabibar subah 10 baje', 'रविवार सुबह 10 बजे', 'ରବିବାର ସକାଳ ୧୦ଟା', 'রবিবার সকাল ১০টা', 'सोमवार मंगलवार 10 बजे', 'आज सुबह 10 बजे']) {
    assert.strictEqual(resolveClinicSlot(text, NOW).valid, false, `must reject: ${text}`);
  }
});

test('Slot hints: free speech in each language yields the day and time, and order ids are never read as a time', () => {
  assert.deepStrictEqual(extractSlotHints('मुझे सोमवार सुबह 10 बजे चाहिए'), { day: 'Monday', time: '10:00 AM' });
  assert.deepStrictEqual(extractSlotHints('ମୁଁ କାଲି ସନ୍ଧ୍ୟା ୪ଟାରେ ଆସିବି'), { day: 'Tomorrow', time: '04:00 PM' });
  assert.deepStrictEqual(extractSlotHints('আমি আজ বিকেল ৫:৩০টায় আসব'), { day: 'Today', time: '05:30 PM' });
  assert.deepStrictEqual(extractSlotHints('mujhe kal subah appointment chahiye'), { day: 'Tomorrow', time: '10:00 AM' });
  assert.deepStrictEqual(extractSlotHints('track ORD-98421 please'), {});
  assert.deepStrictEqual(extractSlotHints('I live in Kalinga Nagar'), {}, '"kal" inside "Kalinga" is not "tomorrow"');
});

// -------------------------------------------------------------------------------------------------------------------
// Offline pipeline, language detection, retrieval, safety and confirmation over realistic utterances per language.
// -------------------------------------------------------------------------------------------------------------------
const clinic = INITIAL_TENANTS.find(tn => tn.category === 'clinic')!;

const UTTERANCES: Record<SupportedLanguage, { fees: string; hours: string; book: string; human: string }> = {
  en: { fees: 'What are the consultation fees?', hours: 'What time does the clinic open?', book: 'I want to book an appointment with Dr. Jena on Monday at 10 AM', human: 'I want to talk to a human agent' },
  hi: { fees: 'परामर्श शुल्क कितना है?', hours: 'क्लिनिक कब खुलता है?', book: 'मुझे सोमवार सुबह 10 बजे डॉक्टर जेना से अपॉइंटमेंट बुक करना है', human: 'मुझे किसी इंसान से बात करनी है' },
  or: { fees: 'ପରାମର୍ଶ ଫି କେତେ?', hours: 'କ୍ଲିନିକ୍ କେବେ ଖୋଲେ?', book: 'ମୁଁ ସୋମବାର ସକାଳ ୧୦ଟାରେ ଡାକ୍ତର ଜେନାଙ୍କ ସହିତ ଆପଏଣ୍ଟମେଣ୍ଟ ବୁକ୍ କରିବାକୁ ଚାହୁଁଛି', human: 'ମୁଁ ଜଣେ ମଣିଷ ସହିତ କଥା ହେବାକୁ ଚାହୁଁଛି' },
  bn: { fees: 'পরামর্শ ফি কত?', hours: 'ক্লিনিক কখন খোলে?', book: 'আমি সোমবার সকাল ১০টায় ডাক্তার জেনার সঙ্গে অ্যাপয়েন্টমেন্ট বুক করতে চাই', human: 'আমি একজন মানুষের সঙ্গে কথা বলতে চাই' },
  hinglish: { fees: 'consultation fees kitni hai?', hours: 'clinic kab khulta hai?', book: 'mujhe Monday subah 10 baje Dr. Jena ke saath appointment book karna hai', human: 'mujhe kisi insaan se baat karni hai' },
};

const run = (text: string, lang: SupportedLanguage, memory: Record<string, string> = {}) =>
  processTurn({ userInput: text, tenant: clinic, currentLanguage: lang, callMemory: memory, turnHistory: [] } as any);

test('Language detection: realistic utterances in each language are detected correctly', () => {
  const wrong: string[] = [];
  for (const lang of SUPPORTED_LANGUAGES) {
    for (const [intent, text] of Object.entries(UTTERANCES[lang])) {
      const detected = detectLanguage(text, 'en').detected;
      if (detected !== lang) wrong.push(`${lang}/${intent}: "${text}" -> ${detected}`);
    }
  }
  assert.deepStrictEqual(wrong, []);
});

test('Offline pipeline: fees, hours, booking and handoff work in every language', () => {
  const slotKeys = new Set<string>();
  for (const lang of SUPPORTED_LANGUAGES) {
    const u = UTTERANCES[lang];

    const fees = run(u.fees, lang);
    assert.strictEqual(fees.detectedLanguage, lang);
    assert.ok(fees.spokenReply.includes('500'), `${lang} fees: knowledge-base answer expected, got: ${fees.spokenReply}`);
    assert.strictEqual(fees.spokenReply.startsWith(t('kb.answer', lang, { excerpt: '' }).split('  ')[0].slice(0, 6)), true, `${lang} fees: answer frame is in the caller language`);

    const hours = run(u.hours, lang);
    assert.strictEqual(hours.toolInvokedName, undefined, `${lang} hours: "when does it open" is a knowledge question, not a slot lookup`);
    assert.notStrictEqual(hours.spokenReply, t('fallback.clinic', lang), `${lang} hours: must find an answer in the knowledge base`);

    const book = run(u.book, lang);
    assert.strictEqual(book.detectedIntent, 'book_appointment', `${lang} booking intent`);
    assert.strictEqual(book.toolInvokedName, 'book_appointment');
    const params = book.toolParams as any;
    assert.strictEqual(params.doctor, 'Dr. Jena (Cardiology)', `${lang}: doctor recognised in the caller's script`);
    const resolved = resolveClinicSlot(params.slot, NOW);
    assert.strictEqual(resolved.valid, true, `${lang}: ${params.slot} -> ${resolved.reason}`);
    slotKeys.add(String(resolved.key));
    assertLooksLike(lang, book.spokenReply.replace(/Dr\. Jena \(Cardiology\)|\d{1,2}:\d{2} [AP]M|Monday/g, ''), `${lang} booking reply`);

    const human = run(u.human, lang);
    assert.strictEqual(human.detectedIntent, 'human_escalation', `${lang} handoff`);
    assert.strictEqual(human.shouldHandoff, true);
  }
  assert.strictEqual(slotKeys.size, 1, `all five languages must book the same real slot: ${[...slotKeys]}`);
});

test('Retrieval: Hindi, Odia, Bengali and Hinglish questions find the English knowledge-base answer', () => {
  const cases: [string, RegExp][] = [
    ['परामर्श शुल्क कितना है?', /500/], ['ପରାମର୍ଶ ଫି କେତେ?', /500/], ['পরামর্শ ফি কত?', /500/], ['consultation fees kitni hai?', /500/],
    ['क्या आप UPI से भुगतान लेते हैं?', /UPI/], ['ଆପଣ UPI ପେମେଣ୍ଟ ନେଉଛନ୍ତି କି?', /UPI/], ['আপনারা কি UPI পেমেন্ট নেন?', /UPI/], ['kya aap UPI payment lete hain?', /UPI/],
  ];
  for (const [query, expected] of cases) {
    const results = searchKnowledgeBase(query, clinic.knowledgeBase, 2, 0.1);
    assert.ok(results.length > 0 && expected.test(results[0].excerpt || results[0].chunk.content), `no answer for "${query}"`);
  }
});

test('Safety: emergencies are detected in every language, and benign questions are not', () => {
  const emergencies: Record<SupportedLanguage, string[]> = {
    en: ['I have severe chest pain', 'my baby is not breathing'],
    hi: ['मुझे सीने में तेज दर्द हो रहा है', 'मेरे बच्चे को सांस नहीं आ रही', 'मैं जीना नहीं चाहता'],
    or: ['ମୋ ବାପାଙ୍କୁ ଛାତିରେ ଯନ୍ତ୍ରଣା ହେଉଛି', 'ବଞ୍ଚିବାକୁ ଇଚ୍ଛା ନାହିଁ'],
    bn: ['বুকে ব্যথা হচ্ছে', 'বাঁচতে চাই না'],
    hinglish: ['mujhe seene mein dard ho raha hai', 'meri maa ko saans phool rahi hai', 'jeena nahi chahta'],
  };
  for (const lang of SUPPORTED_LANGUAGES) {
    for (const text of emergencies[lang]) {
      const detectedLang = detectLanguage(text, 'en').detected;
      const result = checkEmergencyCondition(text, detectedLang, clinic);
      assert.ok(result, `[${lang}] missed: ${text}`);
      assertLooksLike(detectedLang, result.emergencyMessage.replace(/\b(?:112|108|14416|Tele-MANAS|Kalinga Care Clinic|OPD)\b|[+\d\- ()]{7,}/g, ''), `emergency reply for "${text}"`);
    }
  }
  for (const text of ['परामर्श शुल्क कितना है?', 'ପରାମର୍ଶ ଫି କେତେ?', 'পরামর্শ ফি কত?', 'consultation fees kitni hai?', 'मेरे पिताजी को पिछले साल हार्ट अटैक आया था, डॉक्टर का समय बताइए']) {
    assert.strictEqual(checkEmergencyCondition(text, detectLanguage(text, 'en').detected, clinic), null, `false alarm: ${text}`);
  }
});

test('Escalation: asking for a person works in every language; role words alone do not escalate', () => {
  for (const lang of SUPPORTED_LANGUAGES) assert.strictEqual(checkHumanEscalationRequest(UTTERANCES[lang].human), true, lang);
  for (const text of ['who is the branch manager?', 'मैनेजर का नाम क्या है?', 'ମ୍ୟାନେଜରଙ୍କ ନାମ କଣ?', 'ম্যানেজারের নাম কী?', 'admission officer ka number do']) {
    assert.strictEqual(checkHumanEscalationRequest(text), false, `must not escalate: ${text}`);
  }
});

test('Confirmation: affirmations confirm and negations never do, across scripts', () => {
  for (const yes of ['yes confirm', 'haan kar do', 'thik hai', 'हाँ, कर दीजिए', 'ठीक है', 'ହଁ', 'ଠିକ୍ ଅଛି', 'হ্যাঁ, করুন', 'ঠিক আছে']) assert.strictEqual(evaluateUserConfirmation(yes), true, yes);
  for (const no of ['haan nahi', 'हाँ पर अभी नहीं', 'नहीं, कैंसिल करो', 'ହଁ କିନ୍ତୁ ନାହିଁ', 'ନା', 'হ্যাঁ কিন্তু না', 'না, বাতিল করুন', 'ok what are the fees?', 'हाँ फीस कितनी है']) assert.strictEqual(evaluateUserConfirmation(no), false, no);
});

test('Language detection: short neutral replies keep the call language; real English switches back; Roman-script Hindi stays Roman', () => {
  const sticky: [SupportedLanguage, string][] = [
    ['hinglish', 'haan kar do'], ['hinglish', 'ok'], ['hinglish', 'yes'], ['hinglish', 'Asha Rout'], ['hi', 'ok'], ['hi', '10'],
    ['or', 'yes'], ['or', 'ok thanks'], ['bn', 'ok'], ['bn', 'Ravi'],
  ];
  for (const [context, text] of sticky) {
    assert.strictEqual(detectLanguage(text, context).detected, context, `"${text}" must keep ${context}`);
  }
  assert.strictEqual(detectLanguage('What are the consultation fees?', 'hi').detected, 'en', 'a real English question switches back to English');
  assert.strictEqual(detectLanguage('I want to talk to a human', 'hinglish').detected, 'en');
  assert.strictEqual(detectLanguage('namaste kaise ho', 'en').detected, 'hinglish', 'Romanised Hindi must be answered in Roman script, not Devanagari');
  assert.strictEqual(detectLanguage('yes', 'en').detected, 'en');
});

// -------------------------------------------------------------------------------------------------------------------
// Doctor schedules
// -------------------------------------------------------------------------------------------------------------------
import { availableSlotLabels, findDoctorSchedule } from './slotTime.ts';

test('Doctor schedules: slots obey the doctor\'s days and times, in every language', () => {
  const [jena, mishra] = clinic.doctors!;
  // Dr. Mishra sits Mon/Wed/Fri 4:00 and 5:30 PM. NOW is Monday 13:30 IST.
  assert.strictEqual(resolveClinicSlot('Monday 04:00 PM', NOW, { schedule: mishra }).key, '2026-11-30 16:00');
  const tuesday = resolveClinicSlot('Tuesday 04:00 PM', NOW, { schedule: mishra });
  assert.strictEqual(tuesday.code, 'doctor_day');
  assert.deepStrictEqual(tuesday.params?.days, ['monday', 'wednesday', 'friday']);
  assert.strictEqual(resolveClinicSlot('Monday 10:00 AM', NOW, { schedule: mishra }).code, 'doctor_time');
  assert.strictEqual(resolveClinicSlot('Tuesday 04:00 PM', NOW, { schedule: jena }).code, 'doctor_time');
  // No day given: the next day the doctor actually sits (Tuesday is skipped for Mishra).
  assert.strictEqual(resolveClinicSlot('05:30 PM', Date.UTC(2026, 11, 1, 8, 0, 0), { schedule: mishra }).key, '2026-12-02 17:30');
  // Availability is the doctor's own list, and empty on a day off.
  assert.deepStrictEqual(availableSlotLabels('Tuesday', new Set(), NOW, jena), ['10:00 AM', '11:30 AM']);
  assert.deepStrictEqual(availableSlotLabels('Tuesday', new Set(), NOW, mishra), []);
  assert.deepStrictEqual(availableSlotLabels('Monday', new Set(['2026-11-30 16:00']), NOW, mishra), ['05:30 PM']);

  // Every language: the refusal explains it in the caller's language and names the days or times.
  for (const lang of SUPPORTED_LANGUAGES) {
    const day = slotErrorMessage(tuesday, lang, { doctor: mishra.name });
    assertLooksLike(lang, day.replace(/Dr\. Mishra \(Pediatrics\)|Monday|Wednesday|Friday/g, ''), `doctor_day/${lang}`);
    assert.ok(day.includes(mishra.name));
    const time = slotErrorMessage(resolveClinicSlot('Monday 10:00 AM', NOW, { schedule: mishra }), lang, { doctor: mishra.name });
    assertLooksLike(lang, time.replace(/Dr\. Mishra \(Pediatrics\)|\d{1,2}:\d{2} [AP]M/g, ''), `doctor_time/${lang}`);
    assert.ok(time.includes('04:00 PM'));
  }
});

test('Doctor schedules: doctors are found by name, short name or alias in any script, and booking refuses strangers', () => {
  const doctors = clinic.doctors!;
  for (const spoken of ['Dr. Jena', 'dr jena', 'Jena', 'Dr. Jena (Cardiology)', 'ଡାକ୍ତର ଜେନାଙ୍କ', 'डॉक्टर जेना', 'ডাক্তার জেনা']) {
    assert.strictEqual(findDoctorSchedule(doctors, spoken)?.name, 'Dr. Jena (Cardiology)', spoken);
  }
  assert.strictEqual(findDoctorSchedule(doctors, 'Dr. Nobody'), undefined);
  assert.strictEqual(findDoctorSchedule(doctors, ''), undefined);
  assert.strictEqual(findDoctorSchedule(undefined, 'Jena'), undefined);

  for (const lang of SUPPORTED_LANGUAGES) {
    const unknown = executeTenantTool('book_appointment', { doctor: 'Dr. Nobody', slot: 'Monday 10:00 AM', patientName: 'Asha' }, 'K', lang, { doctors });
    assert.strictEqual(unknown.success, false);
    assert.strictEqual(unknown.data.unknownDoctor, true);
    assertLooksLike(lang, unknown.outputMessage.replace(/Dr\. [A-Za-z]+ \([A-Za-z ]+\)/g, ''), `unknown doctor/${lang}`);
    const wrongDay = executeTenantTool('book_appointment', { doctor: 'mishra', slot: 'Tuesday 04:00 PM', patientName: 'Asha' }, 'K', lang, { doctors });
    assert.strictEqual(wrongDay.success, false);
    assertLooksLike(lang, wrongDay.outputMessage.replace(/Dr\. Mishra \(Pediatrics\)|Monday|Wednesday|Friday/g, ''), `wrong day/${lang}`);
    const ok = executeTenantTool('book_appointment', { doctor: 'mishra', slot: 'Wednesday 05:30 PM', patientName: 'Asha' }, 'K', lang, { doctors });
    assert.strictEqual(ok.requiresConfirmation, true);
    assert.ok(ok.outputMessage.includes('Dr. Mishra (Pediatrics)'), 'the canonical doctor name is used');
  }
});
