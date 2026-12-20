import apiClient from './axios';

export async function loginUser(credentials) {
  const response = await apiClient.post('/auth/login', credentials, {
    timeout: 10000,
  });
  return response.data;
}

export async function getCurrentUser() {
  const response = await apiClient.get('/auth/me');
  return response.data;
}

export async function logoutUser(token) {
  if (typeof token !== 'string' || !token) {
    throw new Error('A signed-in token is required to revoke the session.');
  }

  const response = await apiClient.post(
    '/auth/logout',
    {},
    {
      timeout: 10000,
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  return response.data;
}

export async function changePassword(data) {
  const response = await apiClient.post('/auth/change-password', data);
  return response.data;
}
