import axios from 'axios';

export const TOKEN_STORAGE_KEY = 'gramattend_token';

const apiClient = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api',
  headers: {
    'Content-Type': 'application/json',
  },
});

apiClient.interceptors.request.use((config) => {
  const token =
    typeof localStorage !== 'undefined'
      ? localStorage.getItem(TOKEN_STORAGE_KEY)
      : null;
  const explicitAuthorization =
    config.headers?.get?.('Authorization') ||
    config.headers?.Authorization ||
    config.headers?.authorization;

  if (token && !explicitAuthorization) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  return config;
});

export function registerUnauthorizedHandler(onUnauthorized) {
  const interceptorId = apiClient.interceptors.response.use(
    (response) => response,
    (error) => {
      const status = error?.response?.status;
      const requestUrl = error?.config?.url || '';
      const isLoginRequest = requestUrl.includes('/auth/login');
      const isApplicantSessionRequest = Boolean(
        error?.config?.headers?.get?.('X-Applicant-Session') ||
        error?.config?.headers?.['X-Applicant-Session'] || error?.config?.headers?.['x-applicant-session']
      );

      if (status === 401 && !isLoginRequest && !isApplicantSessionRequest && typeof onUnauthorized === 'function') {
        onUnauthorized();
      }

      return Promise.reject(error);
    }
  );

  return () => {
    apiClient.interceptors.response.eject(interceptorId);
  };
}

export default apiClient;
