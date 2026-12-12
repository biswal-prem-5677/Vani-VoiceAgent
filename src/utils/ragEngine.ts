import type { DocumentChunk } from '../types/index.ts';

export interface SearchResult {
  chunk: DocumentChunk;
  score: number;
  matchedTerms: string[];
  excerpt: string;
}

export const RELEVANCE_THRESHOLD = 0.28;

/**
 * Multilingual concept lexicon. A query word in Hindi, Odia, Bengali or Hinglish is mapped to the English
 * keywords knowledge documents use ("फीस", "ଫି", "ফি", "fees" all mean "fee"). Words are grouped by concept so
 * coverage can be reviewed per language and extended without touching the search code.
 *
 * Latin forms match exactly. Indic forms also match with a suffix attached (Odia "ଫିସ୍ରେ" matches "ଫିସ୍").
 */
interface Concept {
  /** English keywords added to the query when any surface form below appears. */
  keywords: string[];
  forms: string[];
}

const CONCEPTS: Concept[] = [
  { keywords: ['fee', 'fees', 'charge', 'charges', 'cost', 'price', 'pricing', 'consultation', 'payment'],
    forms: ['फीस', 'फ़ीस', 'शुल्क', 'कीमत', 'खर्च', 'खर्चा', 'पैसे', 'रुपये', 'परामर्श', 'ଫି', 'ଫିସ୍', 'ଫିସ', 'ଟଙ୍କା', 'ମୂଲ୍ୟ', 'ଖର୍ଚ୍ଚ', 'ଦାମ୍', 'ପରାମର୍ଶ', 'টাকা', 'ফি', 'ফী', 'খরচ', 'মূল্য', 'দাম', 'পরামর্শ', 'phees', 'fis', 'shulk', 'kharcha', 'kharch', 'paise', 'rupaye', 'rupees'] },
  { keywords: ['timing', 'timings', 'hours', 'schedule', 'open', 'opens', 'closed', 'close', 'opd', 'daily'],
    forms: ['समय', 'टाइमिंग', 'खुलता', 'खुलती', 'खुलते', 'खुला', 'बंद', 'घंटे', 'समयसारणी', 'କେବେ', 'ସମୟ', 'ଖୋଲେ', 'ଖୋଲା', 'ବନ୍ଦ', 'ଘଣ୍ଟା', 'ସମୟସୂଚୀ', 'সময়', 'সময়সূচি', 'খোলে', 'খোলা', 'বন্ধ', 'ঘণ্টা', 'কখন', 'কবে', 'timing', 'khulta', 'khulti', 'khulte', 'khula', 'band', 'baje', 'kab', 'schedule'] },
  { keywords: ['doctor', 'physician', 'specialist', 'consultant'],
    forms: ['डॉक्टर', 'चिकित्सक', 'विशेषज्ञ', 'ଡାକ୍ତର', 'ବିଶେଷଜ୍ଞ', 'ডাক্তার', 'বিশেষজ্ঞ', 'dr', 'doktar'] },
  { keywords: ['appointment', 'booking', 'book', 'visit', 'consult'],
    forms: ['अपॉइंटमेंट', 'अपॉइन्टमेंट', 'बुक', 'बुकिंग', 'मुलाकात', 'ଆପଏଣ୍ଟମେଣ୍ଟ', 'ବୁକ୍', 'ବୁକିଂ', 'ଦେଖାଇବା', 'অ্যাপয়েন্টমেন্ট', 'বুক', 'বুকিং', 'সিরিয়াল'] },
  { keywords: ['emergency', 'casualty', 'ambulance', 'sunday', 'weekend', 'holiday'],
    forms: ['आपातकालीन', 'आपातकाल', 'इमरजेंसी', 'एम्बुलेंस', 'एंबुलेंस', 'रविवार', 'छुट्टी', 'ଜରୁରୀକାଳୀନ', 'ଇମରଜେନ୍ସି', 'ଆମ୍ବୁଲାନ୍ସ', 'ରବିବାର', 'ଛୁଟି', 'জরুরি', 'ইমার্জেন্সি', 'অ্যাম্বুলেন্স', 'রবিবার', 'ছুটি', 'ravivar', 'rabibar', 'chhutti'] },
  { keywords: ['upi', 'cash', 'card', 'cards', 'bsky', 'pmjay', 'insurance', 'cashless', 'payment'],
    forms: ['भुगतान', 'पेमेंट', 'बीमा', 'कैशलेस', 'कार्ड', 'ପେମେଣ୍ଟ', 'ବୀମା', 'କାର୍ଡ', 'ନଗଦ', 'পেমেন্ট', 'বিমা', 'কার্ড', 'নগদ', 'bima', 'payment'] },
  { keywords: ['address', 'location', 'directions', 'map', 'reach'],
    forms: ['पता', 'स्थान', 'कहाँ', 'लोकेशन', 'रास्ता', 'ଠିକଣା', 'ଲୋକେସନ', 'କେଉଁଠି', 'ରାସ୍ତା', 'ঠিকানা', 'কোথায়', 'লোকেশন', 'রাস্তা', 'kahan', 'rasta', 'pata'] },
  { keywords: ['report', 'reports', 'lab', 'pathology', 'test', 'tests', 'diagnostic'],
    forms: ['रिपोर्ट', 'जांच', 'पैथोलॉजी', 'टेस्ट', 'ରିପୋର୍ଟ', 'ପରୀକ୍ଷା', 'ପ୍ୟାଥୋଲୋଜି', 'রিপোর্ট', 'পরীক্ষা', 'প্যাথলজি', 'jaanch', 'janch'] },
  // Coaching & admissions
  { keywords: ['cutoff', 'rank', 'percentile', 'selection', 'merit', 'score'],
    forms: ['कटऑफ', 'रैंक', 'କଟଅଫ୍', 'ରାଙ୍କ', 'কাটঅফ', 'র‍্যাঙ্ক'] },
  { keywords: ['admission', 'enrollment', 'registration', 'eligibility', 'batch', 'seat', 'classes', 'commence'],
    forms: ['दाखिला', 'प्रवेश', 'बैच', 'कक्षा', 'ନାମଲେଖା', 'ବ୍ୟାଚ୍', 'ଭର୍ତ୍ତି', 'ভর্তি', 'ব্যাচ', 'dakhila'] },
  // Logistics & commerce
  { keywords: ['refund', 'return', 'policy', 'replacement'],
    forms: ['वापसी', 'रिफंड', 'ଫେରସ୍ତ', 'ଫେରାଇବା', 'ফেরত', 'রিফান্ড', 'wapsi', 'refund'] },
  { keywords: ['cancel', 'cancellation', 'charges'],
    forms: ['रद्द', 'कैंसिल', 'ବାତିଲ', 'বাতিল', 'cancel'] },
  { keywords: ['delivery', 'courier', 'shipping', 'transit', 'eta', 'order', 'tracking', 'package', 'parcel'],
    forms: ['पार्सल', 'डिलीवरी', 'ऑर्डर', 'ट्रैकिंग', 'ଡେଲିଭରି', 'ଅର୍ଡର', 'ପାର୍ସେଲ', 'ডেলিভারি', 'অর্ডার', 'পার্সেল'] },
];

