import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { BrandMark } from '../components/ui/BrandMark';
import { useAuth } from '../context/AuthContext';
import { Link } from 'react-router-dom';

function getSafeRedirectPath(location) {
  const target = location.state?.from?.pathname;
  if (typeof target === 'string' && target.startsWith('/') && !target.startsWith('//')) {
    return target;
  }
  return '/dashboard';
}

export function LoginPage() {
  const { login, logoutNotice } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting) return;

    const trimmedIdentifier = identifier.trim();
    if (!trimmedIdentifier || !password) {
      setErrorMessage('Please enter your email or phone and password.');
      return;
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setErrorMessage("You're offline. Connect to the internet to sign in.");
      return;
    }

    setErrorMessage('');
    setSubmitting(true);

    try {
      const credentials = trimmedIdentifier.includes('@')
        ? { email: trimmedIdentifier, password }
        : { phone: trimmedIdentifier, password };

      await login(credentials);
      navigate(getSafeRedirectPath(location), { replace: true });
    } catch (error) {
      const status = error?.response?.status;
      if (!error?.response) {
        setErrorMessage(
          'Unable to reach the server. Check your internet connection and try again.'
        );
      } else if (status === 400 || status === 401) {
        setErrorMessage(
          error?.response?.data?.message ||
            'Unable to sign in. Please check your credentials and try again.'
        );
      } else if (status >= 500) {
        setErrorMessage('The server is temporarily unavailable. Please try again later.');
      } else {
        setErrorMessage(
          'Unable to sign in. Please check your credentials and try again.'
        );
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-4 text-on-surface">
      <div className="w-full max-w-md">
        <div className="mb-6 flex flex-col items-center text-center">
          <BrandMark size="lg" />
          <p className="mt-4 text-xs font-semibold uppercase tracking-[0.16em] text-primary">Simple school attendance</p>
        </div>
        <Card
          title="Sign in to GramAttend"
          subtitle="A reliable attendance book, even when the internet drops."
        >
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {logoutNotice && (
              <div
                role="alert"
                className="rounded-lg border border-warning/35 bg-warning/10 px-3.5 py-2.5 font-sans text-sm text-on-surface"
              >
                {logoutNotice}
              </div>
            )}
            {location.state?.notice && <div role="status" className="rounded-lg border border-success/30 bg-success-container px-3.5 py-2.5 text-sm">{location.state.notice}</div>}
            {errorMessage && (
              <div
                role="alert"
                className="rounded-lg border border-error/30 bg-error/10 px-3.5 py-2.5 font-sans text-sm text-error"
              >
                {errorMessage}
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="identifier"
                className="block font-sans text-sm font-bold text-on-surface"
              >
                Email or Phone
              </label>
              <input
                id="identifier"
                name="identifier"
                type="text"
                autoComplete="username"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="teacher@school.org or +919876543210"
                disabled={submitting}
              className="w-full min-h-[44px] rounded-lg border border-outline bg-surface px-3 py-2 font-sans text-sm text-on-surface placeholder:text-on-surface-variant/70 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-60"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="password"
                className="block font-sans text-sm font-bold text-on-surface"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  disabled={submitting}
                  className="w-full min-h-[44px] rounded-lg border border-outline bg-surface px-3 py-2 pr-16 font-sans text-sm text-on-surface placeholder:text-on-surface-variant/70 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  disabled={submitting}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded px-2 py-1 font-sans text-xs font-bold text-on-surface/70 hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>
            </div>

            <Button
              type="submit"
              variant="primary"
              size="lg"
              className="w-full"
              disabled={submitting}
            >
              {submitting ? 'Signing in...' : 'Sign In'}
            </Button>
          </form>
          <div className="mt-4 flex flex-wrap justify-center gap-4 text-sm"><Link className="text-primary underline" to="/register-school">Register a school</Link><Link className="text-primary underline" to="/application-status">Check application status</Link></div>
        </Card>
      </div>
    </main>
  );
}
