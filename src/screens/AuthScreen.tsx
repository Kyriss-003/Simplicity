import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { ArrowLeft, Eye, EyeOff, Mail } from 'lucide-react';
import { useAuthStore } from '../store/useAuthStore';

export function AuthScreen({
  onBack,
  onContinueLocally,
  initialMode = 'signin',
}: {
  onBack: () => void;
  onContinueLocally?: () => void;
  initialMode?: 'signin' | 'signup';
}) {
  const signInWithEmail = useAuthStore((s) => s.signInWithEmail);
  const signUpWithEmail = useAuthStore((s) => s.signUpWithEmail);
  const supabaseEnabled = useAuthStore((s) => s.supabaseEnabled);
  const error = useAuthStore((s) => s.error);
  const notice = useAuthStore((s) => s.notice);
  const clearMessages = useAuthStore((s) => s.clearMessages);

  const [mode, setMode] = useState<'signin' | 'signup'>(initialMode);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [passwordTouched, setPasswordTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [focusedField, setFocusedField] = useState<string | null>(null);
  const [backHover, setBackHover] = useState(false);
  const [eyeHover, setEyeHover] = useState(false);
  const [primaryHover, setPrimaryHover] = useState(false);
  const [secondaryHover, setSecondaryHover] = useState(false);
  const [isShaking, setIsShaking] = useState(false);
  const prevErrorRef = useRef<string | null>(null);

  useEffect(() => {
    if (error && error !== prevErrorRef.current) {
      setIsShaking(true);
    }
    prevErrorRef.current = error ?? null;
  }, [error]);

  const getPasswordValidationError = (value: string): string | null => {
    if (!value) return 'Password is required.';
    if (!/\S/.test(value)) return 'Password cannot be only whitespace.';
    if (value.length < 6) return `Password must be at least 6 characters (${value.length}/6).`;
    if (value.length > 128) return 'Password must be 128 characters or fewer.';
    return null;
  };

  const passwordError = getPasswordValidationError(password);
  const showPasswordError = passwordTouched && passwordError !== null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setPasswordTouched(true);
    if (getPasswordValidationError(password) !== null) {
      setIsShaking(true);
      return;
    }
    setSubmitting(true);
    try {
      const ok =
        mode === 'signin'
          ? await signInWithEmail(email, password)
          : await signUpWithEmail(email, password, fullName);
      if (!ok) {
        setIsShaking(true);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const inputStyle = (field: string, hasError = false): CSSProperties => ({
    height: 50,
    padding: '0 14px',
    borderRadius: 4,
    border: `1px solid ${
      hasError
        ? '#b3352a'
        : focusedField === field
          ? '#f76f53'
          : 'rgba(26, 26, 26, 0.14)'
    }`,
    backgroundColor: focusedField === field ? '#ffffff' : '#f8f7f4',
    color: '#1a1a1a',
    fontSize: 16,
    fontWeight: 400,
    transition:
      'border-color 180ms cubic-bezier(0.16, 1, 0.3, 1), background-color 180ms cubic-bezier(0.16, 1, 0.3, 1)',
    width: '100%',
  });

  return (
    <div className="editorial-shell welcome-screen-enter">
      <div className="editorial-main">
        <section className="editorial-hero-pane">
          <div className="editorial-hero-top">
            <button
              type="button"
              onClick={onBack}
              onMouseEnter={() => setBackHover(true)}
              onMouseLeave={() => setBackHover(false)}
              aria-label="Back to welcome"
              style={{
                height: 38,
                padding: '0 14px 0 10px',
                borderRadius: 4,
                border: `1px solid ${backHover ? 'rgba(26, 26, 26, 0.35)' : 'rgba(26, 26, 26, 0.14)'}`,
                backgroundColor: backHover ? '#efede7' : 'transparent',
                color: '#1a1a1a',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 13,
                fontWeight: 500,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                transition: 'background-color 160ms ease, border-color 160ms ease',
              }}
            >
              <ArrowLeft size={15} />
              <span>Back</span>
            </button>

            <span className="editorial-metadata">Account · Simplicity</span>
          </div>

          <div className="editorial-hero-body">
            <h1 className="editorial-hero-title" style={{ maxWidth: '11ch' }}>
              {mode === 'signin' ? 'Welcome back.' : 'Create your workspace.'}
            </h1>
            <p className="editorial-hero-desc">
              {supabaseEnabled
                ? mode === 'signin'
                  ? 'Sign in to sync your notes, tasks, and agenda.'
                  : 'Keep your notes, tasks, and agenda synced everywhere.'
                : 'Continue with your local workspace in this browser.'}
            </p>
          </div>

          <div className="editorial-hero-spacer" aria-hidden="true" />
        </section>

        <section
          className={[
            'editorial-auth-pane',
            submitting ? 'editorial-auth-pane--loading' : '',
            isShaking ? 'editorial-auth-pane--shake' : '',
          ]
            .filter(Boolean)
            .join(' ')}
          aria-busy={submitting || undefined}
          onAnimationEnd={(e) => {
            if (e.animationName === 'auth-pane-shake') {
              setIsShaking(false);
            }
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: 380,
              margin: '0 auto',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                marginBottom: 24,
                paddingBottom: 16,
                borderBottom: '1px solid rgba(26, 26, 26, 0.1)',
              }}
            >
              <div
                aria-hidden="true"
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 4,
                  backgroundColor: '#f8f7f4',
                  border: '1px solid rgba(26, 26, 26, 0.12)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <Mail size={18} color="#f76f53" />
              </div>
              <div>
                <div
                  style={{
                    fontFamily: "var(--font-display, 'Cormorant Garamond', Georgia, serif)",
                    fontSize: 24,
                    fontWeight: 600,
                    lineHeight: 1.1,
                    color: '#1a1a1a',
                  }}
                >
                  {mode === 'signin' ? 'Email Sign In' : 'New Account'}
                </div>
                <div style={{ fontSize: 13, color: 'rgba(26, 26, 26, 0.6)', marginTop: 2 }}>
                  {mode === 'signin' ? 'Enter your credentials below' : 'Set up your personal workspace'}
                </div>
              </div>
            </div>

            <form
              onSubmit={handleSubmit}
              style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 14 }}
            >
              {mode === 'signup' ? (
                <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <span
                    style={{
                      fontFamily: "var(--font-mono, 'Space Mono', monospace)",
                      fontSize: '0.68rem',
                      textTransform: 'uppercase',
                      letterSpacing: '0.12em',
                      color: 'rgba(26, 26, 26, 0.65)',
                    }}
                  >
                    Name
                  </span>
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    onFocus={() => setFocusedField('fullName')}
                    onBlur={() => setFocusedField(null)}
                    placeholder="Your name"
                    style={inputStyle('fullName')}
                  />
                </label>
              ) : null}

              <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span
                  style={{
                    fontFamily: "var(--font-mono, 'Space Mono', monospace)",
                    fontSize: '0.68rem',
                    textTransform: 'uppercase',
                    letterSpacing: '0.12em',
                    color: 'rgba(26, 26, 26, 0.65)',
                  }}
                >
                  Email
                </span>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  onFocus={() => setFocusedField('email')}
                  onBlur={() => setFocusedField(null)}
                  placeholder="you@example.com"
                  required
                  autoFocus
                  style={inputStyle('email')}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span
                  style={{
                    fontFamily: "var(--font-mono, 'Space Mono', monospace)",
                    fontSize: '0.68rem',
                    textTransform: 'uppercase',
                    letterSpacing: '0.12em',
                    color: 'rgba(26, 26, 26, 0.65)',
                  }}
                >
                  Password
                </span>
                <div style={{ position: 'relative', width: '100%' }}>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (!passwordTouched && e.target.value.length > 0) {
                        setPasswordTouched(true);
                      }
                    }}
                    onFocus={() => setFocusedField('password')}
                    onBlur={() => {
                      setFocusedField(null);
                      if (password.length > 0) {
                        setPasswordTouched(true);
                      }
                    }}
                    placeholder="At least 6 characters"
                    required
                    minLength={6}
                    maxLength={128}
                    pattern="(?=.*\S).{6,128}"
                    title="Password must be 6–128 characters and cannot be only spaces."
                    autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                    aria-invalid={showPasswordError}
                    aria-describedby="auth-password-validation"
                    style={{
                      ...inputStyle('password', showPasswordError),
                      paddingRight: 44,
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setEyeHover(true)}
                    onMouseLeave={() => setEyeHover(false)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                    title={showPassword ? 'Hide password' : 'Show password'}
                    style={{
                      position: 'absolute',
                      right: 8,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      width: 34,
                      height: 34,
                      borderRadius: 4,
                      border: 'none',
                      backgroundColor: eyeHover ? 'rgba(26, 26, 26, 0.06)' : 'transparent',
                      color: showPassword ? '#1a1a1a' : 'rgba(26, 26, 26, 0.55)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                      transition: 'background-color 150ms ease, color 150ms ease',
                    }}
                  >
                    {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
                {showPasswordError ? (
                  <span
                    id="auth-password-validation"
                    role="alert"
                    style={{ fontSize: 12, color: '#b3352a' }}
                  >
                    {passwordError}
                  </span>
                ) : password.length >= 6 && /\S/.test(password) ? (
                  <span
                    id="auth-password-validation"
                    style={{ fontSize: 12, color: '#276a3a' }}
                  >
                    Valid password length ({password.length} characters)
                  </span>
                ) : mode === 'signup' ? (
                  <span
                    id="auth-password-validation"
                    style={{ fontSize: 12, color: 'rgba(26, 26, 26, 0.6)' }}
                  >
                    Minimum 6 non-whitespace characters (up to 128).
                  </span>
                ) : null}
              </label>

              {error ? (
                <div role="alert" style={{ color: '#b3352a', fontSize: 13, textAlign: 'center' }}>
                  {error}
                </div>
              ) : null}
              {notice ? (
                <div role="status" style={{ color: '#276a3a', fontSize: 13, textAlign: 'center' }}>
                  {notice}
                </div>
              ) : null}

              <button
                type="submit"
                disabled={submitting}
                onMouseEnter={() => setPrimaryHover(true)}
                onMouseLeave={() => setPrimaryHover(false)}
                style={{
                  height: 54,
                  borderRadius: 4,
                  border: 'none',
                  backgroundColor: primaryHover && !submitting ? '#2b2b2b' : '#1a1a1a',
                  color: '#f8f7f4',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: submitting ? 'default' : 'pointer',
                  opacity: submitting ? 0.72 : 1,
                  marginTop: 6,
                  fontSize: '0.95rem',
                  fontWeight: 600,
                  whiteSpace: 'nowrap',
                  transition:
                    'background-color 180ms cubic-bezier(0.16, 1, 0.3, 1), transform 180ms cubic-bezier(0.16, 1, 0.3, 1)',
                  transform: primaryHover && !submitting ? 'translateY(-1px)' : 'translateY(0)',
                }}
              >
                {submitting
                  ? mode === 'signin'
                    ? 'Signing in…'
                    : 'Creating account…'
                  : mode === 'signin'
                    ? 'Sign In'
                    : 'Create Account'}
              </button>
            </form>

            <button
              type="button"
              onClick={() => {
                clearMessages();
                setPasswordTouched(false);
                setMode((m) => (m === 'signin' ? 'signup' : 'signin'));
              }}
              onMouseEnter={() => setSecondaryHover(true)}
              onMouseLeave={() => setSecondaryHover(false)}
              style={{
                width: '100%',
                height: 50,
                borderRadius: 4,
                border: '1px solid rgba(26, 26, 26, 0.08)',
                backgroundColor: secondaryHover ? '#e8e7e4' : '#f1f1f1',
                color: '#1a1a1a',
                cursor: 'pointer',
                marginTop: 12,
                fontSize: '0.9rem',
                fontWeight: 600,
                whiteSpace: 'nowrap',
                transition: 'background-color 180ms cubic-bezier(0.16, 1, 0.3, 1)',
              }}
            >
              {mode === 'signin' ? 'Create an account' : 'Already have an account? Sign in'}
            </button>

            {onContinueLocally ? (
              <button
                type="button"
                onClick={onContinueLocally}
                style={{
                  marginTop: 14,
                  border: 'none',
                  backgroundColor: 'transparent',
                  color: 'rgba(26, 26, 26, 0.65)',
                  fontSize: 13,
                  fontWeight: 500,
                  cursor: 'pointer',
                  padding: '8px 12px',
                  borderRadius: 4,
                  textDecoration: 'underline',
                  textUnderlineOffset: 3,
                }}
              >
                Try locally without an account
              </button>
            ) : null}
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