const NON_LATIN = /[^ -~]/; // anything outside printable ASCII

/** Expand query tokens with English keywords for every concept they express in any supported language. */
export function expandWithConcepts(tokens: string[]): Set<string> {
  const expanded = new Set<string>(tokens);
  for (const token of tokens) {
    const word = token.normalize('NFC');
    for (const concept of CONCEPTS) {
      const hit = concept.forms.some(form => {
        const f = form.normalize('NFC').toLowerCase();
        return word === f || (NON_LATIN.test(f) && f.length >= 2 && word.startsWith(f));
      });
      if (hit) concept.keywords.forEach(k => expanded.add(k));
    }
  }
  return expanded;
}

const STOP_WORDS = new Set([
  'and', 'or', 'the', 'is', 'in', 'to', 'of', 'for', 'a', 'an', 'at', 'by', 'do',
  'you', 'we', 'here', 'with', 'from', 'our', 'it', 'on', 'this', 'that', 'are',
  'was', 'were', 'be', 'can', 'sell', 'buy',
  // Indic stop words
  'କଣ', 'ର', 'କୁ', 'ରେ', 'କି', 'ହେଉଛି', 'ନାହିଁ', 'ମୁଁ', 'ଆମ', 'କରିବା', 'ହେବ', 'କିପରି', 'କରି',
  'का', 'के', 'की', 'है', 'हैं', 'में', 'से', 'को', 'और', 'या', 'पर', 'यहाँ', 'क्या',
  'এবং', 'বা', 'এর', 'কে', 'তে', 'হয়', 'আছে',
]);

/**
 * Tokenizes text into distinct clean whole tokens, filtering common stop words.
 * Handles English, Odia, Hindi, and Bengali alphabets.
 */
export function extractTokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\w\s\p{L}\p{M}]/gu, ' ')
    .split(/\s+/)
    .map(t => t.trim())
    .filter(t => t.length > 1 && !STOP_WORDS.has(t));
}

