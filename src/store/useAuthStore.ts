import type { User } from '@supabase/supabase-js';
import { create } from 'zustand';
import { startWorkspaceSync, stopWorkspaceSync } from '../db/supabaseSync';
import {
  OAUTH_POPUP_NAME,
  OAUTH_SAME_TAB_KEY,
  getOAuthPayloadKey,
  parseOAuthCallbackPayload,
} from '../lib/oauthCallback';
import { getSupabase, isSupabaseConfigured } from '../lib/supabase';

const AUTH_KEY = 'simplicity_local_session_v1';

export interface LocalUser {
  id: string;
  email: string;
  fullName: string;
  provider: 'email' | 'google' | 'local';
}

export type AuthView = 'welcome' | 'signin' | 'signup';

export interface AuthState {
  user: LocalUser | null;
  authView: AuthView;
  returnToLocalOnBack: boolean;
  isLoading: boolean;
  isOAuthPending: boolean;
  error: string | null;
  notice: string | null;
  supabaseEnabled: boolean;
  initialize: () => void;
  setAuthView: (view: AuthView) => void;
  openAccountCreation: () => void;
  cancelAccountCreation: () => void;
  continueLocally: () => void;
  signInWithEmail: (email: string, password: string) => Promise<boolean>;
  signUpWithEmail: (email: string, password: string, fullName?: string) => Promise<boolean>;
  signInWithGoogle: () => Promise<boolean>;
  completeOAuthCallback: (payload: unknown) => Promise<boolean>;
  cancelOAuthPending: () => void;
  signOut: () => Promise<void>;
  clearMessages: () => void;
}

function mapSupabaseUser(user: User): LocalUser {
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const providerRaw = String(user.app_metadata?.provider ?? 'email');
  const provider: LocalUser['provider'] = providerRaw === 'google' ? 'google' : 'email';
  const email = user.email ?? '';
  const fullName =
    (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
    (typeof meta.name === 'string' && meta.name.trim()) ||
    email.split('@')[0] ||
    'User';
  return {
    id: user.id,
    email,
    fullName,
    provider,
  };
}

const OAUTH_SEARCH_PARAMS = ['code', 'sb_flow_id', 'state', 'error', 'error_code', 'error_description'];
const OAUTH_HASH_PARAMS = [
  'access_token',
  'refresh_token',
  'expires_in',
  'expires_at',
  'token_type',
  'provider_token',
  'provider_refresh_token',
  'error',
  'error_code',
  'error_description',
];

function extractAndCleanOAuthUrlError(): string | null {
  if (typeof window === 'undefined') return null;
  const search = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const rawError =
    search.get('error_description') ||
    hash.get('error_description') ||
    search.get('error') ||
    hash.get('error');

  if (!rawError) return null;

  OAUTH_SEARCH_PARAMS.forEach((k) => search.delete(k));
  OAUTH_HASH_PARAMS.forEach((k) => hash.delete(k));
  const nextSearch = search.toString();
  const nextHash = hash.toString();
  const nextUrl =
    window.location.pathname +
    (nextSearch ? `?${nextSearch}` : '') +
    (nextHash ? `#${nextHash}` : '');
  window.history.replaceState({}, document.title, nextUrl);

  return rawError.replace(/\+/g, ' ');
}

function cleanOAuthParamsFromUrl(): void {
  if (typeof window === 'undefined') return;
  const search = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  let changed = false;

  OAUTH_SEARCH_PARAMS.forEach((k) => {
    if (search.has(k)) {
      search.delete(k);
      changed = true;
    }
  });
  OAUTH_HASH_PARAMS.forEach((k) => {
    if (hash.has(k)) {
      hash.delete(k);
      changed = true;
    }
  });

  if (!changed) return;
  const nextSearch = search.toString();
  const nextHash = hash.toString();
  const nextUrl =
    window.location.pathname +
    (nextSearch ? `?${nextSearch}` : '') +
    (nextHash ? `#${nextHash}` : '');
  window.history.replaceState({}, document.title, nextUrl);
}

function formatOAuthErrorMessage(raw: string): string {
  const lower = raw.toLowerCase();
  if (lower.includes('provider is not enabled') || lower.includes('unsupported provider')) {
    return 'Google sign-in is not enabled in your Supabase project authentication settings.';
  }
  if (lower.includes('access_denied')) {
    return 'Google sign-in was cancelled.';
  }
  return raw;
}

function isEmbeddedIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function safeStorageGet(key: string): string | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageSet(key: string, value: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(key, value);
  } catch {
    // ignore storage quota/privacy restrictions
  }
}

