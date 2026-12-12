import apiClient from './axios';

export async function getManagedTeachers() {
  const response = await apiClient.get('/teachers/manage');
  const teachers = response.data?.teachers;
  if (!Array.isArray(teachers)) {
    throw new Error('Invalid teacher list response from server.');
  }
  return teachers;
}

export async function createTeacher(teacherData) {
  const payload = {
    name: typeof teacherData?.name === 'string' ? teacherData.name.trim() : '',
    assignedClasses: Array.isArray(teacherData?.assignedClasses)
      ? teacherData.assignedClasses
      : [],
  };

  for (const field of ['email', 'phone']) {
    if (typeof teacherData?.[field] === 'string' && teacherData[field].trim()) {
      payload[field] = teacherData[field].trim();
    }
  }

  const response = await apiClient.post('/teachers', payload);
  const teacher = response.data?.teacher;
  const temporaryPassword = response.data?.temporaryPassword;
  if (
    !teacher ||
    typeof teacher !== 'object' ||
    typeof temporaryPassword !== 'string' ||
    temporaryPassword.length === 0
  ) {
    throw new Error('Invalid teacher creation response from server.');
  }
  return { teacher, temporaryPassword };
}

function extractTeacher(response, errorMessage) {
  const teacher = response.data?.teacher;
  if (!teacher || typeof teacher !== 'object') {
    throw new Error(errorMessage);
  }
  return teacher;
}

export async function updateTeacher(id, teacherData) {
  const payload = {};

  if (
    typeof teacherData?.name === 'string' &&
    teacherData.name.trim()
  ) {
    payload.name = teacherData.name.trim();
  }

  for (const field of ['email', 'phone']) {
    if (Object.prototype.hasOwnProperty.call(teacherData || {}, field)) {
      const value = teacherData[field];
      if (value === null) payload[field] = null;
      else if (typeof value === 'string' && value.trim()) payload[field] = value.trim();
      else if (typeof value === 'string') {
        throw new Error(`${field} must be null to clear it; empty strings are not allowed.`);
      }
    }
  }

  const response = await apiClient.patch(
    `/teachers/${encodeURIComponent(id)}`,
    payload
  );
  return extractTeacher(
    response,
    'Invalid teacher update response from server.'
  );
}

export async function updateTeacherClasses(id, classIds) {
  const payload = {
    assignedClasses: Array.isArray(classIds)
      ? classIds.filter((classId) => typeof classId === 'string' && classId)
      : [],
  };

  const response = await apiClient.patch(
    `/teachers/${encodeURIComponent(id)}/classes`,
    payload
  );
  return extractTeacher(
    response,
    'Invalid teacher class assignment response from server.'
  );
}

export async function updateTeacherStatus(id, isActive) {
  const response = await apiClient.patch(
    `/teachers/${encodeURIComponent(id)}/status`,
    { isActive: isActive === true }
  );
  return extractTeacher(
    response,
    'Invalid teacher status response from server.'
  );
}
