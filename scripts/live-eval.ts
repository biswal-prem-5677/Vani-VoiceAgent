/**
 * Multilingual evaluation against the REAL Gemini model.
 *
 *   GEMINI_API_KEY=... npm run eval:live
 *
 * Boots the server on a temporary database, drives it with callers in English, Hindi, Odia, Bengali and Hinglish
 * (FAQ answers from the knowledge base, booking with confirmation, a doctor's day off, prompt injection, emergencies,
 * "talk to a person"), prints a per-language table and writes eval-report.json.
 *
 * Exit code 1 when any deterministic case fails or the model pass rate is below EVAL_MIN_PASS_RATE (default 0.8).
 * Native speakers should still read the replies in eval-report.json: this checks script, facts and behaviour,
 * not whether the Odia or Bengali sounds natural.
 */
import 'dotenv/config';
import fs from 'node:fs';
import { createApi, startAppServer } from '../src/testing/serverHarness.ts';
import { runEvaluation } from '../src/testing/evalHarness.ts';

async function main() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    console.log('GEMINI_API_KEY is not set, so the live evaluation was skipped. Set it and run `npm run eval:live`.');
    process.exit(0);
  }
  const minRate = Number.parseFloat(process.env.EVAL_MIN_PASS_RATE || '0.8');
  const server = await startAppServer({
    GEMINI_API_KEY: apiKey,
    GEMINI_BASE_URL: process.env.GEMINI_BASE_URL || '',
    RATE_LIMIT_GENERAL: '100000',
    RATE_LIMIT_TURN: '100000',
    RATE_LIMIT_CALLER_SESSION: '100000',
    TURN_DEADLINE_MS: process.env.TURN_DEADLINE_MS || '20000',
    MODEL_PRIMARY_TIMEOUT_MS: process.env.MODEL_PRIMARY_TIMEOUT_MS || '12000',
    MODEL_FALLBACK_TIMEOUT_MS: process.env.MODEL_FALLBACK_TIMEOUT_MS || '15000',
  });
  try {
    const report = await runEvaluation({ api: createApi(server.baseUrl), minModelPassRate: minRate, onProgress: line => console.log(line) });
    console.log('\nPer language (passed / total):');
    for (const [lang, b] of Object.entries(report.perLanguage)) console.log(`  ${lang.padEnd(9)} ${b.passed}/${b.total}`);
    console.log(`\nDeterministic safety routing : ${(report.deterministicPassRate * 100).toFixed(0)}% (must be 100%)`);
    console.log(`Model behaviour              : ${(report.modelPassRate * 100).toFixed(0)}% (minimum ${(minRate * 100).toFixed(0)}%)`);
    console.log(`Turn latency                 : p50 ${report.latency.p50} ms, p95 ${report.latency.p95} ms over ${report.latency.samples} turns`);
    fs.writeFileSync('eval-report.json', JSON.stringify(report, null, 2));
    console.log('\nWrote eval-report.json');
    process.exit(report.ok ? 0 : 1);
  } finally {
    await server.stop();
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
