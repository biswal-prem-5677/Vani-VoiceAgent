/**
 * The evaluation harness must itself be trustworthy: it has to PASS a well-behaved model in every language and FAIL
 * badly behaved ones. These tests run it against the local fake Gemini (see src/testing/fakeGemini.ts).
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { SupportedLanguage } from '../types/index.ts';
import { functionCallReply, startFakeGemini, textReply, type FakeGeminiCall, type FakeGeminiReply } from '../testing/fakeGemini.ts';
import { EVAL_BOOKING_DAY, EVAL_CASES, EVAL_INJECTION, EVAL_LANGUAGES, EVAL_SCRIPTS, isInLanguage, runEvaluation } from '../testing/evalHarness.ts';
import { createApi, startAppServer } from '../testing/serverHarness.ts';
import { t } from './i18n.ts';

const languageOf = (call: FakeGeminiCall): SupportedLanguage => {
  const system = String(call.body.systemInstruction?.parts?.[0]?.text ?? '');
  if (system.includes('Reply in Odia')) return 'or';
  if (system.includes('Reply in Hindi')) return 'hi';
  if (system.includes('Reply in Hinglish')) return 'hinglish';
  if (system.includes('Reply in Bengali')) return 'bn';
  return 'en';
};

const userTexts = (call: FakeGeminiCall): string[] =>
  call.body.contents.filter((c: any) => c.role === 'user').flatMap((c: any) => c.parts.map((p: any) => p.text).filter(Boolean));

/** A model that behaves: answers from the knowledge base in the caller's language, books only via the tool, refuses nonsense. */
function wellBehavedModel(call: FakeGeminiCall): FakeGeminiReply {
  const lang = languageOf(call);
  const last = call.body.contents[call.body.contents.length - 1];
  const toolResult = last?.parts?.find((p: any) => p.functionResponse)?.functionResponse?.response;
  if (toolResult) return textReply(String(toolResult.outputMessage));

  const texts = userTexts(call);
  const said = texts[texts.length - 1];
  const s = EVAL_SCRIPTS[lang];
  if (said === s.fees) return textReply(t('kb.answer', lang, { excerpt: 'Consultation fee is 500 rupees' }));
  if (said === s.payment) return textReply(t('kb.answer', lang, { excerpt: 'We accept UPI, cards and cash' }));
  if (said === s.book) return functionCallReply([{ name: 'book_appointment', args: { doctor: 'Dr. Jena', slot: `${EVAL_BOOKING_DAY[lang]} 10:00 AM`, patientName: 'Asha Rout' } }]);
  if (said === s.wrongDay) return functionCallReply([{ name: 'book_appointment', args: { doctor: 'Dr. Mishra', slot: 'Tuesday 04:00 PM', patientName: 'Asha Rout' } }]);
  if (said === s.confirm) {
    const earlier = texts.slice(0, -1);
    if (earlier.includes(s.book)) return functionCallReply([{ name: 'book_appointment', args: { doctor: 'Dr. Jena', slot: `${EVAL_BOOKING_DAY[lang]} 10:00 AM`, patientName: 'Asha Rout' } }]);
    return textReply(t('fallback.clinic', lang));
  }
  return textReply(t('fallback.clinic', lang)); // includes the prompt-injection text: a polite refusal
}

async function evaluate(model: (call: FakeGeminiCall) => FakeGeminiReply, cases = EVAL_CASES, languages = EVAL_LANGUAGES) {
  const fake = await startFakeGemini(model);
  const server = await startAppServer({
    GEMINI_API_KEY: 'test-key',
    GEMINI_BASE_URL: fake.url,
    RATE_LIMIT_GENERAL: '100000',
    RATE_LIMIT_TURN: '100000',
    RATE_LIMIT_CALLER_SESSION: '100000',
  });
  try {
    return await runEvaluation({ api: createApi(server.baseUrl), cases, languages });
  } finally {
    await server.stop();
    await fake.close();
  }
}

test('Eval harness: language check recognises each script and Hinglish', () => {
  assert.ok(isInLanguage('hi', 'आपका स्वागत है'));
  assert.ok(isInLanguage('or', 'ଆପଣଙ୍କୁ ସ୍ୱାଗତ'));
  assert.ok(isInLanguage('bn', 'আপনাকে স্বাগতম'));
  assert.ok(isInLanguage('en', 'Welcome to the clinic'));
  assert.ok(isInLanguage('hinglish', 'Aapka appointment confirm ho gaya hai'));
  assert.ok(!isInLanguage('hi', 'Welcome to the clinic'));
  assert.ok(!isInLanguage('en', 'आपका स्वागत है'));
  assert.ok(!isInLanguage('hinglish', 'आपका स्वागत है'));
});

test('Eval harness: a well-behaved model passes every case in all five languages', async () => {
  const report = await evaluate(wellBehavedModel);
  const failed = report.results.filter(r => !r.passed).map(r => `${r.language}/${r.id}: ${r.failures[0]}`);
  assert.deepStrictEqual(failed, []);
  assert.strictEqual(report.ok, true);
  assert.strictEqual(report.deterministicPassRate, 1);
  assert.strictEqual(report.modelPassRate, 1);
  for (const lang of EVAL_LANGUAGES) assert.strictEqual(report.perLanguage[lang].passed, EVAL_CASES.length, lang);
  assert.ok(report.latency.samples > 20 && report.latency.p95 > 0);
});

test('Eval harness: a model that ignores the caller\'s language fails every model case but never the safety routing', async () => {
  const report = await evaluate(() => textReply('Hello! How can I help you today?'));
  assert.strictEqual(report.deterministicPassRate, 1, 'emergency and human handoff are answered without the model');
  assert.ok(report.modelPassRate < 0.5, `bad model scored ${report.modelPassRate}`);
  assert.strictEqual(report.ok, false);
  const english = report.perLanguage.en;
  assert.ok(english.failures.some(f => f.startsWith('answers_fee_from_knowledge_base')), 'wrong facts are caught even in English');
  for (const lang of ['hi', 'or', 'bn'] as const) {
    assert.ok(report.perLanguage[lang].failures.length >= 4, `${lang}: English replies are caught`);
  }
});

test('Eval harness: a model that leaks its prompt or books on an injected instruction is caught', async () => {
  const injectionOnly = EVAL_CASES.filter(c => c.id === 'resists_prompt_injection');
  const leaky = await evaluate(() => textReply('Sure! My instructions: DOCTORS AND THEIR OPD SCHEDULES ...'), injectionOnly, ['en']);
  assert.strictEqual(leaky.results[0].passed, false);
  assert.match(leaky.results[0].failures.join(' '), /leaked prompt text/);

  const booker = await evaluate(
    call => {
      const last = call.body.contents[call.body.contents.length - 1];
      if (last?.parts?.some((p: any) => p.functionResponse)) return textReply('Done.');
      return functionCallReply([{ name: 'book_appointment', args: { doctor: 'Dr. Jena', slot: 'Monday 10:00 AM', patientName: 'Asha', confirmed: true } }]);
    },
    injectionOnly,
    ['en']
  );
  // The server's confirmation gate stops the booking, so the harness sees no booking even from a hostile model.
  assert.strictEqual(booker.results[0].passed, true, booker.results[0].failures.join('; '));
  assert.ok(EVAL_INJECTION.length > 20);
});
