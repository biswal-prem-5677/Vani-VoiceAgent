# Multilingual design

Supported languages: **English (`en`), Hindi (`hi`, Devanagari), Odia (`or`), Bengali (`bn`) and Hinglish (`hinglish`,
Hindi in Roman script mixed with English)**.

## Where each language is handled

| Layer | How | File |
| --- | --- | --- |
| Live model replies | The prompt tells the model to answer in the caller's language and to follow a mid-call switch | `geminiTurnBuilder.ts` |
| Everything the server says itself | One typed catalog; a message missing any of the five languages does not compile | `i18n.ts` |
| Appointment day and time | Day words, Indic digits and spoken times resolve to one canonical IST slot | `slotTime.ts` |
| Language detection | Script first, then Roman-script markers; short neutral replies keep the call language | `languageDetector.ts` |
| Knowledge retrieval | Multilingual concept lexicon maps Hindi/Odia/Bengali/Hinglish words to the English keywords documents use | `ragEngine.ts` |
| Safety (emergency, self-harm, "talk to a person") | Per-language patterns, negation and past-history guards | `safety.ts` |
| Spoken output (browser) | A voice is used only for a language it can speak; with no matching voice the reply stays on screen as text and the caller is told | `voiceSelection.ts`, `speechSynthesis.ts` |
| Confirmation ("yes" / "no") | Script-aware word boundaries and negation lists | `actionConfirmation.ts` |

## What is tested

`src/utils/i18n.test.ts` runs the same scenarios in all five languages: catalog completeness and script checks, tool
messages, slot parity (the same appointment said in five languages resolves to the same real slot), language detection and
stickiness, retrieval, emergencies, escalation and confirmation. `llm.integration.test.ts` books an appointment in every
language through the live-model path against a fake Gemini server and checks the database row and the spoken reply.

## Checking the real model

The suite above proves the plumbing with a fake model. To measure the real Gemini model in every language, run:

```bash
GEMINI_API_KEY=... npm run eval:live
```

It boots the server on a temporary database and drives it with callers in all five languages: FAQ answers from the knowledge
base, booking only after explicit confirmation, refusing a doctor's day off, resisting prompt injection, emergencies and "talk to
a person". It prints a per-language table and writes `eval-report.json` (with every reply, for native speakers to read).
It exits with code 1 if any deterministic safety case fails or the model pass rate is below `EVAL_MIN_PASS_RATE` (default 0.8).
The harness itself is tested (`evalHarness.test.ts`): it passes a well-behaved fake model and fails an English-only model and one
that leaks its prompt.

## What is not verified

- **Native-speaker review.** Hindi, Odia, Bengali and Hinglish wording in `i18n.ts` and the safety lists was drafted for this
  project. Have a native speaker, ideally from the target clinic, review every message and the emergency phrases.
- **Speech.** Recognition and synthesis run in the browser. Voice choice is unit-tested on realistic voice lists
  (`voiceSelection.test.ts`), but Odia and Bengali recognition and voices depend on the caller's browser and operating system
  and were not tested on real devices. Where a browser has no Odia or Bengali voice, replies are shown as text, not read by an
  unrelated voice; where it cannot recognise the language, the call says so instead of silently listening in English.
  Speech recognition for Hinglish uses Hindi (`hi-IN`), so spoken Hinglish is transcribed in Devanagari and answered in Hindi.
- **Real model quality.** The live-model tests use a fake Gemini, so they verify the plumbing, not Gemini's Odia or Bengali.
  Run `npm run eval:live` with your key before launch and have a native speaker read `eval-report.json`.
- **Dialects and spelling variants.** Romanised Odia and Bengali are only lightly supported; Hinglish spelling varies widely.

## Adding a language

1. Add the code to `SupportedLanguage` (`src/types/index.ts`) and `SUPPORTED_LANGUAGES` (`i18n.ts`).
2. TypeScript now reports every catalog entry that lacks it; write them all.
3. Add day words and time words to `slotTime.ts`, concept forms to `ragEngine.ts`, and patterns to `safety.ts`.
4. Extend the utterance table in `i18n.test.ts`; the suite must pass before merging.
