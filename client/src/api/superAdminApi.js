import apiClient from './axios';

export async function getPlatformOverview() {
  const response = await apiClient.get('/super-admin/overview');
  const overview = response.data?.overview;
  if (!overview || typeof overview !== 'object') {
    throw new Error('Invalid platform overview response from server.');
  }
  return overview;
}
