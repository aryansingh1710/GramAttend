import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { TOKEN_STORAGE_KEY, registerUnauthorizedHandler } from '../api/axios';
import { getCurrentUser, loginUser, logoutUser } from '../api/authApi';

export const USER_STORAGE_KEY = 'gramattend_user';

const AuthContext = createContext(null);

function readCachedUser() {
  try {
    const raw = localStorage.getItem(USER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function writeCachedUser(user) {
  localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
}

function clearAuthStorage() {
  try {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem(USER_STORAGE_KEY);
  } catch {
    // Authentication state is still cleared in memory if browser storage is unavailable.
  }
}

const LOGOUT_REVOCATION_WARNING =
  'Local sign-out completed, but server-side token revocation could not be confirmed. Sign out on other devices if needed.';

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isSessionVerified, setIsSessionVerified] = useState(false);
  const [isOfflineSession, setIsOfflineSession] = useState(false);
  const [logoutNotice, setLogoutNotice] = useState('');

  useEffect(() => {
    const eject = registerUnauthorizedHandler(() => {
      clearAuthStorage();
      setUser(null);
      setIsSessionVerified(false);
      setIsOfflineSession(false);
    });

    return eject;
  }, []);

  useEffect(() => {
    let isMounted = true;

    async function checkAuth() {
      const token = localStorage.getItem(TOKEN_STORAGE_KEY);
      const cachedUser = readCachedUser();

      if (!token) {
        if (cachedUser) {
          localStorage.removeItem(USER_STORAGE_KEY);
        }
        if (isMounted) {
          setUser(null);
          setIsSessionVerified(false);
          setIsOfflineSession(false);
          setLoading(false);
        }
        return;
      }

      try {
        const data = await getCurrentUser();
        if (!isMounted) return;

        if (data?.user && typeof data.user === 'object') {
          writeCachedUser(data.user);
          setUser(data.user);
          setIsSessionVerified(true);
          setIsOfflineSession(false);
        } else if (status === 403 && error?.response?.data?.code === 'PASSWORD_CHANGE_REQUIRED' && cachedUser) {
          setUser(cachedUser);
          setIsSessionVerified(false);
          setIsOfflineSession(false);
        } else {
          clearAuthStorage();
          setUser(null);
          setIsSessionVerified(false);
          setIsOfflineSession(false);
        }
      } catch (error) {
        if (!isMounted) return;

        const status = error?.response?.status;
        if (status === 401) {
          clearAuthStorage();
          setUser(null);
          setIsSessionVerified(false);
          setIsOfflineSession(false);
        } else if (!error?.response || (status >= 500 && status <= 599)) {
          // Network failure or 5xx: preserve token & cached user for offline-first continuity
          setUser(cachedUser);
          setIsSessionVerified(false);
          setIsOfflineSession(Boolean(cachedUser));
        } else {
          // Other 4xx errors (400-499 except 401): do not classify as offline, preserve storage
          setUser(null);
          setIsSessionVerified(false);
          setIsOfflineSession(false);
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    }

    checkAuth();

    return () => {
      isMounted = false;
    };
  }, []);

  const login = useCallback(async (credentials) => {
    const data = await loginUser(credentials);
    const hasValidToken = typeof data?.token === 'string' && data.token.length > 0;
    const hasValidUser = Boolean(data?.user && typeof data.user === 'object');

    if (!hasValidToken || !hasValidUser) {
      throw new Error('Malformed login response from server.');
    }

    localStorage.setItem(TOKEN_STORAGE_KEY, data.token);
    writeCachedUser(data.user);
    setUser(data.user);
    setIsSessionVerified(true);
    setIsOfflineSession(false);
    setLogoutNotice('');
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    setLogoutNotice('');

    let token = null;
    try {
      token = localStorage.getItem(TOKEN_STORAGE_KEY);
    } catch {
      // Continue with local in-memory sign-out if storage cannot be read.
    }

    // Start revocation with the captured token before removing local storage.
    const revocationRequest = token ? logoutUser(token) : null;
    clearAuthStorage();
    setUser(null);
    setIsSessionVerified(false);
    setIsOfflineSession(false);

    if (!revocationRequest) {
      setLogoutNotice(LOGOUT_REVOCATION_WARNING);
      return { serverRevoked: false };
    }

    try {
      await revocationRequest;
      return { serverRevoked: true };
    } catch (error) {
      if (error?.response?.status === 401) {
        return { serverRevoked: false, alreadyRevoked: true };
      }

      setLogoutNotice(LOGOUT_REVOCATION_WARNING);
      return { serverRevoked: false };
    }
  }, []);

  const value = {
    user,
    loading,
    isAuthenticated: Boolean(user),
    isSessionVerified,
    isOfflineSession,
    logoutNotice,
    login,
    logout,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
