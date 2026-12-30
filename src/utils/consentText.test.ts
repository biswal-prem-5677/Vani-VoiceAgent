import assert from 'node:assert/strict';
import test from 'node:test';
import type { SupportedLanguage } from '../types/index.ts';
import { CONSENT_TEXT, defaultConsentLanguage } from './consentText.ts';
import { bootstrapAdmin, createApi, startAppServer } from '../testing/serverHarness.ts';
import { DatabaseSync } from 'node:sqlite';

const LANGS: SupportedLanguage[] = ['en', 'hi', 'or', 'bn', 'hinglish'];
const SCRIPT: Record<SupportedLanguage, RegExp | null> = {
  en: null, hinglish: null, hi: /[\u0900-\u0963\u0966-\u097F]/, or: /[\u0B00-\u0B7F]/, bn: /[\u0980-\u09FF]/,
};

test('Consent notice: every field exists in all five languages, in the right script, and the body names both safe choices', () => {
  const english = CONSENT_TEXT.en;
  for (const lang of LANGS) {
    const text = CONSENT_TEXT[lang];
    for (const key of Object.keys(english) as (keyof typeof english)[]) {
      assert.ok(text[key] && text[key].trim().length > 0, `${lang}.${key} is empty`);
      if (lang !== 'en' && key !== 'languageName') assert.notStrictEqual(text[key], english[key] , `${lang}.${key} is untranslated`);
    }
    // The paragraph must keep both emphasis placeholders so the banner can bold the two privacy-safe options.
    assert.ok(text.body.includes('{delete}') && text.body.includes('{ephemeral}'), `${lang}: body lost a placeholder`);
    const script = SCRIPT[lang];
    if (script) for (const key of ['title', 'body', 'accept', 'decline', 'retain0', 'retentionLabel'] as const) assert.match(text[key], script, `${lang}.${key} must be in its own script`);
    if (lang === 'hinglish') assert.ok(!/[\u0900-\u09FF\u0B00-\u0B7F]/.test(text.title + text.body), 'Hinglish stays in Roman script');
  }
  // "Decline" must never read as "accept": the two buttons differ in every language.
  for (const lang of LANGS) assert.notStrictEqual(CONSENT_TEXT[lang].decline, CONSENT_TEXT[lang].accept);
});

test('Consent notice: starts in the browser language and falls back to English', () => {
  assert.strictEqual(defaultConsentLanguage('hi-IN'), 'hi');
  assert.strictEqual(defaultConsentLanguage('hi'), 'hi');
  assert.strictEqual(defaultConsentLanguage('or-IN'), 'or');
  assert.strictEqual(defaultConsentLanguage('bn_BD'), 'bn');
  assert.strictEqual(defaultConsentLanguage('en-US'), 'en');
  assert.strictEqual(defaultConsentLanguage('ta-IN'), 'en');
  assert.strictEqual(defaultConsentLanguage(undefined), 'en');
  assert.strictEqual(defaultConsentLanguage(''), 'en');
});

test('Consent API: the language the notice was shown in is stored as consent evidence, and bad values are rejected', async () => {
  const server = await startAppServer();
  try {
    const api = createApi(server.baseUrl);
    await bootstrapAdmin(api);
    const caller = (await api('POST', '/api/auth/caller-session', {})).json.token as string;

    const ok = await api('POST', '/api/consent', { consented: true, retentionDays: 30, tenantId: 'kalinga_clinic', noticeLanguage: 'or' }, caller);
    assert.strictEqual(ok.status, 200, JSON.stringify(ok.json));
    const bad = await api('POST', '/api/consent', { consented: true, retentionDays: 30, tenantId: 'kalinga_clinic', noticeLanguage: 'klingon' }, caller);
    assert.strictEqual(bad.status, 400);

    const db = new DatabaseSync(server.dbPath);
    const rows = db.prepare('SELECT consented, retention_days, notice_language FROM consent_records').all() as any[];
    db.close();
    assert.strictEqual(rows.length, 1);
    assert.deepStrictEqual({ ...rows[0] }, { consented: 1, retention_days: 30, notice_language: 'or' });
  } finally {
    await server.stop();
  }
});
