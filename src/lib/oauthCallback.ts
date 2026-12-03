export const OAUTH_CALLBACK_EVENT = 'SIMPLICITY_OAUTH_CALLBACK' as const;
export const OAUTH_BROADCAST_CHANNEL = 'simplicity_oauth_callback' as const;
export const OAUTH_STORAGE_KEY = 'simplicity_oauth_callback_payload' as const;
export const OAUTH_SAME_TAB_KEY = 'simplicity_oauth_same_tab' as const;
export const OAUTH_POPUP_NAME = 'simplicity_google_oauth' as const;

export interface OAuthCallbackPayload {
  type: typeof OAUTH_CALLBACK_EVENT;
  code: string | null;
  flowId: string | null;
  accessToken: string | null;
  refreshToken: string | null;
  error: string | null;
  errorDescription: string | null;
  timestamp: number;
}

function normalizeStringField(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function isTrustedCallbackOrigin(origin: string, currentOrigin?: string): boolean {
  if (!origin) return false;
  if (currentOrigin && origin === currentOrigin) return true;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }
    return (
      parsed.hostname.endsWith('.run.app') ||
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '[::1]'
    );
  } catch {
    return false;
  }
}

export function parseOAuthCallbackPayload(input: unknown): OAuthCallbackPayload | null {
  if (!input || typeof input !== 'object') return null;
  const raw = input as Record<string, unknown>;
  if (raw.type !== OAUTH_CALLBACK_EVENT) return null;

  const code = normalizeStringField(raw.code);
  const flowId = normalizeStringField(raw.flowId);
  const accessToken = normalizeStringField(raw.accessToken);
  const refreshToken = normalizeStringField(raw.refreshToken);
  const error = normalizeStringField(raw.error);
  const errorDescription = normalizeStringField(raw.errorDescription);

  if (!code && !accessToken && !error && !errorDescription) {
    return null;
  }

  const timestamp =
    typeof raw.timestamp === 'number' && Number.isFinite(raw.timestamp)
      ? raw.timestamp
      : Date.now();

  return {
    type: OAUTH_CALLBACK_EVENT,
    code,
    flowId,
    accessToken,
    refreshToken,
    error,
    errorDescription,
    timestamp,
  };
}

export function getOAuthPayloadKey(payload: OAuthCallbackPayload): string {
  if (payload.code) return `code:${payload.code}`;
  if (payload.accessToken) return `token:${payload.accessToken}`;
  return `err:${payload.error ?? ''}:${payload.errorDescription ?? ''}`;
}

export function isFreshStoredOAuthPayload(
  payload: OAuthCallbackPayload,
  now = Date.now(),
  maxAgeMs = 60_000
): boolean {
  if (!Number.isFinite(payload.timestamp)) return false;
  const age = now - payload.timestamp;
  return age >= -5_000 && age <= maxAgeMs;
}

export function extractOAuthParamsFromUrl(href: string): OAuthCallbackPayload | null {
  try {
    const url = new URL(href);
    const search = url.searchParams;
    const hash = new URLSearchParams(url.hash.replace(/^#/, ''));
    const code = normalizeStringField(search.get('code'));
    const flowId = normalizeStringField(search.get('sb_flow_id'));
    const accessToken = normalizeStringField(hash.get('access_token'));
    const refreshToken = normalizeStringField(hash.get('refresh_token'));
    const error = normalizeStringField(search.get('error') ?? hash.get('error'));
    const errorDescription = normalizeStringField(
      search.get('error_description') ?? hash.get('error_description')
    );

    if (!code && !accessToken && !error && !errorDescription) {
      return null;
    }

    return {
      type: OAUTH_CALLBACK_EVENT,
      code,
      flowId,
      accessToken,
      refreshToken,
      error,
      errorDescription,
      timestamp: Date.now(),
    };
  } catch {
    return null;
  }
}
