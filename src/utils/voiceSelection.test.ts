import assert from 'node:assert/strict';
import test from 'node:test';
import { pickVoice, speechLangFor, voiceAvailability, type VoiceLike } from './voiceSelection.ts';

const v = (lang: string, name = lang): VoiceLike => ({ lang, name });

// Realistic voice lists from common platforms.
const WINDOWS: VoiceLike[] = [v('en-US', 'Microsoft David'), v('en-IN', 'Microsoft Ravi'), v('hi-IN', 'Microsoft Hemant'), v('bn-IN', 'Microsoft Bashkar')];
const ANDROID: VoiceLike[] = [v('en_IN'), v('hi_IN'), v('bn_BD'), v('en_GB')]; // Android uses underscores
const APPLE: VoiceLike[] = [v('en-IN', 'Rishi'), v('hi-IN', 'Lekha'), v('en-US', 'Samantha')];
const NONE: VoiceLike[] = [];

test('Voice selection: each language gets a voice for that language, with the documented preference order', () => {
  assert.strictEqual(pickVoice(WINDOWS, 'en')?.lang, 'en-IN');
  assert.strictEqual(pickVoice(WINDOWS, 'hi')?.lang, 'hi-IN');
  assert.strictEqual(pickVoice(WINDOWS, 'bn')?.lang, 'bn-IN');
  assert.strictEqual(pickVoice([v('en-US'), v('en-GB')], 'en')?.lang, 'en-GB', 'any English voice beats none, en-IN first');
  assert.strictEqual(pickVoice([v('en-US')], 'en')?.lang, 'en-US');
});

test('Voice selection: Hinglish prefers an Indian-English voice for the Latin letters, then Hindi', () => {
  assert.strictEqual(pickVoice(WINDOWS, 'hinglish')?.lang, 'en-IN');
  assert.strictEqual(pickVoice([v('hi-IN'), v('en-US')], 'hinglish')?.lang, 'hi-IN', 'Hindi voice beats a US voice for Hinglish');
  assert.strictEqual(pickVoice([v('en-US')], 'hinglish')?.lang, 'en-US');
});

test('Voice selection: platform spellings (underscores, regional Bengali) are understood', () => {
  assert.strictEqual(pickVoice(ANDROID, 'hi')?.lang, 'hi_IN');
  assert.strictEqual(pickVoice(ANDROID, 'bn')?.lang, 'bn_BD', 'Bangladeshi Bengali is better than no voice');
  assert.strictEqual(pickVoice(ANDROID, 'en')?.lang, 'en_IN');
  assert.strictEqual(pickVoice([v('or-IN')], 'or')?.lang, 'or-IN');
  assert.strictEqual(pickVoice([v('or')], 'or')?.lang, 'or');
});

test('Voice selection: never falls back to a voice for an unrelated language (the old behaviour read Odia and Bengali with any "Indian" voice)', () => {
  assert.strictEqual(pickVoice(APPLE, 'or'), undefined, 'no Odia voice: Odia text must not be read by Hindi or English voices');
  assert.strictEqual(pickVoice(APPLE, 'bn'), undefined);
  assert.strictEqual(pickVoice(WINDOWS, 'or'), undefined);
  assert.strictEqual(pickVoice([v('hi-IN'), v('en-IN')], 'bn'), undefined);
  assert.strictEqual(pickVoice(NONE, 'en'), undefined);
  assert.strictEqual(pickVoice([v('en-IN', 'Indian English'), v('hi-IN')], 'or'), undefined, '"IN" in the tag or name is not enough');
});

test('Voice availability reports which languages can be spoken on this device', () => {
  assert.deepStrictEqual(voiceAvailability(APPLE), { en: true, hi: true, hinglish: true, bn: false, or: false });
  assert.deepStrictEqual(voiceAvailability(WINDOWS), { en: true, hi: true, hinglish: true, bn: true, or: false });
  assert.deepStrictEqual(voiceAvailability(NONE), { en: false, hi: false, hinglish: false, bn: false, or: false });
});

test('Utterance language tags', () => {
  assert.deepStrictEqual(
    (['en', 'hi', 'hinglish', 'bn', 'or'] as const).map(speechLangFor),
    ['en-IN', 'hi-IN', 'en-IN', 'bn-IN', 'or-IN']
  );
});
