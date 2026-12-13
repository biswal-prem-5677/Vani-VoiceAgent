/**
 * Message catalog for everything the server says to a caller on its own (tool results, booking prompts,
 * conflict messages). Every message must provide all five supported languages; the `Record<SupportedLanguage, ...>`
 * type makes a missing translation a compile error, and `i18n.test.ts` checks script and content per language.
 *
 * Languages: en (English), hi (Hindi, Devanagari), or (Odia), bn (Bengali), hinglish (Hindi in Roman script mixed with English).
 *
 * NOTE: Hindi, Odia, Bengali and Hinglish wording was drafted for this project and must be reviewed by a native
 * speaker (ideally someone from the target clinic) before real callers hear it.
 */
import type { SupportedLanguage } from '../types/index.ts';
import type { ResolvedClinicSlot } from './slotTime.ts';

type Params = Record<string, any>;
type Template = (p: Params) => string;
type Entry = Record<SupportedLanguage, Template>;

export type BookingField = 'doctor' | 'slot' | 'patientName';

const FIELD_LABELS: Record<BookingField, Record<SupportedLanguage, string>> = {
  doctor: { en: 'doctor name', hi: 'डॉक्टर का नाम', or: 'ଡାକ୍ତରଙ୍କ ନାମ', bn: 'ডাক্তারের নাম', hinglish: 'doctor ka naam' },
  slot: { en: 'preferred day and time', hi: 'दिन और समय', or: 'ଦିନ ଓ ସମୟ', bn: 'দিন ও সময়', hinglish: 'din aur time' },
  patientName: { en: "patient's name", hi: 'मरीज का नाम', or: 'ରୋଗୀଙ୍କ ନାମ', bn: 'রোগীর নাম', hinglish: 'patient ka naam' },
};

export function bookingFieldLabel(field: BookingField, lang: SupportedLanguage): string {
  return FIELD_LABELS[field][lang] ?? FIELD_LABELS[field].en;
}

const WEEKDAY_NAMES: Record<string, Record<SupportedLanguage, string>> = {
  monday: { en: 'Monday', hi: 'सोमवार', or: 'ସୋମବାର', bn: 'সোমবার', hinglish: 'Monday' },
  tuesday: { en: 'Tuesday', hi: 'मंगलवार', or: 'ମଙ୍ଗଳବାର', bn: 'মঙ্গলবার', hinglish: 'Tuesday' },
  wednesday: { en: 'Wednesday', hi: 'बुधवार', or: 'ବୁଧବାର', bn: 'বুধবার', hinglish: 'Wednesday' },
  thursday: { en: 'Thursday', hi: 'गुरुवार', or: 'ଗୁରୁବାର', bn: 'বৃহস্পতিবার', hinglish: 'Thursday' },
  friday: { en: 'Friday', hi: 'शुक्रवार', or: 'ଶୁକ୍ରବାର', bn: 'শুক্রবার', hinglish: 'Friday' },
  saturday: { en: 'Saturday', hi: 'शनिवार', or: 'ଶନିବାର', bn: 'শনিবার', hinglish: 'Saturday' },
};

/** Weekday names in the caller's language ("monday" -> "सोमवार"). Unknown values pass through unchanged. */
export function weekdayNames(days: readonly string[], lang: SupportedLanguage): string[] {
  return days.map(d => WEEKDAY_NAMES[d]?.[lang] ?? d);
}

const list = (items: unknown): string => (Array.isArray(items) ? items.join(', ') : String(items ?? ''));

