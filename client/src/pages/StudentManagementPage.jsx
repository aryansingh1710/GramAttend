import { useEffect, useRef, useState } from 'react';
import {
  createStudent,
  getManagedStudents,
  updateStudent,
  updateStudentStatus,
} from '../api/studentApi';
import { getManagedClasses } from '../api/classApi';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { StatusBadge } from '../components/ui/StatusBadge';

const EMPTY_FORM = { name: '', rollNumber: '', classId: '' };

function getErrorMessage(error, fallback) {
  if (error?.response?.status === 409) {
    return 'A student with this roll number already exists in this class. Reactivate the existing student instead.';
  }

  const serverMessage = error?.response?.data?.message;
  return typeof serverMessage === 'string' ? serverMessage : fallback;
}

export function StudentManagementPage() {
  const [students, setStudents] = useState([]);
  const [classes, setClasses] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState(null);
  const [selectedClassId, setSelectedClassId] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [feedback, setFeedback] = useState(null);
  const [busyAction, setBusyAction] = useState(null);
  const requestLock = useRef(false);

  useEffect(() => {
    let isMounted = true;

    async function loadManagementData() {
      setIsLoading(true);
      setLoadError('');
      try {
        const [studentRecords, classRecords] = await Promise.all([
          getManagedStudents(),
          getManagedClasses(),
        ]);
        if (isMounted) {
          setStudents(studentRecords);
          setClasses(classRecords);
        }
      } catch (error) {
        if (isMounted) {
          setLoadError(getErrorMessage(error, 'Unable to load students.'));
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    loadManagementData();
    return () => {
      isMounted = false;
    };
  }, [loadAttempt]);

  function startEditing(record) {
    setEditingId(record._id);
    setForm({
      name: record.name,
      rollNumber: record.rollNumber,
      classId: record.classId,
    });
    setFeedback(null);
  }

  function cancelEditing() {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setFeedback(null);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (requestLock.current) return;

    const studentData = {
      name: form.name.trim(),
      rollNumber: form.rollNumber.trim(),
      classId: form.classId,
    };
    if (!studentData.name || !studentData.rollNumber || !studentData.classId) {
      setFeedback({
        type: 'error',
        message: 'Enter a student name, roll number, and class.',
      });
      return;
    }

    requestLock.current = true;
    setBusyAction('save');
    setFeedback(null);
    try {
      const savedStudent = editingId
        ? await updateStudent(editingId, studentData)
        : await createStudent(studentData);

      setStudents((current) =>
        editingId
          ? current.map((record) =>
              record._id === editingId ? savedStudent : record
            )
          : [...current, savedStudent]
      );
      setFeedback({
        type: 'success',
        message: editingId ? 'Student updated.' : 'Student created.',
      });
      setEditingId(null);
      setForm(EMPTY_FORM);
    } catch (error) {
      setFeedback({
        type: 'error',
        message: getErrorMessage(error, 'Unable to save the student.'),
      });
    } finally {
      requestLock.current = false;
      setBusyAction(null);
    }
  }

  async function handleStatusChange(record) {
    if (requestLock.current) return;

    requestLock.current = true;
    setBusyAction(record._id);
    setFeedback(null);
    const nextActiveState = !record.isActive;
    try {
      const updatedStudent = await updateStudentStatus(
        record._id,
        nextActiveState
      );
      setStudents((current) =>
        current.map((item) =>
          item._id === updatedStudent._id ? updatedStudent : item
        )
      );
      setFeedback({
        type: 'success',
        message: `Student ${nextActiveState ? 'activated' : 'deactivated'}.`,
      });
    } catch (error) {
      setFeedback({
        type: 'error',
        message: getErrorMessage(error, 'Unable to update student status.'),
      });
    } finally {
      requestLock.current = false;
      setBusyAction(null);
    }
  }

  function getClassLabel(classId) {
    const classRecord = classes.find(
      (record) => record._id === classId
    );
    return classRecord
      ? `${classRecord.name} — Section ${classRecord.section}`
      : 'Unknown class';
  }

  const availableClasses = classes.filter(
    (record) =>
      record.isActive ||
      (editingId &&
        students.find((student) => student._id === editingId)?.classId ===
          record._id)
  );
  const normalizedSearch = searchQuery.trim().toLocaleLowerCase();
  const filteredStudents = students.filter((record) => {
    const matchesClass =
      !selectedClassId || record.classId === selectedClassId;
    const matchesSearch =
      !normalizedSearch ||
      record.name.toLocaleLowerCase().includes(normalizedSearch) ||
      record.rollNumber.toLocaleLowerCase().includes(normalizedSearch);
    return matchesClass && matchesSearch;
  });
  const isMutating = Boolean(busyAction);

  return (
    <div className="space-y-6">
      <Card
        title={editingId ? 'Edit student' : 'Add student'}
        subtitle={
          editingId
            ? 'Update the student name, roll number, or class.'
            : 'Add a student to an active class in your school.'
        }
      >
        <form className="space-y-4" onSubmit={handleSubmit}>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <label className="block font-sans text-sm font-semibold text-on-surface">
              Student name
              <input
                autoComplete="off"
                className="mt-1.5 min-h-[44px] w-full rounded-lg border border-on-surface/20 bg-white px-3 py-2 font-normal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                disabled={isMutating}
                name="name"
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    name: event.target.value,
                  }))
                }
                required
                value={form.name}
              />
            </label>
            <label className="block font-sans text-sm font-semibold text-on-surface">
              Roll number
              <input
                autoComplete="off"
                className="mt-1.5 min-h-[44px] w-full rounded-lg border border-on-surface/20 bg-white px-3 py-2 font-normal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                disabled={isMutating}
                name="rollNumber"
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    rollNumber: event.target.value,
                  }))
                }
                required
                value={form.rollNumber}
              />
            </label>
            <label className="block font-sans text-sm font-semibold text-on-surface">
              Class
              <select
                className="mt-1.5 min-h-[44px] w-full rounded-lg border border-on-surface/20 bg-white px-3 py-2 font-normal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                disabled={isMutating}
                name="classId"
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    classId: event.target.value,
                  }))
                }
                required
                value={form.classId}
              >
                <option value="">Select a class</option>
                {availableClasses.map((record) => (
                  <option key={record._id} value={record._id}>
                    {record.name} — Section {record.section}
                    {!record.isActive ? ' (Inactive)' : ''}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button disabled={isMutating || availableClasses.length === 0} type="submit">
              {isMutating
                ? 'Saving...'
                : editingId
                  ? 'Save changes'
                  : 'Add student'}
            </Button>
            {editingId && (
              <Button
                disabled={isMutating}
                onClick={cancelEditing}
                variant="secondary"
              >
                Cancel
              </Button>
            )}
          </div>
          {availableClasses.length === 0 && (
            <p className="text-sm text-on-surface/70">
              Create an active class before adding students.
            </p>
          )}
        </form>
      </Card>

      {feedback && (
        <p
          aria-live="polite"
          className={`rounded-lg px-4 py-3 font-sans text-sm ${
            feedback.type === 'error'
              ? 'bg-error/10 text-error'
              : 'bg-primary/10 text-primary'
          }`}
          role={feedback.type === 'error' ? 'alert' : 'status'}
        >
          {feedback.message}
        </p>
      )}

      <Card
        title="Students"
        subtitle="Active and inactive students in your school."
      >
        <div className="mb-4 grid gap-3 sm:grid-cols-2">
          <label className="block font-sans text-sm font-semibold text-on-surface">
            Filter by class
            <select
              className="mt-1.5 min-h-[44px] w-full rounded-lg border border-on-surface/20 bg-white px-3 py-2 font-normal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              onChange={(event) => setSelectedClassId(event.target.value)}
              value={selectedClassId}
            >
              <option value="">All classes</option>
              {classes.map((record) => (
                <option key={record._id} value={record._id}>
                  {record.name} — Section {record.section}
                  {!record.isActive ? ' (Inactive)' : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="block font-sans text-sm font-semibold text-on-surface">
            Search students
            <input
              className="mt-1.5 min-h-[44px] w-full rounded-lg border border-on-surface/20 bg-white px-3 py-2 font-normal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Name or roll number"
              type="search"
              value={searchQuery}
            />
          </label>
        </div>

        {isLoading ? (
          <p aria-live="polite" className="py-6 text-center text-sm" role="status">
            Loading students...
          </p>
        ) : loadError ? (
          <div className="space-y-3 py-3">
            <p className="text-sm text-error" role="alert">{loadError}</p>
            <Button
              disabled={isMutating}
              onClick={() => setLoadAttempt((attempt) => attempt + 1)}
              variant="secondary"
            >
              Retry
            </Button>
          </div>
        ) : students.length === 0 ? (
          <p className="py-6 text-center text-sm text-on-surface/70">
            No students yet. Use the form above to add the first student.
          </p>
        ) : filteredStudents.length === 0 ? (
          <p className="py-6 text-center text-sm text-on-surface/70">
            No students match the selected class or search.
          </p>
        ) : (
          <ul className="space-y-3">
            {filteredStudents.map((record) => (
              <li
                className="flex flex-col gap-3 rounded-lg border border-on-surface/10 p-4 sm:flex-row sm:items-center sm:justify-between"
                key={record._id}
              >
                <div className="min-w-0 space-y-2">
                  <h3 className="break-words font-heading font-semibold">
                    {record.name}
                  </h3>
                  <div className="flex flex-wrap items-center gap-2 text-sm text-on-surface/70">
                    <span>Roll number {record.rollNumber}</span>
                    <span aria-hidden="true">·</span>
                    <span>{getClassLabel(record.classId)}</span>
                    <StatusBadge
                      label={record.isActive ? 'Active' : 'Inactive'}
                      status={record.isActive ? 'online' : 'neutral'}
                    />
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    disabled={isMutating}
                    onClick={() => startEditing(record)}
                    size="sm"
                    variant="secondary"
                  >
                    Edit
                  </Button>
                  <Button
                    disabled={isMutating}
                    onClick={() => handleStatusChange(record)}
                    size="sm"
                    variant={record.isActive ? 'danger' : 'primary'}
                  >
                    {busyAction === record._id
                      ? 'Updating...'
                      : record.isActive
                        ? 'Deactivate'
                        : 'Activate'}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
