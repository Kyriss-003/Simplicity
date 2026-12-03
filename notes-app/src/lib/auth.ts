import * as WebBrowser from 'expo-web-browser';
import { makeRedirectUri } from 'expo-auth-session';
import { Platform } from 'react-native';
import { getSupabase } from './supabase';

WebBrowser.maybeCompleteAuthSession();

/**
 * OAuth via the native system browser (Android Chrome Custom Tabs / iOS
 * ASWebAuthenticationSession), redirecting back to the app with a
 * `supabase.auth` PKCE code or session tokens.
 *
 * The redirect URI must be registered in Supabase's Auth > URL Configuration.
 * For Expo, this resolves to:
 *   - Web:  `window.location.origin`
 *   - iOS/Android: the `scheme://` deep link from app.json (`notesapp://auth/callback`).
 */
export async function getOAuthRedirectUri(): Promise<string> {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    return window.location.origin;
  }
  return makeRedirectUri({
    scheme: 'notesapp', // keep in sync with app.json "scheme"
    path: 'auth/callback',
  });
}

function parseAuthParams(callbackUrl: string): {
  code: string | null;
  accessToken: string | null;
  refreshToken: string | null;
  error: string | null;
} {
  let searchStr = '';
  let hashStr = '';

  try {
    const parsed = new URL(callbackUrl);
    searchStr = parsed.search;
    hashStr = parsed.hash;
  } catch {
    const hashIdx = callbackUrl.indexOf('#');
    const beforeHash = hashIdx >= 0 ? callbackUrl.slice(0, hashIdx) : callbackUrl;
    hashStr = hashIdx >= 0 ? callbackUrl.slice(hashIdx) : '';
    const queryIdx = beforeHash.indexOf('?');
    searchStr = queryIdx >= 0 ? beforeHash.slice(queryIdx) : '';
  }

  const search = new URLSearchParams(searchStr.replace(/^\?/, ''));
  const hash = new URLSearchParams(hashStr.replace(/^#/, ''));

  const rawError =
    search.get('error_description') ??
    hash.get('error_description') ??
    search.get('error') ??
    hash.get('error');

  return {
    code: search.get('code'),
    accessToken: hash.get('access_token'),
    refreshToken: hash.get('refresh_token'),
    error: rawError ? rawError.replace(/\+/g, ' ') : null,
  };
}

const inFlightCallbacks = new Map<string, Promise<{ handled: boolean; error: string | null }>>();

/** Complete a Supabase OAuth session from a deep-link or callback URL (deduplicated). */
export async function completeOAuthFromUrl(
  callbackUrl: string,
): Promise<{ handled: boolean; error: string | null }> {
  const params = parseAuthParams(callbackUrl);
  const dedupeKey = params.code ?? params.accessToken ?? callbackUrl;
  const existing = inFlightCallbacks.get(dedupeKey);
  if (existing) return existing;

  const task = (async (): Promise<{ handled: boolean; error: string | null }> => {
    if (params.error) {
      return { handled: true, error: params.error };
    }

    const supabase = getSupabase();

    if (params.code) {
      const { error: exchangeErr } = await supabase.auth.exchangeCodeForSession(params.code);
      if (exchangeErr) return { handled: true, error: exchangeErr.message };
      return { handled: true, error: null };
    }

    if (params.accessToken && params.refreshToken) {
      const { error: sessionErr } = await supabase.auth.setSession({
        access_token: params.accessToken,
        refresh_token: params.refreshToken,
      });
      if (sessionErr) return { handled: true, error: sessionErr.message };
      return { handled: true, error: null };
    }

    return { handled: false, error: null };
  })();

  inFlightCallbacks.set(dedupeKey, task);
  return task;
}

/** Sign in with a provider using the system browser (native) or browser/popup (web). */
export async function signInWithProvider(
  provider: 'google',
): Promise<{ error: string | null }> {
  const supabase = getSupabase();
  const redirectTo = await getOAuthRedirectUri();

  if (Platform.OS === 'web') {
    let inIframe = false;
    try {
      inIframe = typeof window !== 'undefined' && window.self !== window.top;
    } catch {
      inIframe = true;
    }

    if (inIframe && typeof window !== 'undefined') {
      const popup = window.open(
        'about:blank',
        'notesapp_google_oauth',
        'width=520,height=640,popup=yes,resizable=yes,scrollbars=yes',
      );
      if (!popup) {
        return { error: 'Popup was blocked. Please allow popups for this site to sign in with Google.' };
      }

      const { data, error } = await supabase.auth.signInWithOAuth({
        provider,
        options: {
          redirectTo,
          skipBrowserRedirect: true,
          queryParams: { access_type: 'offline', prompt: 'select_account' },
        },
      });
      if (error || !data.url) {
        try {
          popup.close();
        } catch {
          // ignore
        }
        return { error: error?.message ?? 'OAuth did not return a redirect URL.' };
      }
      popup.location.href = data.url;
      return await new Promise<{ error: string | null }>((resolve) => {
        let settled = false;
        const finish = (res: { error: string | null }) => {
          if (settled) return;
          settled = true;
          window.clearInterval(timer);
          window.clearTimeout(safetyTimer);
          resolve(res);
        };
        const timer = window.setInterval(() => {
          let closed = false;
          try {
            closed = popup.closed;
          } catch {
            closed = false;
          }
          if (closed) {
            finish({ error: null });
          }
        }, 400);
        const safetyTimer = window.setTimeout(() => {
          finish({ error: null });
        }, 45_000);
      });
    }

    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo,
        queryParams: { access_type: 'offline', prompt: 'select_account' },
      },
    });
    if (error) return { error: error.message };
    return { error: null };
  }

  // Native: open the system browser; exchange the returned PKCE code or session tokens.
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: {
      redirectTo,
      skipBrowserRedirect: true,
      queryParams: {
        access_type: 'offline',
        prompt: 'select_account',
      },
    },
  });
  if (error) return { error: error.message };
  if (!data.url) return { error: 'OAuth did not return a redirect URL.' };

  const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (result.type !== 'success' || !result.url) {
    const { data: current } = await supabase.auth.getSession();
    if (current.session) {
      return { error: null };
    }
    return { error: 'Sign in was cancelled or did not complete.' };
  }

  const completion = await completeOAuthFromUrl(result.url);
  if (completion.error) {
    return { error: completion.error };
  }
  if (!completion.handled) {
    const { data: current } = await supabase.auth.getSession();
    if (!current.session) {
      return { error: 'Google sign-in did not return an authentication code.' };
    }
  }
  return { error: null };
}