const CATALOG = {
  // ---- booking: collecting details and confirming --------------------------------------------------------------
  'book.missing': {
    en: p => `To proceed with booking, I still need: ${list(p.fields)}.`,
    hi: p => `अपॉइंटमेंट बुक करने के लिए कृपया यह जानकारी बताएं: ${list(p.fields)}।`,
    or: p => `ଆପଏଣ୍ଟମେଣ୍ଟ ବୁକ୍ କରିବା ପାଇଁ ଦୟାକରି ଏହି ସୂଚନା ଦିଅନ୍ତୁ: ${list(p.fields)}।`,
    bn: p => `অ্যাপয়েন্টমেন্ট বুক করতে অনুগ্রহ করে এই তথ্য দিন: ${list(p.fields)}।`,
    hinglish: p => `Appointment book karne ke liye kripya yeh jaankari batayein: ${list(p.fields)}.`,
  },
  'book.confirm_prompt': {
    en: p => `I have noted the appointment with ${p.doctor} on ${p.slot} for ${p.patient}. Shall I confirm and proceed with booking?`,
    hi: p => `मैंने ${p.patient} के लिए ${p.doctor} के साथ ${p.slot} की जानकारी दर्ज की है। क्या मैं यह अपॉइंटमेंट पक्का कर दूँ?`,
    or: p => `ମୁଁ ${p.doctor}ଙ୍କ ସହିତ ${p.slot} ସମୟରେ ${p.patient}ଙ୍କ ପାଇଁ ଆପଏଣ୍ଟମେଣ୍ଟ ସୂଚନା ପାଇଲି। ମୁଁ ଏହା ନିଶ୍ଚିତ (Confirm) କରିବି କି?`,
    bn: p => `আমি ${p.patient}-এর জন্য ${p.doctor}-এর সঙ্গে ${p.slot} সময়ের অ্যাপয়েন্টমেন্টের তথ্য নিয়েছি। আমি কি এটি নিশ্চিত করব?`,
    hinglish: p => `Maine ${p.patient} ke liye ${p.doctor} ke saath ${p.slot} ka appointment note kiya hai. Kya main ise confirm kar doon?`,
  },
  'book.success': {
    en: p => `Appointment confirmed with ${p.doctor} for ${p.patient} on ${p.slot}. Booking Ref: ${p.ref}.`,
    hi: p => `${p.patient} का अपॉइंटमेंट ${p.doctor} के साथ ${p.slot} के लिए पक्का हो गया है। बुकिंग संदर्भ: ${p.ref}।`,
    or: p => `${p.patient}ଙ୍କ ଆପଏଣ୍ଟମେଣ୍ଟ ${p.doctor}ଙ୍କ ସହିତ ${p.slot}ରେ ସଫଳତାର ସହିତ ବୁକ୍ ହୋଇଗଲା। ବୁକିଂ ରେଫରେନ୍ସ ନମ୍ବର: ${p.ref}।`,
    bn: p => `${p.patient}-এর অ্যাপয়েন্টমেন্ট ${p.doctor}-এর সঙ্গে ${p.slot} সময়ে নিশ্চিত হয়েছে। বুকিং রেফারেন্স: ${p.ref}।`,
    hinglish: p => `${p.patient} ka appointment ${p.doctor} ke saath ${p.slot} ke liye confirm ho gaya hai. Booking reference: ${p.ref}.`,
  },
  // ---- booking: slot problems ----------------------------------------------------------------------------------
  'slot.err.empty': {
    en: () => 'Please tell me which day and time you would like.',
    hi: () => 'कृपया बताएं कि आप किस दिन और किस समय आना चाहते हैं।',
    or: () => 'ଦୟାକରି କହନ୍ତୁ ଆପଣ କେଉଁ ଦିନ ଓ କେଉଁ ସମୟରେ ଆସିବେ।',
    bn: () => 'অনুগ্রহ করে বলুন আপনি কোন দিন ও কোন সময়ে আসতে চান।',
    hinglish: () => 'Kripya batayein aap kis din aur kis time aana chahte hain.',
  },
  'slot.err.offered_times': {
    en: p => `That time is not one of our OPD slots. Available times: ${list(p.times)}.`,
    hi: p => `यह समय हमारे OPD स्लॉट में नहीं है। उपलब्ध समय: ${list(p.times)}।`,
    or: p => `ଏହି ସମୟ ଆମ OPD ସ୍ଲଟରେ ନାହିଁ। ଉପଲବ୍ଧ ସମୟ: ${list(p.times)}।`,
    bn: p => `এই সময়টি আমাদের OPD স্লটে নেই। উপলব্ধ সময়: ${list(p.times)}।`,
    hinglish: p => `Yeh time hamare OPD slots mein nahi hai. Available times: ${list(p.times)}.`,
  },
  'slot.err.unknown_words': {
    en: p => `I could not understand that day or time. Please say Today, Tomorrow, or a weekday with one of: ${list(p.times)}.`,
    hi: p => `मैं वह दिन या समय समझ नहीं पाया। कृपया आज, कल या कोई वार और इनमें से एक समय बताएं: ${list(p.times)}।`,
    or: p => `ମୁଁ ସେହି ଦିନ ବା ସମୟ ବୁଝିପାରିଲି ନାହିଁ। ଦୟାକରି ଆଜି, କାଲି ବା କୌଣସି ବାର ଏବଂ ଏଥିମଧ୍ୟରୁ ଗୋଟିଏ ସମୟ କୁହନ୍ତୁ: ${list(p.times)}।`,
    bn: p => `আমি সেই দিন বা সময়টি বুঝতে পারিনি। অনুগ্রহ করে আজ, কাল বা কোনো বার এবং এর মধ্যে একটি সময় বলুন: ${list(p.times)}।`,
    hinglish: p => `Main woh din ya time samajh nahi paaya. Kripya aaj, kal ya koi weekday aur inmein se ek time batayein: ${list(p.times)}.`,
  },
  'slot.err.multiple_days': {
    en: () => 'Please give only one day for the appointment (Today, Tomorrow, or Monday to Saturday).',
    hi: () => 'कृपया अपॉइंटमेंट के लिए केवल एक दिन बताएं (आज, कल, या सोमवार से शनिवार)।',
    or: () => 'ଦୟାକରି ଆପଏଣ୍ଟମେଣ୍ଟ ପାଇଁ କେବଳ ଗୋଟିଏ ଦିନ କୁହନ୍ତୁ (ଆଜି, କାଲି, କିମ୍ବା ସୋମବାରରୁ ଶନିବାର)।',
    bn: () => 'অনুগ্রহ করে অ্যাপয়েন্টমেন্টের জন্য শুধু একটি দিন বলুন (আজ, কাল, অথবা সোমবার থেকে শনিবার)।',
    hinglish: () => 'Kripya appointment ke liye sirf ek din batayein (aaj, kal, ya Monday se Saturday).',
  },
  'slot.err.sunday': {
    en: () => 'Routine outpatient OPD is closed on Sundays. Please pick Monday through Saturday.',
    hi: () => 'सामान्य OPD रविवार को बंद रहता है। कृपया सोमवार से शनिवार के बीच कोई दिन चुनें।',
    or: () => 'ସାଧାରଣ OPD ରବିବାର ବନ୍ଦ ଥାଏ। ଦୟାକରି ସୋମବାରରୁ ଶନିବାର ମଧ୍ୟରେ ଏକ ଦିନ ବାଛନ୍ତୁ।',
    bn: () => 'সাধারণ OPD রবিবার বন্ধ থাকে। অনুগ্রহ করে সোমবার থেকে শনিবারের মধ্যে একটি দিন বেছে নিন।',
    hinglish: () => 'Regular OPD Sunday ko band rehta hai. Kripya Monday se Saturday ke beech koi din chunein.',
  },
  'slot.err.past': {
    en: p => `${p.time} today has already passed. Please choose a later slot or another day.`,
    hi: p => `आज ${p.time} का समय बीत चुका है। कृपया बाद का कोई स्लॉट या दूसरा दिन चुनें।`,
    or: p => `ଆଜି ${p.time} ସମୟ ଗତ ହୋଇଯାଇଛି। ଦୟାକରି ପରବର୍ତ୍ତୀ ସ୍ଲଟ କିମ୍ବା ଅନ୍ୟ ଦିନ ବାଛନ୍ତୁ।`,
    bn: p => `আজ ${p.time} সময়টি পার হয়ে গেছে। অনুগ্রহ করে পরের কোনো স্লট বা অন্য দিন বেছে নিন।`,
    hinglish: p => `Aaj ${p.time} ka time nikal chuka hai. Kripya baad ka slot ya doosra din chunein.`,
  },
  // ---- doctors and their schedules -------------------------------------------------------------------------------
  'doctor.unknown': {
    en: p => `I could not find a doctor by that name. Our doctors are: ${list(p.doctors)}.`,
    hi: p => `इस नाम के कोई डॉक्टर नहीं मिले। हमारे डॉक्टर हैं: ${list(p.doctors)}।`,
    or: p => `ଏହି ନାମର କୌଣସି ଡାକ୍ତର ମିଳିଲେ ନାହିଁ। ଆମ ଡାକ୍ତରମାନେ ହେଲେ: ${list(p.doctors)}।`,
    bn: p => `এই নামের কোনো ডাক্তার পাওয়া যায়নি। আমাদের ডাক্তাররা হলেন: ${list(p.doctors)}।`,
    hinglish: p => `Is naam ke koi doctor nahi mile. Hamare doctors hain: ${list(p.doctors)}.`,
  },
  'doctor.choose': {
    en: p => `Which doctor would you like? Our doctors are: ${list(p.doctors)}.`,
    hi: p => `आप किस डॉक्टर से मिलना चाहेंगे? हमारे डॉक्टर हैं: ${list(p.doctors)}।`,
    or: p => `ଆପଣ କେଉଁ ଡାକ୍ତରଙ୍କୁ ଦେଖାଇବାକୁ ଚାହାଁନ୍ତି? ଆମ ଡାକ୍ତରମାନେ ହେଲେ: ${list(p.doctors)}।`,
    bn: p => `আপনি কোন ডাক্তারকে দেখাতে চান? আমাদের ডাক্তাররা হলেন: ${list(p.doctors)}।`,
    hinglish: p => `Aap kis doctor se milna chahenge? Hamare doctors hain: ${list(p.doctors)}.`,
  },
  'slot.err.doctor_day': {
    en: p => `${p.doctor} does not sit on that day. ${p.doctor} sits on: ${list(p.days)}.`,
    hi: p => `${p.doctor} उस दिन नहीं बैठते। ${p.doctor} इन दिनों बैठते हैं: ${list(p.days)}।`,
    or: p => `${p.doctor} ସେହି ଦିନ ବସନ୍ତି ନାହିଁ। ${p.doctor} ଏହି ଦିନଗୁଡ଼ିକରେ ବସନ୍ତି: ${list(p.days)}।`,
    bn: p => `${p.doctor} সেই দিন বসেন না। ${p.doctor} এই দিনগুলিতে বসেন: ${list(p.days)}।`,
    hinglish: p => `${p.doctor} us din nahi baithte. ${p.doctor} in dino baithte hain: ${list(p.days)}.`,
  },
  'slot.err.doctor_time': {
    en: p => `${p.doctor} does not sit at that time. Available times: ${list(p.times)}.`,
    hi: p => `${p.doctor} उस समय नहीं बैठते। उपलब्ध समय: ${list(p.times)}।`,
    or: p => `${p.doctor} ସେହି ସମୟରେ ବସନ୍ତି ନାହିଁ। ଉପଲବ୍ଧ ସମୟ: ${list(p.times)}।`,
    bn: p => `${p.doctor} সেই সময়ে বসেন না। উপলব্ধ সময়: ${list(p.times)}।`,
    hinglish: p => `${p.doctor} us time par nahi baithte. Available times: ${list(p.times)}.`,
  },
  'doctor.off_day': {
    en: p => `${p.doctor} does not sit on ${p.day}. ${p.doctor} sits on: ${list(p.days)}.`,
    hi: p => `${p.doctor} ${p.day} को नहीं बैठते। ${p.doctor} इन दिनों बैठते हैं: ${list(p.days)}।`,
    or: p => `${p.doctor} ${p.day}ରେ ବସନ୍ତି ନାହିଁ। ${p.doctor} ଏହି ଦିନଗୁଡ଼ିକରେ ବସନ୍ତି: ${list(p.days)}।`,
    bn: p => `${p.doctor} ${p.day} বসেন না। ${p.doctor} এই দিনগুলিতে বসেন: ${list(p.days)}।`,
    hinglish: p => `${p.doctor} ${p.day} ko nahi baithte. ${p.doctor} in dino baithte hain: ${list(p.days)}.`,
  },
  // ---- availability --------------------------------------------------------------------------------------------
  'slots.list': {
    en: p => `${p.doctor} has available slots${p.day ? ` on ${p.day}` : ''} at: ${list(p.slots)}.`,
    hi: p => `${p.doctor} के लिए${p.day ? ` ${p.day} को` : ''} उपलब्ध स्लॉट: ${list(p.slots)}।`,
    or: p => `${p.doctor}ଙ୍କ ପାଇଁ${p.day ? ` ${p.day}ରେ` : ''} ଉପଲବ୍ଧ ସ୍ଲଟ: ${list(p.slots)}।`,
    bn: p => `${p.doctor}-এর জন্য${p.day ? ` ${p.day}` : ''} উপলব্ধ স্লট: ${list(p.slots)}।`,
    hinglish: p => `${p.doctor} ke liye${p.day ? ` ${p.day} ko` : ''} available slots: ${list(p.slots)}.`,
  },
  'slots.none': {
    en: p => `${p.doctor} has no open slots${p.day ? ` on ${p.day}` : ' right now'}. Please ask for another day or another doctor.`,
    hi: p => `${p.doctor} के लिए${p.day ? ` ${p.day} को` : ' अभी'} कोई स्लॉट खाली नहीं है। कृपया दूसरा दिन या दूसरे डॉक्टर के बारे में पूछें।`,
    or: p => `${p.doctor}ଙ୍କ ପାଇଁ${p.day ? ` ${p.day}ରେ` : ' ବର୍ତ୍ତମାନ'} କୌଣସି ଖାଲି ସ୍ଲଟ ନାହିଁ। ଦୟାକରି ଅନ୍ୟ ଦିନ ବା ଅନ୍ୟ ଡାକ୍ତର ବିଷୟରେ ପଚାରନ୍ତୁ।`,
    bn: p => `${p.doctor}-এর জন্য${p.day ? ` ${p.day}` : ' এখন'} কোনো ফাঁকা স্লট নেই। অনুগ্রহ করে অন্য দিন বা অন্য ডাক্তারের কথা জিজ্ঞাসা করুন।`,
    hinglish: p => `${p.doctor} ke liye${p.day ? ` ${p.day} ko` : ' abhi'} koi slot khaali nahi hai. Kripya doosra din ya doosre doctor ke baare mein poochhein.`,
  },
  // ---- booking: conflicts (generated by the server while booking) ----------------------------------------------
  'booking.conflict': {
    en: p => `Sorry, ${p.slot} with ${p.doctor} is already booked. Open slots that day: ${list(p.remaining)}.`,
    hi: p => `क्षमा करें, ${p.doctor} के साथ ${p.slot} का समय पहले से बुक है। उस दिन खाली स्लॉट: ${list(p.remaining)}।`,
    or: p => `କ୍ଷମା କରନ୍ତୁ, ${p.doctor}ଙ୍କ ସହିତ ${p.slot} ସମୟ ପୂର୍ବରୁ ବୁକ୍ ହୋଇସାରିଛି। ସେହି ଦିନ ଖାଲି ସ୍ଲଟ: ${list(p.remaining)}।`,
    bn: p => `দুঃখিত, ${p.doctor}-এর সঙ্গে ${p.slot} সময়টি আগেই বুক হয়ে গেছে। সেই দিন ফাঁকা স্লট: ${list(p.remaining)}।`,
    hinglish: p => `Maaf kijiye, ${p.doctor} ke saath ${p.slot} ka time pehle se book hai. Us din khaali slots: ${list(p.remaining)}.`,
  },
  'booking.conflict_none': {
    en: p => `Sorry, ${p.slot} with ${p.doctor} is already booked and no open slots remain that day.`,
    hi: p => `क्षमा करें, ${p.doctor} के साथ ${p.slot} का समय पहले से बुक है और उस दिन कोई स्लॉट खाली नहीं है।`,
    or: p => `କ୍ଷମା କରନ୍ତୁ, ${p.doctor}ଙ୍କ ସହିତ ${p.slot} ସମୟ ପୂର୍ବରୁ ବୁକ୍ ହୋଇସାରିଛି ଏବଂ ସେହି ଦିନ ଆଉ କୌଣସି ଖାଲି ସ୍ଲଟ ନାହିଁ।`,
    bn: p => `দুঃখিত, ${p.doctor}-এর সঙ্গে ${p.slot} সময়টি আগেই বুক হয়ে গেছে এবং সেই দিন আর কোনো ফাঁকা স্লট নেই।`,
    hinglish: p => `Maaf kijiye, ${p.doctor} ke saath ${p.slot} ka time pehle se book hai aur us din koi slot khaali nahi hai.`,
  },
  'booking.conflict_race': {
    en: p => `Sorry, ${p.slot} with ${p.doctor} was just booked by another caller. Open slots that day: ${list(p.remaining)}.`,
    hi: p => `क्षमा करें, ${p.doctor} के साथ ${p.slot} का समय अभी किसी और ने बुक कर लिया। उस दिन खाली स्लॉट: ${list(p.remaining)}।`,
    or: p => `କ୍ଷମା କରନ୍ତୁ, ${p.doctor}ଙ୍କ ସହିତ ${p.slot} ସମୟ ଏବେ ଅନ୍ୟ ଜଣେ ବୁକ୍ କରିସାରିଲେ। ସେହି ଦିନ ଖାଲି ସ୍ଲଟ: ${list(p.remaining)}।`,
    bn: p => `দুঃখিত, ${p.doctor}-এর সঙ্গে ${p.slot} সময়টি এইমাত্র অন্য একজন বুক করেছেন। সেই দিন ফাঁকা স্লট: ${list(p.remaining)}।`,
    hinglish: p => `Maaf kijiye, ${p.doctor} ke saath ${p.slot} ka time abhi kisi aur ne book kar liya. Us din khaali slots: ${list(p.remaining)}.`,
  },
  // ---- logistics demo tools ------------------------------------------------------------------------------------
  'track.ask_id': {
    en: () => 'Please provide your order or tracking ID (e.g., ORD-98421) to check delivery status.',
    hi: () => 'ऑर्डर ट्रैक करने के लिए कृपया अपना ऑर्डर आईडी (जैसे ORD-98421) बताएं।',
    or: () => 'ଅର୍ଡର ଟ୍ରାକ୍ କରିବା ପାଇଁ ଦୟାକରି ଆପଣଙ୍କ ଅର୍ଡର ବା ଟ୍ରାକିଂ ନମ୍ବର (ଯେପରିକି ORD-98421) କୁହନ୍ତୁ।',
    bn: () => 'অর্ডার ট্র্যাক করতে অনুগ্রহ করে আপনার অর্ডার আইডি (যেমন ORD-98421) বলুন।',
    hinglish: () => 'Order track karne ke liye kripya apna order ID (jaise ORD-98421) batayein.',
  },
  'track.status': {
    en: p => `Order ${p.orderId} status: ${p.status} via ${p.courier}. Estimated delivery: ${p.eta}.`,
    hi: p => `ऑर्डर ${p.orderId} का स्टेटस: ${p.status} (${p.courier})। अपेक्षित डिलीवरी: ${p.eta}।`,
    or: p => `ଅର୍ଡର ${p.orderId} ର ଷ୍ଟାଟସ୍: ${p.status} (${p.courier})। ସମ୍ଭାବ୍ୟ ପହଞ୍ଚିବା ସମୟ: ${p.eta}।`,
    bn: p => `অর্ডার ${p.orderId}-এর স্ট্যাটাস: ${p.status} (${p.courier})। সম্ভাব্য ডেলিভারি: ${p.eta}।`,
    hinglish: p => `Order ${p.orderId} ka status: ${p.status} (${p.courier}). Expected delivery: ${p.eta}.`,
  },
  'track.not_found': {
    en: p => `Order ${p.orderId} was not found in our delivery records. Please verify the order number.`,
    hi: p => `हमारे सिस्टम में ऑर्डर संख्या ${p.orderId} नहीं मिली। कृपया अपनी रसीद से नंबर जांच कर पुनः बताएं।`,
    or: p => `ଆମ ରେକର୍ଡରେ ଅର୍ଡର ନମ୍ବର ${p.orderId} ମିଳିଲା ନାହିଁ। ଦୟାକରି ଆପଣଙ୍କ ସଠିକ୍ ଅର୍ଡର ନମ୍ବର ଯାଞ୍ଚ କରି ପୁନର୍ବାର କୁହନ୍ତୁ।`,
    bn: p => `আমাদের রেকর্ডে অর্ডার নম্বর ${p.orderId} পাওয়া যায়নি। অনুগ্রহ করে নম্বরটি যাচাই করে আবার বলুন।`,
    hinglish: p => `Hamare records mein order ${p.orderId} nahi mila. Kripya apni receipt se number check karke dobara batayein.`,
  },
  'reschedule.missing': {
    en: p => `Please provide your ${list(p.fields)} to reschedule.`,
    hi: p => `डिलीवरी की तारीख बदलने के लिए कृपया यह जानकारी बताएं: ${list(p.fields)}।`,
    or: p => `ଡେଲିଭରି ତାରିଖ ବଦଳାଇବା ପାଇଁ ଦୟାକରି ଏହି ସୂଚନା ଦିଅନ୍ତୁ: ${list(p.fields)}।`,
    bn: p => `ডেলিভারির তারিখ বদলাতে অনুগ্রহ করে এই তথ্য দিন: ${list(p.fields)}।`,
    hinglish: p => `Delivery ki date badalne ke liye kripya yeh jaankari batayein: ${list(p.fields)}.`,
  },
  'reschedule.confirm_prompt': {
    en: p => `Would you like to confirm rescheduling delivery for order ${p.orderId} to ${p.newDate}?`,
    hi: p => `क्या आप ऑर्डर ${p.orderId} की डिलीवरी ${p.newDate} पर करवाने की पुष्टि करना चाहते हैं?`,
    or: p => `ଆପଣ ଅର୍ଡର ${p.orderId} ର ଡେଲିଭରି ${p.newDate}କୁ ବଦଳାଇବାକୁ ନିଶ୍ଚିତ କରିବେ କି?`,
    bn: p => `আপনি কি অর্ডার ${p.orderId}-এর ডেলিভারি ${p.newDate}-এ করার বিষয়টি নিশ্চিত করবেন?`,
    hinglish: p => `Kya aap order ${p.orderId} ki delivery ${p.newDate} par karne ki confirmation dena chahte hain?`,
  },
  'reschedule.done': {
    en: p => `Delivery for ${p.orderId} has been rescheduled to ${p.newDate}.`,
    hi: p => `ऑर्डर ${p.orderId} की डिलीवरी ${p.newDate} के लिए बदल दी गई है।`,
    or: p => `ଅର୍ଡର ${p.orderId} ର ଡେଲିଭରି ${p.newDate}କୁ ବଦଳାଯାଇଛି।`,
    bn: p => `অর্ডার ${p.orderId}-এর ডেলিভারি ${p.newDate}-এ বদলানো হয়েছে।`,
    hinglish: p => `Order ${p.orderId} ki delivery ${p.newDate} ke liye badal di gayi hai.`,
  },
  // ---- coaching demo tools -------------------------------------------------------------------------------------
  'batch.info': {
    en: p => `New batch for ${p.exam} commences this Monday. Morning batch: 7:00 AM - 11:30 AM; Evening batch: 4:30 PM - 8:30 PM. Limited demo seats vacant.`,
    hi: p => `${p.exam} की नई बैच इस सोमवार से शुरू हो रही है। सुबह की बैच: 7:00 से 11:30; शाम की बैच: 4:30 से 8:30। डेमो सीटें सीमित हैं।`,
    or: p => `${p.exam} ର ନୂଆ ବ୍ୟାଚ୍ ଏହି ସୋମବାରରୁ ଆରମ୍ଭ ହେଉଛି। ସକାଳ ବ୍ୟାଚ୍: 7:00 ରୁ 11:30; ସନ୍ଧ୍ୟା ବ୍ୟାଚ୍: 4:30 ରୁ 8:30। ଡେମୋ ସିଟ୍ ସୀମିତ।`,
    bn: p => `${p.exam}-এর নতুন ব্যাচ এই সোমবার শুরু হচ্ছে। সকালের ব্যাচ: 7:00 থেকে 11:30; সন্ধ্যার ব্যাচ: 4:30 থেকে 8:30। ডেমো আসন সীমিত।`,
    hinglish: p => `${p.exam} ka naya batch is Monday se shuru ho raha hai. Morning batch: 7:00 se 11:30; evening batch: 4:30 se 8:30. Demo seats limited hain.`,
  },
  'cutoff.ask_rank': {
    en: () => 'Please provide your entrance rank or percentile score to check branch eligibility.',
    hi: () => 'ब्रांच की पात्रता जांचने के लिए कृपया अपनी प्रवेश परीक्षा की रैंक या परसेंटाइल बताएं।',
    or: () => 'ବ୍ରାଞ୍ଚ ଯୋଗ୍ୟତା ଯାଞ୍ଚ କରିବା ପାଇଁ ଦୟାକରି ଆପଣଙ୍କ ପ୍ରବେଶିକା ପରୀକ୍ଷାର ର୍‍ୟାଙ୍କ କିମ୍ବା ପର୍ସେଣ୍ଟାଇଲ୍ କୁହନ୍ତୁ।',
    bn: () => 'ব্রাঞ্চের যোগ্যতা যাচাই করতে অনুগ্রহ করে আপনার প্রবেশিকা পরীক্ষার র‍্যাঙ্ক বা পার্সেন্টাইল বলুন।',
    hinglish: () => 'Branch eligibility check karne ke liye kripya apni entrance exam ki rank ya percentile batayein.',
  },
  'cutoff.result': {
    en: p => `For Rank ${p.rank}, last year's cutoff for ${p.branch} was ${p.cutoff}. Eligibility: ${p.eligible ? 'Eligible for Round 1' : 'Check Round 2 or other branches'}.`,
    hi: p => `रैंक ${p.rank} के लिए ${p.branch} का पिछले साल का कटऑफ ${p.cutoff} था। पात्रता: ${p.eligible ? 'पहले राउंड के लिए पात्र' : 'दूसरे राउंड या अन्य ब्रांच देखें'}।`,
    or: p => `ର୍‍ୟାଙ୍କ ${p.rank} ପାଇଁ ${p.branch} ର ଗତ ବର୍ଷର କଟଅଫ୍ ${p.cutoff} ଥିଲା। ଯୋଗ୍ୟତା: ${p.eligible ? 'ପ୍ରଥମ ରାଉଣ୍ଡ ପାଇଁ ଯୋଗ୍ୟ' : 'ଦ୍ୱିତୀୟ ରାଉଣ୍ଡ କିମ୍ବା ଅନ୍ୟ ବ୍ରାଞ୍ଚ ଦେଖନ୍ତୁ'}।`,
    bn: p => `র‍্যাঙ্ক ${p.rank}-এর জন্য ${p.branch}-এর গত বছরের কাটঅফ ছিল ${p.cutoff}। যোগ্যতা: ${p.eligible ? 'প্রথম রাউন্ডের জন্য যোগ্য' : 'দ্বিতীয় রাউন্ড বা অন্য ব্রাঞ্চ দেখুন'}।`,
    hinglish: p => `Rank ${p.rank} ke liye ${p.branch} ka pichhle saal ka cutoff ${p.cutoff} tha. Eligibility: ${p.eligible ? 'Round 1 ke liye eligible' : 'Round 2 ya doosri branches check karein'}.`,
  },
  // ---- shared --------------------------------------------------------------------------------------------------
  'demo.tag': {
    en: () => ' (demo data, not connected to a real system)',
    hi: () => ' (डेमो डेटा, किसी वास्तविक सिस्टम से जुड़ा नहीं)',
    or: () => ' (ଡେମୋ ଡାଟା, କୌଣସି ପ୍ରକୃତ ସିଷ୍ଟମ ସହ ସଂଯୁକ୍ତ ନୁହେଁ)',
    bn: () => ' (ডেমো ডেটা, কোনো আসল সিস্টেমের সঙ্গে যুক্ত নয়)',
    hinglish: () => ' (demo data, kisi real system se connected nahi)',
  },
  'tool.not_connected': {
    en: () => 'I cannot check that right now because this service is not connected yet. I will connect you with our staff.',
    hi: () => 'यह सेवा अभी जुड़ी नहीं है, इसलिए मैं इसे अभी जांच नहीं सकता। मैं आपको हमारे स्टाफ से जोड़ता हूँ।',
    or: () => 'ଏହି ସେବା ଏପର୍ଯ୍ୟନ୍ତ ସଂଯୁକ୍ତ ହୋଇନାହିଁ, ତେଣୁ ମୁଁ ଏବେ ଏହା ଯାଞ୍ଚ କରିପାରିବି ନାହିଁ। ମୁଁ ଆପଣଙ୍କୁ ଆମ ଷ୍ଟାଫ୍ ସହ ସଂଯୋଗ କରାଇବି।',
    bn: () => 'এই পরিষেবাটি এখনও যুক্ত হয়নি, তাই আমি এখন এটি যাচাই করতে পারছি না। আমি আপনাকে আমাদের স্টাফের সঙ্গে যুক্ত করছি।',
    hinglish: () => 'Yeh service abhi connected nahi hai, isliye main ise abhi check nahi kar sakta. Main aapko hamare staff se connect karta hoon.',
  },
  // ---- knowledge-base answers and honest "I don't know" replies (offline pipeline) -----------------------------
  'kb.answer': {
    en: p => `According to our policy: ${p.excerpt}. Can I assist you with anything else?`,
    hi: p => `हमारे नियमों के अनुसार: ${p.excerpt}। क्या आप कुछ और जानना चाहते हैं?`,
    or: p => `ଆମ ନିୟମ ଓ ତଥ୍ୟ ଅନୁସାରେ: ${p.excerpt}। ଆଉ କିଛି ସୂଚନା ଦରକାର କି?`,
    bn: p => `আমাদের নিয়ম অনুযায়ী: ${p.excerpt}। আপনি কি আর কিছু জানতে চান?`,
    hinglish: p => `Hamari policy ke anusaar: ${p.excerpt}. Kya aap kuch aur jaanna chahte hain?`,
  },
  'fallback.clinic': {
    en: () => 'I apologize, but I do not have documented information on that topic in our records. Would you like to check doctor timings or connect with our reception staff?',
    hi: () => 'माफ़ कीजिए, इस विषय में मेरे पास सटीक जानकारी उपलब्ध नहीं है। क्या आप डॉक्टर के समय की जानकारी चाहते हैं या स्टाफ से संपर्क करना चाहेंगे?',
    or: () => 'ଦୟାକରି କ୍ଷମା କରିବେ, ଏହି ନିର୍ଦ୍ଦିଷ୍ଟ ବିଷୟରେ ମୋ ପାଖରେ ସଠିକ୍ ଡକ୍ୟୁମେଣ୍ଟ ତଥ୍ୟ ନାହିଁ। ଆପଣ କଣ ଡାକ୍ତରଙ୍କ ସମୟ ସମ୍ପର୍କରେ ପଚାରିବାକୁ ଚାହାଁନ୍ତି ନା ରିସେପ୍ସନିଷ୍ଟଙ୍କ ସହ କଥା ହେବେ?',
    bn: () => 'দুঃখিত, এই বিষয়ে আমার কাছে পর্যাপ্ত তথ্য নেই। আপনি কি ডাক্তারের সময়সূচি জানতে চান নাকি রিসেপশনে কথা বলবেন?',
    hinglish: () => 'Maaf kijiye, is vishay mein mere paas verified jaankari nahi hai. Kya aap doctor ke timings check karna chahte hain ya clinic staff se baat karna chahenge?',
  },
  'fallback.logistics': {
    en: () => 'I could not find matching records for that request. Please provide your tracking number or ask for human support.',
    hi: () => 'माफ़ कीजिए, इसका विवरण रिकॉर्ड में नहीं मिला। कृपया अपना ट्रैकिंग नंबर बताएं या सहायता अधिकारी से बात करें।',
    or: () => 'କ୍ଷମା କରିବେ, ମୁଁ ଏହା ଖୋଜି ପାରିଲି ନାହିଁ। ଦୟାକରି ଆପଣଙ୍କ ଟ୍ରାକିଂ ନମ୍ବର କୁହନ୍ତୁ କିମ୍ବା କଷ୍ଟମର କେୟାର ସହିତ ସଂଯୋଗ କରିବାକୁ କୁହନ୍ତୁ।',
    bn: () => 'দুঃখিত, তথ্য পাওয়া যায়নি। অনুগ্রহ করে আপনার ট্র্যাকিং নম্বর জানান অথবা সহায়তা কর্মীর সঙ্গে কথা বলুন।',
    hinglish: () => 'Maaf kijiye, mujhe iske records nahi mile. Kripya apna tracking ID batayein ya support desk se baat karne ko kahein.',
  },
  'fallback.coaching': {
    en: () => 'I do not have verified details on that in our academy records. Would you like to ask about JEE or NEET batch timings?',
    hi: () => 'माफ़ कीजिए, यह विवरण उपलब्ध नहीं है। क्या आप जेईई या नीट बैच के बारे में जानना चाहते हैं?',
    or: () => 'ଏହି ବିଷୟରେ ଆମ ପାଖରେ ସୂଚନା ନାହିଁ। ଆପଣ କଣ ଜେଇଇ ବା ନିଟ୍ ବ୍ୟାଚ୍ ତାରିଖ ଜାଣିବାକୁ ଚାହାଁନ୍ତି?',
    bn: () => 'এই তথ্যটি উপলব্ধ নেই। আপনি কি জেইই বা নিট ব্যাচের সময় সম্পর্কে জানতে চান?',
    hinglish: () => 'Mere paas iske verified details nahi hain. Kya aap JEE ya NEET batch ke timings ke baare mein poochhna chahte hain?',
  },
  'fallback.university': {
    en: () => 'I do not have documented data on that in our admissions guide. Would you like to check cutoff ranks or branch details?',
    hi: () => 'यह जानकारी हमारे दाखिला रिकॉर्ड में नहीं मिली। क्या आप कटऑफ या सीटों के बारे में पूछना चाहते हैं?',
    or: () => 'ଏହି ସୂଚନା ଆମ ଆଡମିଶନ ରେକର୍ଡରେ ନାହିଁ। ଆପଣ କଣ କଟଅଫ୍ ବା ବ୍ରାଞ୍ଚ ସିଟ୍ ବିଷୟରେ ଜାଣିବାକୁ ଚାହାଁନ୍ତି?',
    bn: () => 'এই তথ্যটি নথিতে পাওয়া যায়নি। আপনি কি কাটঅফ বা আসন সম্পর্কে জানতে চান?',
    hinglish: () => 'Mere paas iske records nahi hain. Kya aap entrance cutoff ya branch seats ke baare mein check karna chahte hain?',
  },
  'fallback.custom': {
    en: () => 'I do not have documented information on that topic. Would you like me to request a human staff transfer?',
    hi: () => 'मेरे पास इस बारे में जानकारी नहीं है। क्या मैं आपकी बात हमारे अधिकारी से करा दूँ?',
    or: () => 'ମୋ ପାଖରେ ଏହି ସୂଚନା ଉପଲବ୍ଧ ନାହିଁ। ମୁଁ ଆମ ଅଧିକାରୀଙ୍କ ସହିତ ସଂଯୋଗ କରିଦେବି କି?',
    bn: () => 'এই তথ্য আমার কাছে নেই। আমি কি কোনো কর্মকর্তার সঙ্গে যোগাযোগ করিয়ে দেব?',
    hinglish: () => 'Mere paas is baare mein jaankari nahi hai. Kya main aapki baat hamare officer se karwa doon?',
  },
} satisfies Record<string, Entry>;

