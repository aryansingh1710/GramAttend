import apiClient from './axios';

let applicantSessionToken = null;

export function setApplicantSession(token) { applicantSessionToken = typeof token === 'string' ? token : null; }
export function getApplicantSession() { return applicantSessionToken; }
export function clearApplicantSession() { applicantSessionToken = null; }

async function applicantRequest(config) {
  try {
    return await apiClient.request({ ...config, headers: { ...config.headers, 'X-Applicant-Session': applicantSessionToken || '' } });
  } catch (error) {
    if (error?.response?.status === 401) clearApplicantSession();
    throw error;
  }
}

export async function registerSchoolApplication(data) {
  const response = await apiClient.post('/school-applications/register', data);
  return response.data;
}
export async function requestApplicantVerification(referenceId, email) {
  const response = await apiClient.post('/school-applications/resend-verification', { referenceId, email });
  return response.data;
}
export async function verifyApplicantEmail(token) {
  const response = await apiClient.post('/school-applications/verify-email', { token });
  setApplicantSession(response.data?.applicantSession);
  return response.data;
}
export async function getSchoolApplicationStatus() {
  const response = await applicantRequest({ method: 'GET', url: '/school-applications/status' });
  return response.data?.application;
}
export async function resubmitSchoolApplication(data) {
  const response = await applicantRequest({ method: 'POST', url: '/school-applications/resubmit', data });
  return response.data;
}
export async function resendSchoolActivation() {
  const response = await applicantRequest({ method: 'POST', url: '/school-applications/resend-activation', data: {} });
  return response.data;
}
export async function revokeApplicantSession() {
  try {
    const response = await applicantRequest({ method: 'POST', url: '/school-applications/session/revoke', data: {} });
    return response.data;
  } finally { clearApplicantSession(); }
}
export async function activateSchoolAdmin(data) {
  const response = await apiClient.post('/school-applications/activate', data);
  return response.data;
}
export async function getPendingSchoolApplications() {
  const response = await apiClient.get('/super-admin/applications');
  return response.data?.applications || [];
}
export async function decideSchoolApplication(applicationId, decision, reason) {
  const response = await apiClient.patch(`/super-admin/applications/${encodeURIComponent(applicationId)}/decision`, { decision, reason });
  return response.data?.application;
}
