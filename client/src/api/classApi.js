import apiClient from './axios';

function extractClass(response) {
  const record = response.data?.class;
  if (!record || typeof record !== 'object') {
    throw new Error('Invalid class response from server.');
  }
  return record;
}

export async function getManagedClasses() {
  const response = await apiClient.get('/classes/manage');
  const classes = response.data?.classes;
  if (!Array.isArray(classes)) {
    throw new Error('Invalid class list response from server.');
  }
  return classes;
}

export async function createClass(classData) {
  const response = await apiClient.post('/classes', classData);
  return extractClass(response);
}

export async function updateClass(id, classData) {
  const response = await apiClient.patch(
    `/classes/${encodeURIComponent(id)}`,
    classData
  );
  return extractClass(response);
}

export async function updateClassStatus(id, isActive) {
  const response = await apiClient.patch(
    `/classes/${encodeURIComponent(id)}/status`,
    { isActive }
  );
  return extractClass(response);
}
