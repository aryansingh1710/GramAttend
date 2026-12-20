import apiClient from './axios';

export async function getSchoolApprovals(status = 'PENDING') {
  const response = await apiClient.get('/super-admin/schools/approvals', { params: { status } });
  return response.data?.schools || [];
}
export async function decideSchoolApproval(schoolId, decision, reason) {
  const response = await apiClient.patch(`/super-admin/schools/${encodeURIComponent(schoolId)}/approval`, { decision, reason });
  return response.data?.school;
}
