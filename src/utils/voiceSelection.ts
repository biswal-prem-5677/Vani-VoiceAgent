/**
 * Choosing a browser speech-synthesis voice for each supported language.
 *
 * Rule: a voice is only used for a language it can actually speak. Reading Odia or Bengali script with an English or Hindi
 * voice produces silence or gibberish, so when no matching voice is installed the reply is shown as text instead of being
 * "spoken" by an unrelated voice. Pure functions so the rules can be tested without a browser.
 */
import type { SupportedLanguage } from '../types/index.ts';

export interface VoiceLike {
  lang: string;
  name?: string;
}

/** Preference order of BCP-47 tags / language subtags per supported language. */
const VOICE_PREFERENCES: Record<SupportedLanguage, string[]> = {
  en: ['en-in', 'en-gb', 'en-us', 'en'],
  hi: ['hi-in', 'hi'],
  // Hinglish is Hindi written in Latin letters: an Indian-English voice reads the letters naturally; a Hindi voice is the fallback.
  hinglish: ['en-in', 'hi-in', 'en-gb', 'en'],
  bn: ['bn-in', 'bn-bd', 'bn'],
  or: ['or-in', 'or', 'ori', 'oriya', 'odia'],
};

/** The `lang` to set on the utterance. */
export function speechLangFor(lang: SupportedLanguage): string {
  switch (lang) {
    case 'hi':
      return 'hi-IN';
    case 'bn':
      return 'bn-IN';
    case 'or':
      return 'or-IN';
    default:
      return 'en-IN';
  }
}

const normalise = (tag: string): string => tag.toLowerCase().replace(/_/g, '-').trim();

/** True when `voiceLang` matches the wanted tag exactly or by primary language subtag ("hi" matches "hi-IN"). */
function matches(voiceLang: string, wanted: string): boolean {
  const v = normalise(voiceLang);
  if (v === wanted) return true;
  if (!wanted.includes('-')) return v === wanted || v.startsWith(`${wanted}-`) || v.includes(wanted);
  return false;
}

/**
 * The best installed voice for `lang`, or `undefined` when none can speak it.
 * Never falls back to a voice for an unrelated language.
 */
export function pickVoice<T extends VoiceLike>(voices: readonly T[], lang: SupportedLanguage): T | undefined {
  for (const wanted of VOICE_PREFERENCES[lang]) {
    const found = voices.find(voice => matches(voice.lang || '', wanted));
    if (found) return found;
  }
  return undefined;
}

/** Which supported languages can be spoken with the installed voices. */
export function voiceAvailability<T extends VoiceLike>(voices: readonly T[]): Record<SupportedLanguage, boolean> {
  return {
    en: pickVoice(voices, 'en') !== undefined,
    hi: pickVoice(voices, 'hi') !== undefined,
    hinglish: pickVoice(voices, 'hinglish') !== undefined,
    bn: pickVoice(voices, 'bn') !== undefined,
    or: pickVoice(voices, 'or') !== undefined,
  };
}
