<p align="center"><img src="https://raw.githubusercontent.com/biswal-prem-5677/Vani-VoiceAgent/main/assets/banner.svg" alt="VaniVoice AI" width="100%"/></p>

# VaniVoice AI — Multilingual Multi-Tenant Voice Agent

[![License: Apache 2.0](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](LICENSE)
[![Node.js 22+](https://img.shields.io/badge/Node.js-22%2B-339933.svg)](https://nodejs.org/)
[![Repository](https://img.shields.io/badge/GitHub-Vani--VoiceAgent-181717.svg)](https://github.com/biswal-prem-5677/Vani-VoiceAgent)

VaniVoice AI is a full-stack multilingual, multi-tenant voice agent platform supporting **Odia (`or`)**, **Hindi (`hi`)**, **Hinglish (`hinglish`)**, **Bengali (`bn`)**, and **English (`en`)**. Each business tenant operates with isolated configuration, role-scoped administration, consent-enforced call logging, a persistent staff callback/handoff queue, a SQLite clinic appointments ledger with slot collision detection, trace-correlated audit logging, and automated safety/emergency routing, powered server-side by `@google/genai` (`gemini-4-hydrogen` with cooldown fallback to `gemini-3.1-flash-lite`), explicit Offline Demo Mode fallback when no API key is present, and single-authoritative server SQLite persistence.

> **Repository**: [https://github.com/biswal-prem-5677/Vani-VoiceAgent](https://github.com/biswal-prem-5677/Vani-VoiceAgent)

---

## Documentation Index

| Guide | Purpose |
| --- | --- |
| [Technical Architecture](docs/ARCHITECTURE.md) | End-to-end voice turn pipeline, single data-plane boundary, Firebase OIDC + tenant-scoped Firestore RBAC, & Node 22 ESM |
| [REST API Reference](docs/API.md) | Auth/OIDC/governance endpoints, `/api/health` vs `/api/diagnostics`, CSP headers, scoped tenant/log/handoff/appointment/metrics routes |
| [Multi-Tenant & Tool Guide](docs/MULTI_TENANT_AND_TOOLS.md) | Tenant isolation, allowlisted server tools, exact `paramsHash` + immutable `actionId` confirmations, & clinic slot ledger |
| [Reference Scenario: Kalinga Care Clinic](docs/CASE_STUDY_KALINGA_CLINIC.md) | A simulated clinic deployment: design, target KPIs, data-protection boundary, & rollout/rollback checklist (not a live pilot) |
| [New Tenant in 30 Minutes](docs/NEW_TENANT_PLAYBOOK.md) | FDE onboarding playbook: tenant cloning, webhook HMAC signing, `.ics` export, and smoke checks |
| [Privacy, Consent & Safety](docs/PRIVACY_AND_SAFETY.md) | Tenant-aware 112 emergency fast-path, SSRF-guarded webhooks, 30d/90d expiry, & atomic session deletion |
| [Multilingual Design](docs/MULTILINGUAL.md) | How five languages are handled, what is tested, how to evaluate the real model (`npm run eval:live`), and what still needs native review |
| [Known Limitations](docs/KNOWN_LIMITATIONS.md) | What is not implemented or still weak: real-time voice, real integrations, doctor schedules, model-based safety layer. Read before relying on it |
| [Deployment & Operations](docs/DEPLOYMENT.md) | Multi-stage `Dockerfile`, `.dockerignore`, SQLite `VACUUM INTO` backup/restore CLI, mandatory secrets, & Ubuntu + Windows CI |

---

## Key Capabilities

- **Single Authoritative Persistence, Firebase OIDC & Tenant-Scoped RBAC**:
  - **Single Authoritative Data Plane (`server.ts` SQLite)**: All operational & PII records (`call_logs`, `handoff_tickets`, `appointments`, `integration_deliveries`, `support_tickets`, `audit_logs`) reside exclusively on the server-side SQLite store (`./data/vanivoice.db`), preventing browser split-brain drift and guaranteeing atomic non-truncated `DELETE /api/session/data` erasure across unlimited records.
  - **Google OIDC & Immediate Token-Version Revocation (`src/lib/firebase-admin.ts`, `src/utils/auth.ts`)**: Admins can sign in via Google OIDC (`POST /api/auth/firebase`, verifying `email_verified === true` and rejecting anonymous providers with opt-in `ADMIN_EMAIL` env var or `super_admin` promotion—zero hardcoded personal emails) or non-blocking salted `scrypt` credentials (min 12-character passwords, last-super-admin protection, and irreversible bootstrap completion lock). Role changes and revocations increment `token_version` and take effect immediately.
  - **Tenant-Scoped Firestore Security Rules (`firestore.rules`, `firebase-blueprint.json`)**: Firestore governs `/admins/{uid}`, `/users/{uid}`, and `/tenants/{tenantId}` directory metadata ONLY, strictly isolating `tenant_admin` access via `allowedTenants` and `memberUids` with super-admin-only RBAC management.
  - **Fail-Fast Production Startup (`verifyProductionSecurityConfig`)**: `npm start` refuses to boot in production unless `SESSION_SECRET` (>= 32 chars) and an admin protection mechanism (`ADMIN_PASSCODE`, `ADMIN_BOOTSTRAP_TOKEN`, or existing SQLite `super_admin`) exist.
- **Security Hardening, Redacted Logging & Code Splitting**:
  - **Minimal Public `/api/health` + Admin `/api/diagnostics`**: Public `/api/health` exposes only `{ status, timestamp }` readiness; DB counts, model name (`modelUsed`), heap usage, and Node version require admin authentication.
  - **CSP & Structured JSON Logging (`src/utils/logger.ts`)**: Every response sets strict `Content-Security-Policy` (`frame-ancestors`, `object-src 'none'`, `base-uri 'self'`) and emits deep-redacted structured JSON logs scrubbing Bearer/JWT/API key tokens.
  - **Code-Split Production Bundle (`vite.config.ts`, `src/App.tsx`)**: Secondary admin tabs/modals are lazy-loaded with `React.lazy`, and `firebase`, `motion`, and `lucide-react` are split into dedicated Rollup chunks.
- **External Integrations, Safety Routing & Server-Enforced Confirmations**:
  - **RFC-5545 `.ics` Invites & AES-256-GCM Encrypted SSRF-Guarded Webhooks (`src/utils/externalIntegration.ts`)**: Tenant webhook signing secrets are encrypted at rest (`enc:v1:`), outbound URLs are resolved once, rejected if any address is private, loopback, link-local, CGNAT, TEST-NET or an IPv6 form that embeds one (IPv4-mapped, NAT64, 6to4, Teredo), and delivery then connects only to the validated address (no second DNS lookup, no redirects). `verifyWebhookSignature` enforces a 300s replay timestamp window by default.
  - **Server-Derived Confirmations & Slot Validation (`src/utils/actionConfirmation.ts`)**: Consequential `confirmed` actions are derived strictly server-side from the caller's latest message (`evaluateUserConfirmation`, blocking negations and same-request self-confirmations), validated against the offered OPD slots, and guarded by `paramsHash`. Slot wording is resolved to a real IST date and time (`src/utils/slotTime.ts`), so "Tomorrow 10:00 AM" and "Wednesday 10:00 AM" are the same slot, and a SQLite partial unique index on `(tenant, doctor, slot_key)` prevents double bookings.
  - **Speech Synthesis & Honest Telemetry (`src/utils/operationalMetrics.ts`)**: Browser Web Speech API runs client-side with honest fallback notice when native Odia (`or-IN`) voices are unavailable on the host OS; operational KPIs are computed only from facts the server recorded itself (`turn_events`, handoff tickets, appointments, webhook deliveries); fields posted by the browser never feed a KPI.

---

## Local Setup & Scripts

```bash
# 1. Install dependencies cleanly across Windows / macOS / Linux (Node.js 22+, zero EBADENGINE warnings)
npm ci

# 2. Configure environment variables
cp .env.example .env

# 3. Development server (Express + Vite middleware on port 3000)
npm run dev

# 4. Run full ESLint check (TS/TSX + firestore.rules), TypeScript typecheck, and test suite
npm run lint
npm run typecheck
npm test

# 5. Production build & SQLite online backup/restore
npm run build
npm run db:backup
node scripts/db-backup.mjs restore data/backups/<backup-file>.db

# 6. Production run (requires SESSION_SECRET >= 32 chars + admin protection)
SESSION_SECRET="$(openssl rand -hex 32)" ADMIN_BOOTSTRAP_TOKEN="your-setup-token" npm start
```

---

## License

Licensed under the **Apache License 2.0** (`LICENSE`).
