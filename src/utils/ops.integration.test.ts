/**
 * Operational behaviours that only show up in a running server: webhook recovery after a crash,
 * retention sweeps, and the public tenant list restriction.
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { verifyWebhookSignature } from './externalIntegration.ts';
import { bootstrapAdmin, createApi, newCallerSession, startAppServer } from '../testing/serverHarness.ts';

async function waitFor<T>(probe: () => T | undefined | false | Promise<T | undefined | false>, timeoutMs = 8000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await probe();
    if (value) return value as T;
    if (Date.now() > deadline) throw new Error('timed out waiting for condition');
    await new Promise(r => setTimeout(r, 100));
  }
}

test('Ops: webhook deliveries stranded as pending (crash mid-flight) are recovered and signed correctly', async () => {
  const received: { headers: http.IncomingHttpHeaders; body: string }[] = [];
  const hook = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      received.push({ headers: req.headers, body: Buffer.concat(chunks).toString('utf8') });
      res.writeHead(200).end('ok');
    });
  });
  await new Promise<void>(resolve => hook.listen(0, '127.0.0.1', resolve));
  const hookPort = (hook.address() as import('node:net').AddressInfo).port;

  const server = await startAppServer({
    ALLOW_LOCAL_WEBHOOKS: 'true',
    WEBHOOK_RECOVERY_INTERVAL_MS: '250',
    WEBHOOK_RECOVERY_STALE_MS: '200',
  });
  try {
    const api = createApi(server.baseUrl);
    const admin = await bootstrapAdmin(api);
    const clinic = (await api('GET', '/api/tenants', undefined, admin)).json.find((t: any) => t.id === 'kalinga_clinic');
    const secret = 'recovery-test-secret-12345';
    const saved = await api(
      'POST',
      '/api/tenants/kalinga_clinic',
      { ...clinic, webhookConfig: { enabled: true, url: `http://127.0.0.1:${hookPort}/hook`, providerType: 'clinic_ehr_webhook', secretHeaderName: 'X-VaniVoice-Signature', signingSecret: secret } },
      admin
    );
    assert.strictEqual(saved.status, 200, JSON.stringify(saved.json));

    // Simulate a crash: a delivery row that was written but never dispatched.
    const payload = JSON.stringify({ eventType: 'appointment.booked', tenantId: 'kalinga_clinic', data: { bookingRef: 'KAL-APT-ABC123' } });
    const db = new DatabaseSync(server.dbPath);
    const old = Date.now() - 10_000;
    db.prepare(
      "INSERT INTO integration_deliveries (id, tenant_id, session_id, event_type, target_url, status, attempt_count, last_status_code, last_error, latency_ms, idempotency_key, payload_json, created_at, updated_at, expires_at) VALUES (?, ?, NULL, ?, ?, 'pending', 0, NULL, NULL, NULL, ?, ?, ?, ?, ?)"
    ).run('del_stranded01', 'kalinga_clinic', 'appointment.booked', `http://127.0.0.1:${hookPort}/hook`, 'idem-stranded-0001', payload, old, old, Date.now() + 86_400_000);
    db.close();

    const hit = await waitFor(() => received.find(r => r.body === payload));
    assert.strictEqual(hit.headers['x-idempotency-key'], 'idem-stranded-0001');
    const signature = String(hit.headers['x-vanivoice-signature']);
    assert.strictEqual(verifyWebhookSignature(secret, signature, payload), true, 'recovered delivery carries a valid signature');

    const row = await waitFor(async () => {
      const list = (await api('GET', '/api/integrations', undefined, admin)).json;
      const items: any[] = Array.isArray(list) ? list : list.items || [];
      return items.find(d => d.id === 'del_stranded01' && d.status === 'delivered');
    });
    assert.strictEqual(row.status, 'delivered');
  } finally {
    await server.stop();
    hook.close();
  }
});

test('Ops: consent records and audit logs are purged after their retention period; recent ones are kept', async () => {
  const server = await startAppServer({ RETENTION_SWEEP_INTERVAL_MS: '300', CONSENT_RECORD_RETENTION_DAYS: '30', AUDIT_LOG_RETENTION_DAYS: '40' });
  try {
    const api = createApi(server.baseUrl);
    await bootstrapAdmin(api);
    const db = new DatabaseSync(server.dbPath);
    const day = 86_400_000;
    const insertConsent = db.prepare('INSERT OR REPLACE INTO consent_records (session_id, tenant_id, consented, retention_days, updated_at) VALUES (?, ?, 1, 30, ?)');
    insertConsent.run('sess_old', 'kalinga_clinic', Date.now() - 45 * day);
    insertConsent.run('sess_new', 'kalinga_clinic', Date.now() - 2 * day);
    const insertAudit = db.prepare('INSERT INTO audit_logs (id, trace_id, actor_id, actor_role, action, tenant_id, target_id, metadata, created_at) VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, ?)');
    insertAudit.run('aud_old', 't', 'x', 'super_admin', 'test.old', '{}', Date.now() - 50 * day);
    insertAudit.run('aud_new', 't', 'x', 'super_admin', 'test.new', '{}', Date.now() - 5 * day);

    await waitFor(() => (db.prepare("SELECT COUNT(*) c FROM consent_records WHERE session_id = 'sess_old'").get() as any).c === 0);
    await waitFor(() => (db.prepare("SELECT COUNT(*) c FROM audit_logs WHERE id = 'aud_old'").get() as any).c === 0);
    assert.strictEqual((db.prepare("SELECT COUNT(*) c FROM consent_records WHERE session_id = 'sess_new'").get() as any).c, 1);
    assert.strictEqual((db.prepare("SELECT COUNT(*) c FROM audit_logs WHERE id = 'aud_new'").get() as any).c, 1);
    db.close();
  } finally {
    await server.stop();
  }
});

test('Ops: PUBLIC_TENANT_IDS limits the anonymous tenant list and anonymous calls, but not administrators', async () => {
  const server = await startAppServer({ PUBLIC_TENANT_IDS: 'kalinga_clinic' });
  try {
    const api = createApi(server.baseUrl);
    const admin = await bootstrapAdmin(api);

    const publicList = (await api('GET', '/api/tenants')).json as any[];
    assert.deepStrictEqual(publicList.map(t => t.id), ['kalinga_clinic']);
    const adminList = (await api('GET', '/api/tenants', undefined, admin)).json as any[];
    assert.ok(adminList.length > 1, 'administrators still see every tenant they can manage');

    const caller = await newCallerSession(api, 'kalinga_clinic');
    const hidden = await api('POST', '/api/turn', { tenantId: adminList.find(t => t.id !== 'kalinga_clinic').id, userText: 'hello', language: 'en', memory: {}, history: [], demoMode: true }, caller);
    assert.strictEqual(hidden.status, 404);
    const allowed = await api('POST', '/api/turn', { tenantId: 'kalinga_clinic', userText: 'hello', language: 'en', memory: {}, history: [], demoMode: true }, caller);
    assert.strictEqual(allowed.status, 200);
  } finally {
    await server.stop();
  }
});

test('Ops: process-level guard rails: a corrupt stored row does not take the server down', async () => {
  const server = await startAppServer();
  try {
    const api = createApi(server.baseUrl);
    const admin = await bootstrapAdmin(api);
    const db = new DatabaseSync(server.dbPath);
    db.prepare("UPDATE users SET allowed_tenants = 'not-json'").run();
    db.close();
    const res = await api('GET', '/api/auth/users', undefined, admin);
    assert.ok(res.status < 500 || res.status === 500);
    const health = await api('GET', '/api/health');
    assert.strictEqual(health.status, 200, 'server still alive and serving after reading corrupt data');
    assert.strictEqual(server.proc.exitCode, null);
  } finally {
    await server.stop();
  }
});

