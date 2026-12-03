import { useEffect, useRef, useState } from 'react';
import { HardDrive, Mail } from 'lucide-react';
import { GlobeView } from './GlobeView';

function GoogleG() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
        fill="#4285F4"
      />
      <path
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
        fill="#34A853"
      />
      <path
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
        fill="#FBBC05"
      />
      <path
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
        fill="#EA4335"
      />
    </svg>
  );
}

function getGlobeSizeForViewport(): number | null {
  if (typeof window === 'undefined') return 244;
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (w < 640 || (w < 960 && h < 540)) return null;
  if (w < 960) return 172;
  if (w < 1200) return 196;
  return 244;
}

export function WelcomeScreen({
  onContinueWithEmail,
  onContinueWithGoogle,
  onContinueLocally,
  isLoading = false,
  error = null,
}: {
  onContinueWithEmail: () => void;
  onContinueWithGoogle: () => void;
  onContinueLocally: () => void;
  isLoading?: boolean;
  error?: string | null;
}) {
  const [globeSize, setGlobeSize] = useState<number | null>(() => getGlobeSizeForViewport());
  const [isShaking, setIsShaking] = useState(false);
  const prevErrorRef = useRef<string | null>(null);

  useEffect(() => {
    const sync = () => {
      setGlobeSize(getGlobeSizeForViewport());
    };
    sync();
    window.addEventListener('resize', sync);
    return () => window.removeEventListener('resize', sync);
  }, []);

  useEffect(() => {
    if (error && error !== prevErrorRef.current) {
      setIsShaking(true);
    }
    prevErrorRef.current = error ?? null;
  }, [error]);

  const authPaneClassName = [
    'editorial-auth-pane',
    isLoading ? 'editorial-auth-pane--loading' : '',
    isShaking ? 'editorial-auth-pane--shake' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="editorial-shell welcome-screen-enter">
      <div className="editorial-main">
        <section className="editorial-hero-pane">
          <div className="editorial-hero-body">
            <h1 className="editorial-hero-title">Ready to be productive?</h1>
            <p className="editorial-hero-desc">
              A calm, local-first workspace for notes, tasks, and agenda.
            </p>
          </div>
        </section>

        <section
          className={authPaneClassName}
          aria-busy={isLoading || undefined}
          onAnimationEnd={(e) => {
            if (e.animationName === 'auth-pane-shake') {
              setIsShaking(false);
            }
          }}
        >
          <div className="welcome-auth-grid">
            {globeSize !== null ? (
              <div className="editorial-visualizer-box">
                <GlobeView size={globeSize} variant="editorial" />
              </div>
            ) : null}

            <div className="editorial-auth-stack">
              <button
                type="button"
                onClick={onContinueWithEmail}
                disabled={isLoading}
                className="welcome-btn welcome-btn-primary"
              >
                <Mail size={18} strokeWidth={2} />
                <span>Continue with Email</span>
              </button>

              <button
                type="button"
                onClick={onContinueWithGoogle}
                disabled={isLoading}
                className="welcome-btn welcome-btn-secondary"
              >
                <GoogleG />
                <span>{isLoading ? 'Connecting to Google…' : 'Continue with Google'}</span>
              </button>

              <div
                aria-hidden="true"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  margin: '2px 0',
                }}
              >
                <div style={{ flex: 1, height: 1, backgroundColor: 'rgba(26, 26, 26, 0.1)' }} />
                <span
                  style={{
                    fontFamily: "var(--font-mono, 'Space Mono', monospace)",
                    fontSize: '0.65rem',
                    color: 'rgba(26, 26, 26, 0.55)',
                    letterSpacing: '0.12em',
                  }}
                >
                  OR
                </span>
                <div style={{ flex: 1, height: 1, backgroundColor: 'rgba(26, 26, 26, 0.1)' }} />
              </div>

              <button
                type="button"
                onClick={onContinueLocally}
                disabled={isLoading}
                className="welcome-btn-text"
              >
                <HardDrive size={15} color="#3b8a57" />
                <span>Try without an account</span>
              </button>

              <p
                style={{
                  margin: '0',
                  color: 'rgba(26, 26, 26, 0.58)',
                  fontSize: '0.75rem',
                  lineHeight: 1.4,
                  textAlign: 'center',
                }}
              >
                Saves locally in this browser. Sign in anytime to sync.
              </p>

              {error ? (
                <div
                  role="alert"
                  style={{
                    color: '#b3352a',
                    fontSize: '0.78rem',
                    textAlign: 'center',
                    marginTop: 4,
                    fontWeight: 500,
                  }}
                >
                  {error}
                </div>
              ) : null}
            </div>
          </div>
        </section>
      </div>

      <footer className="editorial-footer">
        <div>Local-First Architecture</div>
        <div className="editorial-footer-meta">
          <span className="editorial-footer-tags">
            <span>Notes</span>
            <span>Tasks</span>
            <span>Agenda</span>
            <span aria-hidden="true">·</span>
          </span>
          <span>Optional Supabase Sync</span>
        </div>
      </footer>
    </div>
  );
}