export type MessageId = keyof typeof CATALOG;
export const MESSAGE_IDS = Object.keys(CATALOG) as MessageId[];
export const SUPPORTED_LANGUAGES: readonly SupportedLanguage[] = ['en', 'hi', 'or', 'bn', 'hinglish'];

/** Look up a message in the caller's language (falls back to English only for an unknown language code). */
export function t(id: MessageId, lang: SupportedLanguage, params: Params = {}): string {
  const entry = CATALOG[id] as Entry;
  return (entry[lang] ?? entry.en)(params);
}

/** Localised explanation for a slot that `resolveClinicSlot` rejected. */
export function slotErrorMessage(slot: ResolvedClinicSlot, lang: SupportedLanguage, extra: { doctor?: string } = {}): string {
  switch (slot.code) {
    case 'empty':
      return t('slot.err.empty', lang);
    case 'offered_times':
      return t('slot.err.offered_times', lang, slot.params);
    case 'unknown_words':
      return t('slot.err.unknown_words', lang, slot.params);
    case 'multiple_days':
      return t('slot.err.multiple_days', lang);
    case 'sunday':
      return t('slot.err.sunday', lang);
    case 'past':
      return t('slot.err.past', lang, slot.params);
    case 'doctor_day':
      return t('slot.err.doctor_day', lang, { doctor: extra.doctor ?? '', days: weekdayNames(slot.params?.days ?? [], lang) });
    case 'doctor_time':
      return t('slot.err.doctor_time', lang, { doctor: extra.doctor ?? '', times: slot.params?.times });
    default:
      return slot.reason || t('slot.err.empty', lang);
  }
}