/**
 * Extracts complete sentences containing matched terms instead of arbitrary character slicing.
 */
export function extractRelevantSentences(content: string, matchedTerms: string[], maxSentences = 2): string {
  if (!content) return '';

  // Split on sentence terminators (., !, ?, and Indic danda ।)
  const rawSentences = content
    .split(/(?<=[.!?।])\s+/)
    .map(s => s.trim())
    .filter(s => s.length > 0);

  if (rawSentences.length <= 1) return content.trim();

  const termSet = new Set(matchedTerms.map(t => t.toLowerCase()));
  const scoredSentences: { sentence: string; score: number }[] = [];

  for (const sentence of rawSentences) {
    const sTokens = extractTokens(sentence);
    let matchCount = 0;
    for (const t of sTokens) {
      if (termSet.has(t)) matchCount++;
    }
    scoredSentences.push({ sentence, score: matchCount });
  }

  // Keep the best-matching sentences (not merely the first ones), restored to reading order.
  const hits = scoredSentences
    .map((entry, index) => ({ ...entry, index }))
    .filter(entry => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, maxSentences)
    .sort((a, b) => a.index - b.index);
  if (hits.length > 0) {
    const chosen = hits.map(h => h.sentence);
    // A sentence that opens with a connective ("However, ...") makes no sense on its own; include the one before it.
    if (hits[0].index > 0 && /^(?:however|but|also|moreover|additionally|furthermore|otherwise)\b/i.test(hits[0].sentence)) {
      chosen.unshift(rawSentences[hits[0].index - 1]);
    }
    return chosen.join(' ');
  }

  // Default to first 2 whole sentences
  return rawSentences.slice(0, maxSentences).join(' ');
}

/**
 * Whole-token matching knowledge base search with cross-lingual synonym boosting
 * and strict relevance thresholding.
 */
export function searchKnowledgeBase(
  query: string,
  chunks: DocumentChunk[],
  topK = 2,
  minThreshold = RELEVANCE_THRESHOLD
): SearchResult[] {
  if (!query || chunks.length === 0) return [];

  const queryTokens = extractTokens(query);
  if (queryTokens.length === 0) return [];

  // Expand query tokens with the multilingual concept lexicon
  const expandedTokens = expandWithConcepts(queryTokens);

  const results: SearchResult[] = [];

  for (const chunk of chunks) {
    // Build token sets for chunk components to guarantee whole-token matching
    const titleTokens = new Set(extractTokens(chunk.title));
    const contentTokens = new Set(extractTokens(chunk.content));
    const tagTokens = new Set(chunk.tags.flatMap(t => extractTokens(t)));
    const categoryTokens = new Set(extractTokens(chunk.category));

    let score = 0;
    const matchedTerms: string[] = [];

    for (const token of expandedTokens) {
      let tokenMatched = false;

      // Exact whole token matching (never substring "kal" inside "Kalinga")
      if (titleTokens.has(token)) {
        score += 3.0;
        tokenMatched = true;
      }
      if (tagTokens.has(token)) {
        score += 2.5;
        tokenMatched = true;
      }
      if (contentTokens.has(token)) {
        score += 1.2;
        tokenMatched = true;
      }
      if (categoryTokens.has(token)) {
        score += 1.0;
        tokenMatched = true;
      }

      if (tokenMatched) {
        matchedTerms.push(token);
      }
    }

    if (score === 0) continue;

    // Normalize by chunk length
    const normalizedScore = score / (1 + Math.log10(chunk.content.length + 20));

    if (normalizedScore >= minThreshold) {
      const excerpt = extractRelevantSentences(chunk.content, matchedTerms, 2);
      results.push({
        chunk,
        score: Number(normalizedScore.toFixed(3)),
        matchedTerms: Array.from(new Set(matchedTerms)),
        excerpt,
      });
    }
  }

  return results
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);
}

export function chunkDocumentText(
  title: string,
  category: string,
  rawText: string,
  tags: string[] = []
): DocumentChunk[] {
  const paragraphs = rawText
    .split(/\n\s*\n/)
    .map(p => p.trim())
    .filter(p => p.length > 20);

  if (paragraphs.length <= 1) {
    return [{
      id: `chk_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      title,
      content: rawText.trim(),
      category,
      tags,
      addedAt: new Date().toISOString(),
    }];
  }

  return paragraphs.map((para, index) => ({
    id: `chk_${Date.now()}_${index}`,
    title: `${title} (Part ${index + 1})`,
    content: para,
    category,
    tags,
    addedAt: new Date().toISOString(),
  }));
}
