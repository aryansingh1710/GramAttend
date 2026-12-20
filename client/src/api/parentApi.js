import apiClient from './axios';

export async function getManagedParents() {
  const response = await apiClient.get('/parents/manage');
  return response.data?.parents || [];
}
export async function createParent(data) {
  const response = await apiClient.post('/parents', data);
  return response.data;
}
export async function linkParentChild(parentId, studentId) {
  const response = await apiClient.post(`/parents/${encodeURIComponent(parentId)}/children`, { studentId });
  return response.data;
}
export async function unlinkParentChild(parentId, studentId) {
  const response = await apiClient.delete(`/parents/${encodeURIComponent(parentId)}/children/${encodeURIComponent(studentId)}`);
  return response.data;
}
export async function setParentStatus(parentId, isActive) {
  const response = await apiClient.patch(`/parents/${encodeURIComponent(parentId)}/status`, { isActive });
  return response.data?.parent;
}
export async function getMyChildren() {
  const response = await apiClient.get('/parents/children');
  return response.data?.children || [];
}
export async function getChildAttendanceHistory(studentId, params = {}) {
  const response = await apiClient.get(`/parents/children/${encodeURIComponent(studentId)}/history`, { params });
  return response.data;
}
export async function getChildAttendanceReport(studentId, params) {
  const response = await apiClient.get(`/parents/children/${encodeURIComponent(studentId)}/reports`, { params });
  return response.data;
}
