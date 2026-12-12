import apiClient from './axios';

function studentPayload(data = {}) {
  const payload = {};
  for (const field of ['name', 'rollNumber', 'classId']) {
    if (Object.prototype.hasOwnProperty.call(data, field)) {
      payload[field] =
        typeof data[field] === 'string' ? data[field].trim() : data[field];
    }
  }
  return payload;
}

function extractStudent(response) {
  const record = response.data?.student;
  if (!record || typeof record !== 'object') {
    throw new Error('Invalid student response from server.');
  }
  return record;
}

export async function getManagedStudents() {
  const response = await apiClient.get('/students/manage');
  const students = response.data?.students;
  if (!Array.isArray(students)) {
    throw new Error('Invalid student list response from server.');
  }
  return students;
}

export async function createStudent(studentData) {
  const response = await apiClient.post(
    '/students',
    studentPayload(studentData)
  );
  return extractStudent(response);
}

export async function updateStudent(id, studentData) {
  const response = await apiClient.patch(
    `/students/${encodeURIComponent(id)}`,
    studentPayload(studentData)
  );
  return extractStudent(response);
}

export async function updateStudentStatus(id, isActive) {
  const response = await apiClient.patch(
    `/students/${encodeURIComponent(id)}/status`,
    { isActive }
  );
  return extractStudent(response);
}