function safeStorageRemove(key: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore storage restrictions
  }
}

function safeSessionStorageSet(key: string, value: string): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(key, value);
  } catch {
    // ignore sessionStorage restrictions
  }
}

function safeSessionStorageRemove(key: string): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.removeItem(key);
  } catch {
    // ignore sessionStorage restrictions
  }
}

function loadStoredLocalSession(): LocalUser | null {
  try {
    const raw = safeStorageGet(AUTH_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocalUser>;
    if (parsed && typeof parsed.id === 'string' && typeof parsed.provider === 'string') {
      return {
        id: parsed.id,
        email: typeof parsed.email === 'string' ? parsed.email : '',
        fullName: typeof parsed.fullName === 'string' ? parsed.fullName : 'Local Workspace',
        provider:
          parsed.provider === 'google' || parsed.provider === 'email' || parsed.provider === 'local'
            ? parsed.provider
            : 'local',
      };
    }
  } catch {
    // ignore corrupted session
  }
  return null;
}

function createLocalOnlyUser(): LocalUser {
  return {
    id: 'local_workspace',
    email: 'Local browser storage · No account',
    fullName: 'Local Workspace',
    provider: 'local',
  };
}

let initializedOnce = false;
let authSubscription: { unsubscribe: () => void } | null = null;
let activeOAuthCleanup: (() => void) | null = null;
let activeOAuthWaiter: ((ok: boolean) => void) | null = null;
const processedOAuthCallbacks = new Map<string, Promise<boolean>>();

function resolveActiveOAuthWaiter(ok: boolean): void {
  if (activeOAuthWaiter) {
    const resolve = activeOAuthWaiter;
    activeOAuthWaiter = null;
    resolve(ok);
  }
  if (activeOAuthCleanup) {
    const cleanup = activeOAuthCleanup;
    activeOAuthCleanup = null;
    cleanup();
  }
}

function withAuthTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out. Please try again.`));
    }, ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  authView: 'welcome',
  returnToLocalOnBack: false,
  isLoading: true,
  isOAuthPending: false,
  error: null,
  notice: null,
  supabaseEnabled: isSupabaseConfigured(),

  clearMessages: () => set({ error: null, notice: null }),

  setAuthView: (view) => set({ authView: view, error: null, notice: null }),

  cancelOAuthPending: () => {
    resolveActiveOAuthWaiter(false);
    if (get().isOAuthPending) {
      set({ isOAuthPending: false });
    }
  },

  openAccountCreation: () => {
    resolveActiveOAuthWaiter(false);
    stopWorkspaceSync(true);
    safeStorageRemove(AUTH_KEY);
    set({
      user: null,
      authView: 'signup',
      returnToLocalOnBack: true,
      isLoading: false,
      isOAuthPending: false,
      error: null,
      notice: null,
    });
  },

  cancelAccountCreation: () => {
    const { returnToLocalOnBack, continueLocally } = get();
    if (returnToLocalOnBack) {
      continueLocally();
      return;
    }
    set({ authView: 'welcome', error: null, notice: null });
  },

  continueLocally: () => {
    resolveActiveOAuthWaiter(false);
    stopWorkspaceSync(true);
    const localUser = createLocalOnlyUser();
    safeStorageSet(AUTH_KEY, JSON.stringify(localUser));
    set({
      user: localUser,
      authView: 'welcome',
      returnToLocalOnBack: false,
      isLoading: false,
      isOAuthPending: false,
      error: null,
      notice: null,
    });
  },

  initialize: () => {
    if (initializedOnce) return;
    initializedOnce = true;

    const supabase = getSupabase();
    if (!supabase) {
      const stored = loadStoredLocalSession();
      set({ user: stored, isLoading: false, error: null, supabaseEnabled: false });
      return;
    }

    const urlOAuthError = extractAndCleanOAuthUrlError();

    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (session?.user) {
        cleanOAuthParamsFromUrl();
        safeStorageRemove(AUTH_KEY);
        safeSessionStorageRemove(OAUTH_SAME_TAB_KEY);
        const mapped = mapSupabaseUser(session.user);
        set({
          user: mapped,
          isLoading: false,
          isOAuthPending: false,
          error: null,
          notice: null,
          supabaseEnabled: true,
        });
        resolveActiveOAuthWaiter(true);
        startWorkspaceSync(mapped.id);
      } else {
        stopWorkspaceSync(true);
        const currentUser = get().user;
        const storedLocal = loadStoredLocalSession();
        if (
          event !== 'SIGNED_OUT' &&
          !urlOAuthError &&
          (currentUser?.provider === 'local' || storedLocal?.provider === 'local')
        ) {
          set({
            user: currentUser?.provider === 'local' ? currentUser : storedLocal,
            isLoading: false,
            supabaseEnabled: true,
          });
          return;
        }
        if (currentUser?.provider === 'local' && storedLocal?.provider === 'local') {
          set({
            user: currentUser,
            isLoading: false,
            supabaseEnabled: true,
          });
          return;
        }
        set({ user: null, isLoading: false, supabaseEnabled: true });
      }
    });
    authSubscription = listener.subscription;

    void withAuthTimeout(
      Promise.all([supabase.auth.initialize(), supabase.auth.getSession()]),
      12_000,
      'Session restore'
    )
      .then(([initResult, sessionResult]) => {
        const { data, error } = sessionResult;
        const effectiveError = error ?? initResult?.error ?? null;

        if (data.session?.user) {
          cleanOAuthParamsFromUrl();
          safeStorageRemove(AUTH_KEY);
          safeSessionStorageRemove(OAUTH_SAME_TAB_KEY);
          const mapped = mapSupabaseUser(data.session.user);
          set({
            user: mapped,
            isLoading: false,
            isOAuthPending: false,
            error: null,
            notice: null,
            supabaseEnabled: true,
          });
          resolveActiveOAuthWaiter(true);
          startWorkspaceSync(mapped.id);
          return;
        }

        if (effectiveError) {
          cleanOAuthParamsFromUrl();
          set({
            user: null,
            isLoading: false,
            isOAuthPending: false,
            error: formatOAuthErrorMessage(effectiveError.message),
            supabaseEnabled: true,
          });
          return;
        }

        const storedLocal = !urlOAuthError ? loadStoredLocalSession() : null;
        if (storedLocal?.provider === 'local') {
          set({
            user: storedLocal,
            isLoading: false,
            isOAuthPending: false,
            error: null,
            supabaseEnabled: true,
          });
          return;
        }
        set({
          user: null,
          isLoading: false,
          isOAuthPending: false,
          error: urlOAuthError ? formatOAuthErrorMessage(urlOAuthError) : null,
          supabaseEnabled: true,
        });
      })
      .catch((err) => {
        set({
          user: null,
          isLoading: false,
          isOAuthPending: false,
          error: err instanceof Error ? err.message : 'Unable to restore session.',
          supabaseEnabled: true,
        });
      });
  },

  completeOAuthCallback: async (rawPayload) => {
    const payload = parseOAuthCallbackPayload(rawPayload);
    if (!payload) return false;

    const dedupeKey = getOAuthPayloadKey(payload);
    const existing = processedOAuthCallbacks.get(dedupeKey);
    if (existing) {
      return existing;
    }

    const task = (async (): Promise<boolean> => {
      if (activeOAuthCleanup) {
        activeOAuthCleanup();
        activeOAuthCleanup = null;
      }

      if (payload.error || payload.errorDescription) {
        const message = formatOAuthErrorMessage(
          payload.errorDescription || payload.error || 'Google sign-in failed.'
        );
        set({
          isLoading: false,
          isOAuthPending: false,
          error: message,
          notice: null,
        });
        resolveActiveOAuthWaiter(false);
        return false;
      }

      const supabase = getSupabase();
      if (!supabase) {
        set({ isLoading: false, isOAuthPending: false });
        resolveActiveOAuthWaiter(false);
        return false;
      }

      const applySessionUser = (supaUser: User): boolean => {
        cleanOAuthParamsFromUrl();
        safeStorageRemove(AUTH_KEY);
        safeSessionStorageRemove(OAUTH_SAME_TAB_KEY);
        const mapped = mapSupabaseUser(supaUser);
        set({
          user: mapped,
          isOAuthPending: false,
          isLoading: false,
          error: null,
          notice: null,
        });
        resolveActiveOAuthWaiter(true);
        startWorkspaceSync(mapped.id);
        return true;
      };

      try {
        if (payload.code) {
          const { data: sessionData, error: exchangeErr } = await withAuthTimeout(
            supabase.auth.exchangeCodeForSession(
              payload.code,
              payload.flowId ? { flowId: payload.flowId } : undefined
            ),
            15_000,
            'Google sign-in'
          );
          if (exchangeErr) {
            // Check whether onAuthStateChange or another tab already established the session
            const { data: current } = await supabase.auth.getSession();
            if (current.session?.user) {
              return applySessionUser(current.session.user);
            }
            set({
              isLoading: false,
              isOAuthPending: false,
              error: formatOAuthErrorMessage(exchangeErr.message),
              notice: null,
            });
            resolveActiveOAuthWaiter(false);
            return false;
          }
          if (sessionData.user) {
            return applySessionUser(sessionData.user);
          }
          const { data: current } = await supabase.auth.getSession();
          if (current.session?.user) {
            return applySessionUser(current.session.user);
          }
          set({ isLoading: false, isOAuthPending: false });
          resolveActiveOAuthWaiter(false);
          return false;
        }

        if (payload.accessToken && payload.refreshToken) {
          const { data: sessionData, error: sessionErr } = await withAuthTimeout(
            supabase.auth.setSession({
              access_token: payload.accessToken,
              refresh_token: payload.refreshToken,
            }),
            15_000,
            'Google sign-in'
          );
          if (sessionErr) {
            const { data: current } = await supabase.auth.getSession();
            if (current.session?.user) {
              return applySessionUser(current.session.user);
            }
            set({
              isLoading: false,
              isOAuthPending: false,
              error: formatOAuthErrorMessage(sessionErr.message),
              notice: null,
            });
            resolveActiveOAuthWaiter(false);
            return false;
          }
          if (sessionData.user) {
            return applySessionUser(sessionData.user);
          }
          const { data: current } = await supabase.auth.getSession();
          if (current.session?.user) {
            return applySessionUser(current.session.user);
          }
          set({ isLoading: false, isOAuthPending: false });
          resolveActiveOAuthWaiter(false);
          return false;
        }

        const { data: current } = await supabase.auth.getSession();
        if (current.session?.user) {
          return applySessionUser(current.session.user);
        }

        set({
          isLoading: false,
          isOAuthPending: false,
          error: 'Google sign-in did not return an authentication code.',
          notice: null,
        });
        resolveActiveOAuthWaiter(false);
        return false;
      } catch (err) {
        const { data: current } = await supabase.auth.getSession().catch(() => ({
          data: { session: null },
        }));
        if (current.session?.user) {
          return applySessionUser(current.session.user);
        }
        set({
          isLoading: false,
          isOAuthPending: false,
          error: err instanceof Error ? err.message : 'Google sign-in failed.',
          notice: null,
        });
        resolveActiveOAuthWaiter(false);
        return false;
      }
    })();

    processedOAuthCallbacks.set(dedupeKey, task);
    return task;
  },

  signInWithEmail: async (email, password) => {
    const trimmed = email.trim();
    if (!trimmed || !trimmed.includes('@')) {
      set({ error: 'Please enter a valid email address.', notice: null });
      return false;
    }
    if (password.length < 6) {
      set({ error: 'Password must be at least 6 characters.', notice: null });
      return false;
    }

    const supabase = getSupabase();
    if (supabase) {
      set({ error: null, notice: null });
      const { data, error } = await supabase.auth.signInWithPassword({
        email: trimmed,
        password,
      });
      if (error) {
        set({ error: error.message, notice: null });
        return false;
      }
      if (data.user) {
        safeStorageRemove(AUTH_KEY);
        const mapped = mapSupabaseUser(data.user);
        set({ user: mapped, error: null, notice: null, isLoading: false });
        startWorkspaceSync(mapped.id);
      }
      return true;
    }

    const user: LocalUser = {
      id: `user_${btoa(trimmed).slice(0, 12)}`,
      email: trimmed,
      fullName: trimmed.split('@')[0] || 'User',
      provider: 'email',
    };
    safeStorageSet(AUTH_KEY, JSON.stringify(user));
    set({ user, error: null, notice: null, isLoading: false });
    return true;
  },

  signUpWithEmail: async (email, password, fullName) => {
    const trimmed = email.trim();
    if (!trimmed || !trimmed.includes('@')) {
      set({ error: 'Please enter a valid email address.', notice: null });
      return false;
    }
    if (password.length < 6) {
      set({ error: 'Password must be at least 6 characters.', notice: null });
      return false;
    }
    const cleanName = fullName?.trim() || trimmed.split('@')[0] || 'User';

    const supabase = getSupabase();
    if (supabase) {
      set({ error: null, notice: null });
      const { data, error } = await supabase.auth.signUp({
        email: trimmed,
        password,
        options: {
          data: { full_name: cleanName },
          emailRedirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
        },
      });
      if (error) {
        set({ error: error.message, notice: null });
        return false;
      }
      if (data.session?.user) {
        safeStorageRemove(AUTH_KEY);
        const mapped = mapSupabaseUser(data.session.user);
        set({ user: mapped, error: null, notice: null, isLoading: false });
        startWorkspaceSync(mapped.id);
        return true;
      }
      set({
        error: null,
        notice: 'Check your email inbox to confirm your account, then sign in.',
      });
      return true;
    }

    const user: LocalUser = {
      id: `user_${btoa(trimmed).slice(0, 12)}`,
      email: trimmed,
      fullName: cleanName,
      provider: 'email',
    };
    safeStorageSet(AUTH_KEY, JSON.stringify(user));
    set({ user, error: null, notice: null, isLoading: false });
    return true;
  },

  signInWithGoogle: async () => {
    const supabase = getSupabase();
    if (supabase && typeof window !== 'undefined') {
      resolveActiveOAuthWaiter(false);

      set({ isOAuthPending: true, error: null, notice: null });

      const origin = window.location.origin;
      const isHttpOrigin = origin.startsWith('http://') || origin.startsWith('https://');
      const redirectTo = isHttpOrigin ? `${origin}/auth/callback` : origin;

      const inIframe = isEmbeddedIframe();
      if (!inIframe) {
        safeSessionStorageSet(OAUTH_SAME_TAB_KEY, '1');
        try {
          const { error } = await withAuthTimeout(
            supabase.auth.signInWithOAuth({
              provider: 'google',
              options: {
                redirectTo,
                queryParams: {
                  access_type: 'offline',
                  prompt: 'select_account',
                },
              },
            }),
            15_000,
            'Google sign-in'
          );
          if (error) {
            safeSessionStorageRemove(OAUTH_SAME_TAB_KEY);
            set({
              isOAuthPending: false,
              error: formatOAuthErrorMessage(error.message),
              notice: null,
            });
            return false;
          }
          return true;
        } catch (err) {
          safeSessionStorageRemove(OAUTH_SAME_TAB_KEY);
          set({
            isOAuthPending: false,
            error: err instanceof Error ? err.message : 'Could not start Google sign-in.',
            notice: null,
          });
          return false;
        }
      }

      // Embedded iframe (e.g. AI Studio preview): Google blocks X-Frame-Options in iframes,
      // so open the OAuth provider URL in a popup. AuthGate owns the persistent postMessage,
      // BroadcastChannel, and localStorage listeners and routes callbacks into completeOAuthCallback.
      const width = 520;
      const height = 640;
      const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
      const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
      const popup = window.open(
        'about:blank',
        OAUTH_POPUP_NAME,
        `width=${width},height=${height},left=${left},top=${top},popup=yes,resizable=yes,scrollbars=yes`
      );

      if (!popup) {
        set({
          isOAuthPending: false,
          error: 'Popup was blocked. Please allow popups for this site to sign in with Google.',
          notice: null,
        });
        return false;
      }

      let oauthUrl: string | undefined;
      try {
        const { data, error } = await withAuthTimeout(
          supabase.auth.signInWithOAuth({
            provider: 'google',
            options: {
              redirectTo,
              skipBrowserRedirect: true,
              queryParams: {
                access_type: 'offline',
                prompt: 'select_account',
              },
            },
          }),
          15_000,
          'Google sign-in'
        );

        if (error || !data?.url) {
          try {
            popup.close();
          } catch {
            // ignore
          }
          set({
            isOAuthPending: false,
            error: formatOAuthErrorMessage(error?.message ?? 'Could not start Google sign-in.'),
            notice: null,
          });
          return false;
        }
        oauthUrl = data.url;
      } catch (err) {
        try {
          popup.close();
        } catch {
          // ignore
        }
        set({
          isOAuthPending: false,
          error: err instanceof Error ? err.message : 'Could not start Google sign-in.',
          notice: null,
        });
        return false;
      }

      try {
        popup.location.replace(oauthUrl);
      } catch {
        popup.location.href = oauthUrl;
      }

      return await new Promise<boolean>((resolve) => {
        let settled = false;
        let pollTimer: number | null = null;
        let closeGraceTimer: number | null = null;
        let uiTimeoutTimer: number | null = null;

        const clearTimers = () => {
          if (pollTimer !== null) {
            window.clearInterval(pollTimer);
            pollTimer = null;
          }
          if (closeGraceTimer !== null) {
            window.clearTimeout(closeGraceTimer);
            closeGraceTimer = null;
          }
          if (uiTimeoutTimer !== null) {
            window.clearTimeout(uiTimeoutTimer);
            uiTimeoutTimer = null;
          }
        };

        const finish = (ok: boolean) => {
          if (settled) return;
          settled = true;
          clearTimers();
          if (activeOAuthWaiter === finish) {
            activeOAuthWaiter = null;
          }
          if (activeOAuthCleanup === clearTimers) {
            activeOAuthCleanup = null;
          }
          resolve(ok);
        };

        activeOAuthWaiter = finish;
        activeOAuthCleanup = clearTimers;

        pollTimer = window.setInterval(() => {
          let isClosed = false;
          try {
            isClosed = popup.closed;
          } catch {
            isClosed = false;
          }
          if (isClosed && closeGraceTimer === null) {
            if (pollTimer !== null) {
              window.clearInterval(pollTimer);
              pollTimer = null;
            }
            // Wait briefly so postMessage/BroadcastChannel can arrive before resetting UI state.
            // AuthGate keeps its listeners active even after this timer fires.
            closeGraceTimer = window.setTimeout(() => {
              if (get().isOAuthPending) {
                set({ isOAuthPending: false });
              }
              finish(Boolean(get().user));
            }, 800);
          }
        }, 400);

        uiTimeoutTimer = window.setTimeout(() => {
          if (get().isOAuthPending) {
            set({ isOAuthPending: false });
          }
          finish(Boolean(get().user));
        }, 45_000);
      });
    }

    const user: LocalUser = {
      id: 'local_workspace',
      email: 'workspace@simplicity.local',
      fullName: 'Workspace',
      provider: 'google',
    };
    safeStorageSet(AUTH_KEY, JSON.stringify(user));
    set({ user, error: null, notice: null, isLoading: false, isOAuthPending: false });
    return true;
  },

  signOut: async () => {
    resolveActiveOAuthWaiter(false);
    stopWorkspaceSync(true);
    safeStorageRemove(AUTH_KEY);
    safeSessionStorageRemove(OAUTH_SAME_TAB_KEY);
    const supabase = getSupabase();
    if (supabase) {
      await supabase.auth.signOut().catch(() => undefined);
    }
    set({
      user: null,
      authView: 'welcome',
      returnToLocalOnBack: false,
      error: null,
      notice: null,
      isLoading: false,
      isOAuthPending: false,
    });
  },
}));

export function cleanupAuthSubscription(): void {
  resolveActiveOAuthWaiter(false);
  if (authSubscription) {
    authSubscription.unsubscribe();
    authSubscription = null;
  }
  initializedOnce = false;
}
