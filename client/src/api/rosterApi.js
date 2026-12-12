import apiClient from './axios';
import { getCachedRoster, saveRoster } from '../db/indexedDb';

function normalizeId(value) {
  if (typeof value === 'string') {
    return value.trim() || null;
  }
  if (!value || typeof value !== 'object') {
    return null;
  }
  if (typeof value.toHexString === 'function') {
    return value.toHexString();
  }
  if (value._id !== undefined && value._id !== value) {
    return normalizeId(value._id);
  }
  if (value.id !== undefined && value.id !== value) {
    return normalizeId(value.id);
  }
  return null;
}

export function normalizeAttendanceRoster(roster) {
  if (
    !roster ||
    !Array.isArray(roster.classes) ||
    !Array.isArray(roster.students)
  ) {
    throw new Error(
      'Invalid roster response: expected classes and students arrays.'
    );
  }

  const classes = roster.classes.map((record, index) => {
    const id = normalizeId(record?._id) || normalizeId(record?.id);
    if (
      !id ||
      typeof record?.name !== 'string' ||
      !record.name.trim() ||
      typeof record?.section !== 'string' ||
      !record.section.trim()
    ) {
      throw new Error(
        `Invalid roster response: class at index ${index} must have a valid id or _id, name, and section.`
      );
    }
    return { ...record, id };
  });

  const students = roster.students.map((record, index) => {
    const id = normalizeId(record?._id) || normalizeId(record?.id);
    const classId = normalizeId(record?.classId);
    if (
      !id ||
      !classId ||
      typeof record?.name !== 'string' ||
      !record.name.trim() ||
      typeof record?.rollNumber !== 'string' ||
      !record.rollNumber.trim()
    ) {
      throw new Error(
        `Invalid roster response: student at index ${index} must have a valid id or _id, classId, name, and rollNumber.`
      );
    }
    return { ...record, id, classId };
  });

  return { classes, students };
}

export async function getAttendanceRoster(user) {
  const userId = typeof user?.id === 'string' ? user.id : '';
  const schoolId = typeof user?.schoolId === 'string' ? user.schoolId : '';
  if (!userId || !schoolId) {
    throw new Error('Authenticated user and school context are required to load the roster.');
  }

  let responses;
  try {
    responses = await Promise.all([
      apiClient.get('/classes'),
      apiClient.get('/students'),
    ]);
  } catch (error) {
    // Any HTTP response, including 401/403, is authoritative and must not fall back.
    if (error?.response) throw error;
    const cached = await getCachedRoster(userId, schoolId);
    if (cached) return { ...cached, isCached: true };
    throw new Error('You are offline and no cached class roster is available for this account.');
  }

  const roster = normalizeAttendanceRoster({
    classes: responses[0].data?.classes,
    students: responses[1].data?.students,
  });
  const cached = await saveRoster(userId, schoolId, roster.classes, roster.students);
  return { ...roster, cachedAt: cached.cachedAt, isCached: false };
}
