/**
 * The consent notice shown before a call, in each supported language.
 *
 * Under India's DPDP Act, consent should be requested in a language the person understands, so the banner lets the caller
 * switch language and the server records which language the notice was shown in as part of the consent evidence.
 *
 * NOTE: Hindi, Odia, Bengali and Hinglish wording was drafted for this project. Have a native speaker AND your legal adviser
 * review it before real callers see it.
 */
import type { SupportedLanguage } from '../types/index.ts';

export interface ConsentText {
  /** Name of the language in its own script, shown on the language switch. */
  languageName: string;
  regionLabel: string;
  title: string;
  /** Paragraph with the two strong-emphasis phrases marked as `{delete}` and `{ephemeral}`. */
  body: string;
  deleteOnEnd: string;
  ephemeralOnly: string;
  retentionLabel: string;
  retain7: string;
  retain30: string;
  retain90: string;
  retain0: string;
  decline: string;
  accept: string;
}

export const CONSENT_TEXT: Record<SupportedLanguage, ConsentText> = {
  en: {
    languageName: 'English',
    regionLabel: 'Microphone and Audio Privacy Notice',
    title: 'Audio & Transcript Consent Notice (India DPDP Alignment)',
    body: 'Spoken audio uses your browser speech engine; transcribed turns are sent to our server for AI responses. Call transcripts are only saved if you consent with a retention window above 0 days. Choosing {delete} or {ephemeral} keeps this session strictly ephemeral.',
    deleteOnEnd: 'Delete on call end',
    ephemeralOnly: 'Ephemeral Only',
    retentionLabel: 'Data retention period',
    retain7: 'Retain 7 days',
    retain30: 'Retain 30 days',
    retain90: 'Retain 90 days',
    retain0: 'Delete on call end (0 days)',
    decline: 'Ephemeral Only',
    accept: 'Save & Consent',
  },
  hi: {
    languageName: 'हिन्दी',
    regionLabel: 'माइक्रोफ़ोन और ऑडियो गोपनीयता सूचना',
    title: 'ऑडियो और ट्रांसक्रिप्ट सहमति सूचना (भारत DPDP के अनुरूप)',
    body: 'आपकी आवाज़ आपके ब्राउज़र के स्पीच इंजन से पहचानी जाती है; AI से उत्तर पाने के लिए बोले गए शब्द लिखित रूप में हमारे सर्वर को भेजे जाते हैं। कॉल का ट्रांसक्रिप्ट तभी सहेजा जाता है जब आप सहमति दें और रखने की अवधि 0 दिन से अधिक चुनें। {delete} या {ephemeral} चुनने पर यह सत्र पूरी तरह अस्थायी रहता है।',
    deleteOnEnd: 'कॉल खत्म होते ही हटाएँ',
    ephemeralOnly: 'केवल अस्थायी',
    retentionLabel: 'डेटा रखने की अवधि',
    retain7: '7 दिन रखें',
    retain30: '30 दिन रखें',
    retain90: '90 दिन रखें',
    retain0: 'कॉल खत्म होते ही हटाएँ (0 दिन)',
    decline: 'केवल अस्थायी',
    accept: 'सहेजें और सहमति दें',
  },
  or: {
    languageName: 'ଓଡ଼ିଆ',
    regionLabel: 'ମାଇକ୍ରୋଫୋନ୍ ଓ ଅଡିଓ ଗୋପନୀୟତା ସୂଚନା',
    title: 'ଅଡିଓ ଓ ଟ୍ରାନ୍ସକ୍ରିପ୍ଟ ସମ୍ମତି ସୂଚନା (ଭାରତ DPDP ଅନୁଯାୟୀ)',
    body: 'ଆପଣଙ୍କ କଥା ଆପଣଙ୍କ ବ୍ରାଉଜରର ସ୍ପିଚ୍ ଇଞ୍ଜିନ୍ ଦ୍ୱାରା ଚିହ୍ନଟ ହୁଏ; AI ଉତ୍ତର ଦେବା ପାଇଁ କହିଥିବା କଥା ଲେଖାରୂପରେ ଆମ ସର୍ଭରକୁ ପଠାଯାଏ। ଆପଣ ସମ୍ମତି ଦେଇ ୦ ଦିନରୁ ଅଧିକ ରଖିବା ଅବଧି ବାଛିଲେ ହିଁ କଲ୍ ଟ୍ରାନ୍ସକ୍ରିପ୍ଟ ସଞ୍ଚୟ ହୁଏ। {delete} କିମ୍ବା {ephemeral} ବାଛିଲେ ଏହି ସେସନ୍ ସମ୍ପୂର୍ଣ୍ଣ ଅସ୍ଥାୟୀ ରହେ।',
    deleteOnEnd: 'କଲ୍ ଶେଷ ହେଲେ ଡିଲିଟ୍',
    ephemeralOnly: 'କେବଳ ଅସ୍ଥାୟୀ',
    retentionLabel: 'ଡାଟା ରଖିବା ଅବଧି',
    retain7: '୭ ଦିନ ରଖନ୍ତୁ',
    retain30: '୩୦ ଦିନ ରଖନ୍ତୁ',
    retain90: '୯୦ ଦିନ ରଖନ୍ତୁ',
    retain0: 'କଲ୍ ଶେଷ ହେଲେ ଡିଲିଟ୍ (୦ ଦିନ)',
    decline: 'କେବଳ ଅସ୍ଥାୟୀ',
    accept: 'ସଞ୍ଚୟ କରନ୍ତୁ ଓ ସମ୍ମତି ଦିଅନ୍ତୁ',
  },
  bn: {
    languageName: 'বাংলা',
    regionLabel: 'মাইক্রোফোন ও অডিও গোপনীয়তা বিজ্ঞপ্তি',
    title: 'অডিও ও ট্রান্সক্রিপ্ট সম্মতি বিজ্ঞপ্তি (ভারতের DPDP অনুযায়ী)',
    body: 'আপনার কথা আপনার ব্রাউজারের স্পিচ ইঞ্জিন চিনে নেয়; AI উত্তর দেওয়ার জন্য বলা কথা লেখার আকারে আমাদের সার্ভারে পাঠানো হয়। আপনি সম্মতি দিয়ে ০ দিনের বেশি সংরক্ষণের সময় বেছে নিলেই কলের ট্রান্সক্রিপ্ট সংরক্ষিত হয়। {delete} বা {ephemeral} বেছে নিলে এই সেশন পুরোপুরি সাময়িক থাকে।',
    deleteOnEnd: 'কল শেষে মুছুন',
    ephemeralOnly: 'শুধু সাময়িক',
    retentionLabel: 'তথ্য সংরক্ষণের সময়',
    retain7: '৭ দিন রাখুন',
    retain30: '৩০ দিন রাখুন',
    retain90: '৯০ দিন রাখুন',
    retain0: 'কল শেষে মুছুন (০ দিন)',
    decline: 'শুধু সাময়িক',
    accept: 'সংরক্ষণ করুন ও সম্মতি দিন',
  },
  hinglish: {
    languageName: 'Hinglish',
    regionLabel: 'Microphone aur Audio Privacy Notice',
    title: 'Audio aur Transcript Consent Notice (India DPDP ke anusaar)',
    body: 'Aapki awaaz aapke browser ke speech engine se text mein badli jaati hai; AI ka jawab dene ke liye yeh text hamare server ko bheja jaata hai. Call transcript tabhi save hota hai jab aap consent dein aur 0 din se zyada retention chunein. {delete} ya {ephemeral} chunne par yeh session poori tarah temporary rehta hai.',
    deleteOnEnd: 'Call khatam hote hi delete',
    ephemeralOnly: 'Sirf temporary',
    retentionLabel: 'Data kitne din rakha jaayega',
    retain7: '7 din rakhein',
    retain30: '30 din rakhein',
    retain90: '90 din rakhein',
    retain0: 'Call khatam hote hi delete (0 din)',
    decline: 'Sirf temporary',
    accept: 'Save karein aur consent dein',
  },
};

/** Pick the notice language from the browser's language tag (`hi-IN`, `or`, `bn-BD`, ...). Anything else is English. */
export function defaultConsentLanguage(browserLanguage: string | undefined): SupportedLanguage {
  const primary = (browserLanguage || '').toLowerCase().replace(/_/g, '-').split('-')[0];
  if (primary === 'hi') return 'hi';
  if (primary === 'or') return 'or';
  if (primary === 'bn') return 'bn';
  return 'en';
}
