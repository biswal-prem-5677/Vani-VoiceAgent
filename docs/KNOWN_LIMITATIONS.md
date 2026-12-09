# Known limitations

An honest list of what this project does **not** do yet. Read this before treating Vani as production software.

## Not implemented

- **Real-time voice.** Speech recognition and synthesis run in the browser (Web Speech API). There is no streaming speech-to-text, no streaming model output, no streaming text-to-speech, and no telephony (PSTN, WhatsApp, SIP). "Barge-in" is a button tap, not voice interruption. Odia speech support depends on the caller's browser and operating system, and Odia text may be spoken with a Hindi voice when no Odia voice exists.
- **Real integrations.** Tools other than appointment booking return hard-coded demo data (shipment tracking, delivery rescheduling, batch schedules, admission cut-offs). Nothing calls a real EHR, calendar, logistics or admissions system. The `custom_api` handler type is declared but not implemented. Do not use these tools with real customers.
- **Doctor schedules.** Slots are the same four times for every doctor (10:00 AM, 11:30 AM, 04:00 PM, 05:30 PM, Monday to Saturday). Per-doctor working hours, leave and holidays are not modelled, and appointments have no patient phone number or OTP verification.
- **Model-based safety layer.** Emergency and self-harm detection is rule-based (see `safety.gold.test.ts`). There is no second-layer model classifier.
- **Turn deadline.** The model path has per-call timeouts but no overall deadline for a turn, and no streaming, so worst-case turn time can be long.
- **Semantic retrieval.** Knowledge retrieval is lexical with a synonym list. No embeddings, no document ingestion (paste text only).
- **Cost metering.** Token usage and spend are not recorded.

## Design choices to revisit

- **Public tenant list.** `GET /api/tenants` is unauthenticated and lists every tenant's public summary (the widget needs it). A multi-customer deployment should bind each widget to one tenant with an embed key and an origin allow-list.
- **Client-held conversation state.** The browser sends `history` and `memory` on each turn. Memory is sanitized and fenced as untrusted data, and client-supplied tool results are ignored, but conversation state should move server-side.
- **Firestore.** The Firebase client and `firestore.rules` are present but the server never reads Firestore; SQLite is the only source of truth. Remove the Firestore layer or make it real.
- **Single-process SQLite.** Rate limits, login throttles and the WAL database assume one server instance.
- **Shared admin passcode.** `ADMIN_PASSCODE` gives every operator one shared identity. Prefer named admin accounts.
- **Compliance.** For Indian deployments the relevant law is the Digital Personal Data Protection Act, 2023, not HIPAA. Get legal review before handling real patient data.
- **Model lifecycle.** Model names are configurable (`GEMINI_PRIMARY_MODEL`, `GEMINI_FALLBACK_MODEL`). Google retires models on a published schedule; re-run your evaluation before changing models.
