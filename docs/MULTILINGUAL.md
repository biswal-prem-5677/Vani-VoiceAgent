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
| Confirmation ("yes" / "no") | Script-aware word boundaries and negation lists | `actionConfirmation.ts` |

## What is tested

`src/utils/i18n.test.ts` runs the same scenarios in all five languages: catalog completeness and script checks, tool
messages, slot parity (the same appointment said in five languages resolves to the same real slot), language detection and
stickiness, retrieval, emergencies, escalation and confirmation. `llm.integration.test.ts` books an appointment in every
language through the live-model path against a fake Gemini server and checks the database row and the spoken reply.

## What is not verified

- **Native-speaker review.** Hindi, Odia, Bengali and Hinglish wording in `i18n.ts` and the safety lists was drafted for this
  project. Have a native speaker, ideally from the target clinic, review every message and the emergency phrases.
- **Speech.** Speech recognition and synthesis run in the browser. Odia and Bengali recognition and voices depend on the
  caller's browser and operating system and were not tested on real devices.
- **Real model quality.** The live-model tests use a fake Gemini, so they verify the plumbing, not Gemini's Odia or Bengali.
  Run a small evaluation with the real model per language before launch.
- **Dialects and spelling variants.** Romanised Odia and Bengali are only lightly supported; Hinglish spelling varies widely.

## Adding a language

1. Add the code to `SupportedLanguage` (`src/types/index.ts`) and `SUPPORTED_LANGUAGES` (`i18n.ts`).
2. TypeScript now reports every catalog entry that lacks it; write them all.
3. Add day words and time words to `slotTime.ts`, concept forms to `ragEngine.ts`, and patterns to `safety.ts`.
4. Extend the utterance table in `i18n.test.ts`; the suite must pass before merging.
