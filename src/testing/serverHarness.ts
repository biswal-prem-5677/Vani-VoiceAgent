/**
 * Shared helpers for integration tests that boot the real server as a child process.
 */
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';

const SERVER_ENTRY = path.join(process.cwd(), 'server.ts');

export const TEST_PASSWORD = 'correct-horse-battery-12';
export const TEST_BOOTSTRAP_TOKEN = 'harness-bootstrap-token-0123456789';

export interface AppServer {
  baseUrl: string;
  /** SQLite database file used by this server. */
  dbPath: string;
  proc: ChildProcess;
  workdir: string;
  stderr: () => string;
  stop: () => Promise<void>;
}

export function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close(() => reject(new Error('Could not determine free port')));
        return;
      }
      srv.close(() => resolve(addr.port));
    });
  });
}

export async function startAppServer(extraEnv: Record<string, string> = {}): Promise<AppServer> {
  const workdir = fs.mkdtempSync(path.join(os.tmpdir(), 'vani-harness-'));
  fs.mkdirSync(path.join(workdir, 'dist'), { recursive: true });
  fs.writeFileSync(path.join(workdir, 'dist', 'index.html'), '<!doctype html><html><body>ok</body></html>');
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;

  const chunks: string[] = [];
  const proc = spawn(process.execPath, [SERVER_ENTRY], {
    cwd: workdir,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(port),
      SESSION_SECRET: 'harness-session-secret-0123456789abcdef0123456789',
      WEBHOOK_ENCRYPTION_KEY: 'harness-webhook-key-0123456789abcdef0123',
      ADMIN_BOOTSTRAP_TOKEN: TEST_BOOTSTRAP_TOKEN,
      ADMIN_PASSCODE: '',
      GEMINI_API_KEY: '',
      GEMINI_BASE_URL: '',
      SEED_DEMO: 'true',
      DATA_DIR: path.join(workdir, 'data'),
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  proc.stdout?.on('data', d => chunks.push(String(d)));
  proc.stderr?.on('data', d => chunks.push(String(d)));

  const deadline = Date.now() + 20000;
  for (;;) {
    if (proc.exitCode !== null) throw new Error(`Server exited prematurely (${proc.exitCode}): ${chunks.join('').slice(-1500)}`);
    try {
      if ((await fetch(`${baseUrl}/api/health`)).ok) break;
    } catch {
      // not up yet
    }
    if (Date.now() > deadline) {
      proc.kill('SIGTERM');
      throw new Error(`Timed out waiting for server: ${chunks.join('').slice(-1500)}`);
    }
    await new Promise(r => setTimeout(r, 120));
  }

  return {
    baseUrl,
    dbPath: path.join(workdir, 'data', 'vanivoice.db'),
    proc,
    workdir,
    stderr: () => chunks.join(''),
    stop: async () => {
      if (proc.exitCode === null) {
        proc.kill('SIGTERM');
        await new Promise(resolve => proc.once('exit', resolve));
      }
      fs.rmSync(workdir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    },
  };
}

export interface ApiResult<T = any> {
  status: number;
  json: T;
}

export function createApi(baseUrl: string) {
  return async function api<T = any>(method: string, url: string, body?: unknown, token?: string): Promise<ApiResult<T>> {
    const res = await fetch(`${baseUrl}${url}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let json: any;
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
    return { status: res.status, json };
  };
}

/** Bootstrap the first administrator and return their token. */
export async function bootstrapAdmin(api: ReturnType<typeof createApi>): Promise<string> {
  const res = await api('POST', '/api/auth/bootstrap', {
    name: 'Harness Admin',
    email: 'admin@harness.test',
    password: TEST_PASSWORD,
    bootstrapToken: TEST_BOOTSTRAP_TOKEN,
  });
  if (res.status !== 201 && res.status !== 200) throw new Error(`bootstrap failed: ${res.status} ${JSON.stringify(res.json)}`);
  return res.json.token as string;
}

/** Start an anonymous caller session with consent and return its token. */
export async function newCallerSession(api: ReturnType<typeof createApi>, tenantId: string): Promise<string> {
  const session = await api('POST', '/api/auth/caller-session', {});
  const token = session.json?.token as string | undefined;
  if (!token) throw new Error(`could not start a caller session (HTTP ${session.status}): ${JSON.stringify(session.json)}`);
  await api('POST', '/api/consent', { consented: true, retentionDays: 30, tenantId }, token);
  return token;
}
