/**
 * A tiny fake of the Gemini `generateContent` HTTP API for tests.
 *
 * It lets the integration tests exercise the real model path (function calling, fallback, timeouts,
 * error mapping, token metering) without a Gemini key or network access. Point the server at it with
 * `GEMINI_BASE_URL`.
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';

export interface FakeGeminiCall {
  /** Model id taken from the request path, e.g. `gemini-4-hydrogen`. */
  model: string;
  /** Parsed JSON request body (contents, systemInstruction, tools, generationConfig). */
  body: any;
  headers: http.IncomingHttpHeaders;
}

export interface FakeGeminiReply {
  /** HTTP status (default 200). */
  status?: number;
  /** Delay before answering. */
  delayMs?: number;
  /** Never answer (simulates a hung upstream). */
  hang?: boolean;
  /** JSON body to send. Use `textReply` / `functionCallReply` / `errorReply` helpers. */
  body?: unknown;
}

export interface FakeGemini {
  url: string;
  calls: FakeGeminiCall[];
  close: () => Promise<void>;
}

type Usage = { prompt?: number; output?: number };

function usageMetadata(usage?: Usage) {
  const prompt = usage?.prompt ?? 120;
  const output = usage?.output ?? 40;
  return { promptTokenCount: prompt, candidatesTokenCount: output, totalTokenCount: prompt + output };
}

export function textReply(text: string, usage?: Usage): FakeGeminiReply {
  return {
    body: {
      candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP', index: 0 }],
      usageMetadata: usageMetadata(usage),
    },
  };
}

export function functionCallReply(calls: { name: string; args: Record<string, unknown> }[], usage?: Usage): FakeGeminiReply {
  return {
    body: {
      candidates: [
        {
          content: { role: 'model', parts: calls.map(c => ({ functionCall: { name: c.name, args: c.args } })) },
          finishReason: 'STOP',
          index: 0,
        },
      ],
      usageMetadata: usageMetadata(usage),
    },
  };
}

export function emptyReply(): FakeGeminiReply {
  return { body: { candidates: [{ content: { role: 'model', parts: [] }, finishReason: 'MAX_TOKENS', index: 0 }], usageMetadata: usageMetadata() } };
}

export function errorReply(status: number, message: string, grpcStatus = 'UNAVAILABLE'): FakeGeminiReply {
  return { status, body: { error: { code: status, message, status: grpcStatus } } };
}

/**
 * Start the fake. `handler` is called for every request with the call index (0-based) and returns the reply.
 */
export async function startFakeGemini(
  handler: (call: FakeGeminiCall, index: number) => FakeGeminiReply | Promise<FakeGeminiReply>
): Promise<FakeGemini> {
  const calls: FakeGeminiCall[] = [];
  const sockets = new Set<import('node:net').Socket>();

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', c => chunks.push(c));
    req.on('end', async () => {
      const match = /\/models\/([^/:]+):generateContent/.exec(req.url || '');
      if (req.method !== 'POST' || !match) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 404, message: 'not found', status: 'NOT_FOUND' } }));
        return;
      }
      let body: any = {};
      try {
        body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      } catch {
        body = {};
      }
      const call: FakeGeminiCall = { model: decodeURIComponent(match[1]), body, headers: req.headers };
      const index = calls.length;
      calls.push(call);
      const reply = await handler(call, index);
      if (reply.hang) return; // never answer; the client must time out
      if (reply.delayMs) await new Promise(resolve => setTimeout(resolve, reply.delayMs));
      if (res.destroyed) return;
      res.writeHead(reply.status ?? 200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(reply.body ?? {}));
    });
  });
  server.on('connection', socket => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });

  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    calls,
    close: () =>
      new Promise<void>(resolve => {
        for (const s of sockets) s.destroy();
        server.close(() => resolve());
      }),
  };
}
