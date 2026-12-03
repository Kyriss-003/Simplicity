import { useEffect, type ReactNode } from 'react';
import {
  OAUTH_BROADCAST_CHANNEL,
  OAUTH_STORAGE_KEY,
  isFreshStoredOAuthPayload,
  isTrustedCallbackOrigin,
  parseOAuthCallbackPayload,
} from '../lib/oauthCallback';
import { useAuthStore } from '../store/useAuthStore';
import { WelcomeScreen } from './welcome/WelcomeScreen';
import { AuthScreen } from '../screens/AuthScreen';

export function AuthGate({ children }: { children: ReactNode }) {
  const user = useAuthStore((s) => s.user);
  const authView = useAuthStore((s) => s.authView);
  const returnToLocalOnBack = useAuthStore((s) => s.returnToLocalOnBack);
  const isLoading = useAuthStore((s) => s.isLoading);
  const isOAuthPending = useAuthStore((s) => s.isOAuthPending);
  const error = useAuthStore((s) => s.error);
  const initialize = useAuthStore((s) => s.initialize);
  const setAuthView = useAuthStore((s) => s.setAuthView);
  const cancelAccountCreation = useAuthStore((s) => s.cancelAccountCreation);
  const continueLocally = useAuthStore((s) => s.continueLocally);
  const signInWithGoogle = useAuthStore((s) => s.signInWithGoogle);
  const completeOAuthCallback = useAuthStore((s) => s.completeOAuthCallback);
  const cancelOAuthPending = useAuthStore((s) => s.cancelOAuthPending);

  useEffect(() => {
    initialize();
  }, [initialize]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const consumeStoredCallback = () => {
      try {
        if (typeof localStorage === 'undefined') return;
        const raw = localStorage.getItem(OAUTH_STORAGE_KEY);
        if (!raw) return;
        localStorage.removeItem(OAUTH_STORAGE_KEY);
        const parsed = parseOAuthCallbackPayload(JSON.parse(raw));
        if (parsed && isFreshStoredOAuthPayload(parsed)) {
          void completeOAuthCallback(parsed);
        }
      } catch {
        // ignore storage restrictions or malformed payload
      }
    };

    const onMessage = (event: MessageEvent) => {
      if (!isTrustedCallbackOrigin(event.origin, window.location.origin)) return;
      const payload = parseOAuthCallbackPayload(event.data);
      if (payload) {
        void completeOAuthCallback(payload);
      }
    };

    const onStorage = (event: StorageEvent) => {
      if (event.key !== OAUTH_STORAGE_KEY || !event.newValue) return;
      try {
        const payload = parseOAuthCallbackPayload(JSON.parse(event.newValue));
        if (payload) {
          try {
            localStorage.removeItem(OAUTH_STORAGE_KEY);
          } catch {
            // ignore
          }
          void completeOAuthCallback(payload);
        }
      } catch {
        // ignore malformed payload
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        consumeStoredCallback();
      }
    };

    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        cancelOAuthPending();
      }
      consumeStoredCallback();
    };

    window.addEventListener('message', onMessage);
    window.addEventListener('storage', onStorage);
    window.addEventListener('focus', consumeStoredCallback);
    window.addEventListener('pageshow', onPageShow);
    document.addEventListener('visibilitychange', onVisibilityChange);

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        channel = new BroadcastChannel(OAUTH_BROADCAST_CHANNEL);
        channel.onmessage = (event: MessageEvent) => {
          const payload = parseOAuthCallbackPayload(event.data);
          if (payload) {
            void completeOAuthCallback(payload);
          }
        };
      } catch {
        channel = null;
      }
    }

    consumeStoredCallback();

    return () => {
      window.removeEventListener('message', onMessage);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', consumeStoredCallback);
      window.removeEventListener('pageshow', onPageShow);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (channel) {
        try {
          channel.close();
        } catch {
          // ignore
        }
        channel = null;
      }
    };
  }, [completeOAuthCallback, cancelOAuthPending]);

  if (isLoading) {
    return (
      <div
        style={{
          height: '100%',
          width: '100%',
          backgroundColor: '#f8f7f4',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: '#1a1a1a',
          fontFamily: "var(--font-mono, 'Space Mono', monospace)",
          fontSize: 12,
          letterSpacing: '0.14em',
          textTransform: 'uppercase',
        }}
      >
        Loading Simplicity…
      </div>
    );
  }

  if (!user) {
    if (authView === 'signin' || authView === 'signup') {
      return (
        <AuthScreen
          key={authView}
          initialMode={authView}
          onBack={cancelAccountCreation}
          onContinueLocally={returnToLocalOnBack ? undefined : continueLocally}
        />
      );
    }
    return (
      <WelcomeScreen
        onContinueWithEmail={() => setAuthView('signin')}
        onContinueWithGoogle={() => {
          void signInWithGoogle();
        }}
        onContinueLocally={continueLocally}
        isLoading={isOAuthPending}
        error={error}
      />
    );
  }

  return <>{children}</>;
}
