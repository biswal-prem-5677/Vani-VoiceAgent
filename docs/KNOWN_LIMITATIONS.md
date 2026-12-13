# Known limitations

An honest list of what this project does **not** do yet. Read this before treating Vani as production software.

## Not implemented

- **Real-time voice.** Speech recognition and synthesis run in the browser (Web Speech API). There is no streaming speech-to-text, no streaming model output, no streaming text-to-speech, and no telephony (PSTN, WhatsApp, SIP). "Barge-in" is a button tap, not voice interruption. Odia speech support depends on the caller's browser and operating system, and Odia text may be spoken with a Hindi voice when no Odia voice exists.
- **Native-language review and device testing.** See [Multilingual design](MULTILINGUAL.md): wording is drafted, not native-reviewed, and Odia/Bengali speech was not tested on real devices.
- **Real integrations.** Tools other than appointment booking return hard-coded demo data (shipment tracking, delivery rescheduling, batch schedules, admission cut-offs). Nothing calls a real EHR, calendar, logistics or admissions system. The `custom_api` handler type is declared but not implemented. Do not use these tools with real customers.
- **Schedule depth.** Doctors have structured working days and slot times (`doctors` in the tenant config) and booking enforces them. Leave, public holidays, custom slot lengths and per-date overrides are not modelled, and appointments still have no patient phone number or OTP verification.
- **Model-based safety layer.** Emergency and self-harm detection is rule-based (see `safety.gold.test.ts`). There is no second-layer model classifier.
- **Streaming.** A turn is bounded by `TURN_DEADLINE_MS` (default 9 s) and a slow model returns a clear 504, but replies are not streamed, so a caller still waits for the whole answer.
- **Semantic retrieval.** Knowledge retrieval is lexical with a synonym list. No embeddings, no document ingestion (paste text only).
- **Cost.** Token usage is recorded per turn and shown in the KPIs, but there is no price table or spend alert.

## Design choices to revisit

- **Public tenant list.** `GET /api/tenants` is unauthenticated and lists every tenant's public summary (the widget needs it). Set `PUBLIC_TENANT_IDS` on a single-customer deployment; a multi-customer deployment still needs per-widget embed keys and an origin allow-list.
- **Client-held conversation state.** The browser sends `history` and `memory` on each turn. Memory is sanitized and fenced as untrusted data, and client-supplied tool results are ignored, but conversation state should move server-side.
- **Firestore.** The Firebase client and `firestore.rules` are present but the server never reads Firestore; SQLite is the only source of truth. Remove the Firestore layer or make it real.
- **Single-process SQLite.** Rate limits, login throttles and the WAL database assume one server instance.
- **Shared admin passcode.** `ADMIN_PASSCODE` gives every operator one shared identity. Prefer named admin accounts.
- **Compliance.** For Indian deployments the relevant law is the Digital Personal Data Protection Act, 2023, not HIPAA. Get legal review before handling real patient data.
- **Model lifecycle.** Model names are configurable (`GEMINI_PRIMARY_MODEL`, `GEMINI_FALLBACK_MODEL`). Google retires models on a published schedule; re-run your evaluation before changing models.
