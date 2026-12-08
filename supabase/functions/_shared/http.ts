const DEFAULT_ALLOWED_ORIGINS = new Set([
  'capacitor://localhost',
  'http://localhost',
  'http://localhost:3000',
  'https://localhost',
  'https://harved.netlify.app',
]);

export function corsHeaders(origin: string | null): Headers {
  const headers = new Headers({
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  });
  if (origin && isAllowedOrigin(origin)) {
    headers.set('Access-Control-Allow-Origin', origin);
  }
  return headers;
}

export function isAllowedOrigin(origin: string | null): boolean {
  if (!origin) return true;
  if (allowedOrigins().has(origin)) return true;
  try {
    const parsed = new URL(origin);
    return parsed.hostname === 'localhost'
      && (parsed.protocol === 'http:' || parsed.protocol === 'https:');
  } catch {
    return false;
  }
}

function allowedOrigins(): Set<string> {
  const runtime = (globalThis as typeof globalThis & {
    Deno?: { env: { get(name: string): string | undefined } };
  }).Deno;
  const configured = runtime?.env.get('ALLOWED_ORIGINS') ?? '';
  return new Set([
    ...DEFAULT_ALLOWED_ORIGINS,
    ...configured.split(',').map(value => value.trim()).filter(Boolean),
  ]);
}

export function jsonResponse(
  body: unknown,
  status: number,
  origin: string | null,
): Response {
  const headers = corsHeaders(origin);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  return new Response(JSON.stringify(body), { status, headers });
}

export function bearerToken(request: Request): string | null {
  const authorization = request.headers.get('Authorization');
  const match = authorization?.match(/^Bearer\s+([^\s]+)$/i);
  return match?.[1] ?? null;
}

export async function readJsonObject(request: Request): Promise<Record<string, unknown> | null> {
  const maxBytes = 16_384;
  const contentLength = Number(request.headers.get('Content-Length') ?? '0');
  const reader = request.body?.getReader();
  if (!reader) return null;

  let text = '';
  let bytesRead = 0;
  const decoder = new TextDecoder('utf-8', { fatal: true });
  try {
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      await reader.cancel();
      return null;
    }

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytesRead += value.byteLength;
      if (bytesRead > maxBytes) {
        await reader.cancel();
        return null;
      }
      try {
        text += decoder.decode(value, { stream: true });
      } catch (error) {
        if (!(error instanceof TypeError)) throw error;
        await reader.cancel();
        return null;
      }
    }
    try {
      text += decoder.decode();
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
      return null;
    }
  } finally {
    reader.releaseLock();
  }

  try {
    const body: unknown = JSON.parse(text);
    return body && typeof body === 'object' && !Array.isArray(body)
      ? body as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

export function validUuid(value: unknown): value is string {
  return typeof value === 'string'
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
