import apiClient from './axios';

export async function correctAttendanceRecord(attendanceId, correction) {
  if (
    typeof attendanceId !== 'string' ||
    !attendanceId ||
    !['PRESENT', 'ABSENT'].includes(correction?.status) ||
    typeof correction?.reason !== 'string' ||
    !correction.reason.trim()
  ) {
    throw new Error('A valid attendance ID, new status, and correction reason are required.');
  }
  const response = await apiClient.patch(`/attendance/${encodeURIComponent(attendanceId)}`, {
    status: correction.status,
    reason: correction.reason.trim(),
  });
  const attendance = response.data?.attendance;
  if (
    !attendance ||
    attendance.id !== attendanceId ||
    typeof attendance.clientRecordId !== 'string' ||
    !['PRESENT', 'ABSENT'].includes(attendance.status)
  ) {
    throw new Error('Invalid attendance correction response from server.');
  }
  return attendance;
}

export async function getAttendanceHistory(params = {}) {
  const response = await apiClient.get('/attendance/history', { params });
  const records = response.data?.records;
  if (
    !Array.isArray(records) ||
    records.some((record) =>
      !record ||
      typeof record.id !== 'string' ||
      typeof record.clientRecordId !== 'string' ||
      (record.studentId !== null && typeof record.studentId !== 'string') ||
      (record.classId !== null && typeof record.classId !== 'string') ||
      typeof record.date !== 'string' ||
      !['PRESENT', 'ABSENT'].includes(record.status) ||
      record.syncStatus !== 'SYNCED'
    )
  ) {
    throw new Error('Invalid attendance history response from server.');
  }
  return { records, truncated: response.data?.truncated === true };
}

export async function syncAttendanceRecords(records) {
  const response = await apiClient.post('/attendance/sync', { records });
  const results = response.data?.results;
  if (!Array.isArray(results) || results.length !== records.length) {
    throw new Error('Invalid attendance sync response from server.');
  }

  const submittedIds = new Set(records.map((record) => record.clientRecordId));
  const returnedIds = new Set();
  for (const result of results) {
    if (
      !result ||
      typeof result.clientRecordId !== 'string' ||
      !submittedIds.has(result.clientRecordId) ||
      returnedIds.has(result.clientRecordId) ||
      !['synced', 'failed'].includes(result.outcome) ||
      (result.outcome === 'failed' && typeof result.permanent !== 'boolean')
    ) {
      throw new Error('Invalid attendance sync result from server.');
    }
    returnedIds.add(result.clientRecordId);
  }
  if (returnedIds.size !== submittedIds.size) {
    throw new Error('Attendance sync response did not account for every submitted record.');
  }
  return results;
}

export async function getAttendanceReport(params) {
  const response = await apiClient.get('/attendance/reports', { params });
  const report = response.data?.report;
  if (
    !report ||
    !Number.isInteger(report.present) ||
    !Number.isInteger(report.absent) ||
    !Number.isInteger(report.total) ||
    report.total !== report.present + report.absent ||
    !Array.isArray(report.students)
  ) {
    throw new Error('Invalid attendance report response from server.');
  }
  return report;
}
