import type { SupportedLanguage } from '../types/index.ts';
import { pickVoice, speechLangFor } from './voiceSelection.ts';

export interface SpeechOptions {
  speed?: number;
  pitch?: number;
  volume?: number;
  /** Called instead of speaking when the device has no voice for the language (the reply stays visible as text). */
  onUnavailable?: (lang: SupportedLanguage) => void;
}

export interface SpeechController {
  speak: (text: string, lang: SupportedLanguage, onEnd?: () => void, options?: SpeechOptions) => void;
  stop: () => void;
  isSpeaking: () => boolean;
  hasOdiaVoiceSupport: () => boolean;
  /** True when the device has a voice that can speak `lang`. */
  hasVoiceSupport: (lang: SupportedLanguage) => boolean;
}

export function createSpeechController(): SpeechController {
  let speaking = false;
  let watchdogTimer: ReturnType<typeof setTimeout> | null = null;

  const clearWatchdog = () => {
    if (watchdogTimer) {
      clearTimeout(watchdogTimer);
      watchdogTimer = null;
    }
  };

  const stop = () => {
    clearWatchdog();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore cancellation failure
      }
    }
    speaking = false;
  };

  const hasVoiceSupport = (lang: SupportedLanguage): boolean => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
    return pickVoice(window.speechSynthesis.getVoices(), lang) !== undefined;
  };
  const hasOdiaVoiceSupport = (): boolean => hasVoiceSupport('or');

  const speak = (
    text: string,
    lang: SupportedLanguage,
    onEnd?: () => void,
    options?: SpeechOptions
  ) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      onEnd?.();
      return;
    }

    stop();

    const utterance = new SpeechSynthesisUtterance(text);
    speaking = true;
    let settled = false;

    const finish = () => {
      if (settled) return;
      settled = true;
      clearWatchdog();
      speaking = false;
      onEnd?.();
    };

    const baseRate = options?.speed ?? 1.0;
    const basePitch = options?.pitch ?? 1.0;

    // Use a voice that can actually speak this language. An unrelated Indian or English voice reading Odia or Bengali script
    // produces silence or gibberish, so when nothing matches the reply stays on screen as text and the call carries on.
    const voice = pickVoice(window.speechSynthesis.getVoices(), lang);
    if (!voice) {
      options?.onUnavailable?.(lang);
      finish();
      return;
    }
    utterance.voice = voice;
    utterance.lang = voice.lang || speechLangFor(lang);
    utterance.rate = baseRate;
    utterance.pitch = basePitch;
    utterance.volume = options?.volume ?? 1.0;

    utterance.onend = finish;
    utterance.onerror = finish;

    // Chrome/Chromium Web Speech API stall recovery watchdog (approx max utterance budget)
    const estimatedMs = Math.min(25000, Math.max(8000, Math.round((text.length / Math.max(0.5, baseRate)) * 95)));
    watchdogTimer = setTimeout(() => {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
      finish();
    }, estimatedMs);

    window.speechSynthesis.speak(utterance);
  };

  return {
    speak,
    stop,
    isSpeaking: () => speaking,
    hasOdiaVoiceSupport,
    hasVoiceSupport,
  };
}
