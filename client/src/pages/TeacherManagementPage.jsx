import { useEffect, useRef, useState } from 'react';
import {
  createTeacher,
  getManagedTeachers,
  updateTeacher,
  updateTeacherClasses,
  updateTeacherStatus,
} from '../api/teacherApi';
import { getManagedClasses } from '../api/classApi';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { StatusBadge } from '../components/ui/StatusBadge';

const EMPTY_FORM = { name: '', email: '', phone: '' };
const INPUT_CLASSES =
  'mt-1.5 min-h-[44px] w-full rounded-lg border border-on-surface/20 bg-white px-3 py-2 font-normal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const DIALOG_CLASSES = 'fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4';
const DIALOG_PANEL_CLASSES = 'w-full max-w-2xl rounded-xl bg-white p-5 shadow-xl md:p-6 max-h-[80vh] overflow-y-auto';

function getErrorMessage(error, fallback) {
  if (error?.response?.status === 409) {
    return 'A teacher with this email or phone already exists.';
  }

  const serverMessage = error?.response?.data?.message;
  return typeof serverMessage === 'string' ? serverMessage : fallback;
}

function TemporaryPasswordDialog({ password, onClose }) {
  const [copyMessage, setCopyMessage] = useState('');

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === 'Escape') onClose();
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  async function copyPassword() {
    if (!navigator.clipboard?.writeText) {
      setCopyMessage('Clipboard access is unavailable. Select and copy the password.');
      return;
    }

    try {
      await navigator.clipboard.writeText(password);
      setCopyMessage('Temporary password copied.');
    } catch {
      setCopyMessage('Unable to copy the password. Select and copy it instead.');
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <section
        aria-labelledby="temporary-password-title"
        aria-modal="true"
        className="w-full max-w-lg rounded-xl bg-white p-5 shadow-xl md:p-6"
        role="dialog"
      >
        <h2
          className="font-heading text-xl font-semibold text-on-surface"
          id="temporary-password-title"
        >
          Teacher created
        </h2>
        <p className="mt-2 text-sm text-on-surface/75">
          Share this temporary password securely with the teacher. It will not be
          shown again after you close this message.
        </p>
        <div className="mt-4 flex flex-col gap-3 sm:flex-row">
          <code
            aria-label="Temporary password"
            className="min-w-0 flex-1 select-all break-all rounded-lg bg-on-surface/5 px-3 py-3 font-mono text-sm"
          >
            {password}
          </code>
          <Button onClick={copyPassword} variant="secondary">
            Copy password
          </Button>
        </div>
        {copyMessage && (
          <p aria-live="polite" className="mt-3 text-sm text-on-surface/75" role="status">
            {copyMessage}
          </p>
        )}
        <div className="mt-5 flex justify-end">
          <Button onClick={onClose}>Close</Button>
        </div>
      </section>
    </div>
  );
}

function ClassManagerDialog({
  teacher,
  classes,
  selections,
  onToggle,
  onSave,
  onCancel,
  isSaving,
  activeOnly = true,
}) {
  const availableClasses = classes.filter((record) => !activeOnly || record.isActive);
  const currentAssignments = Array.isArray(teacher.assignedClasses)
    ? teacher.assignedClasses
    : [];

  function getClassLabel(classId) {
    const classRecord = classes.find((record) => record._id === classId);
    return classRecord
      ? `${classRecord.name} — Section ${classRecord.section}${!classRecord.isActive ? ' (Inactive)' : ''}`
      : 'Unknown class';
  }

  return (
    <div className={DIALOG_CLASSES}>
      <section
        aria-labelledby="class-manager-title"
        aria-modal="true"
        className={DIALOG_PANEL_CLASSES}
        role="dialog"
      >
        <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-heading text-xl font-semibold text-on-surface" id="class-manager-title">
              Manage class assignments
            </h2>
            <p className="mt-0.5 font-sans text-sm text-on-surface/70">
              {teacher.name} &mdash; toggle active classes in your school.
            </p>
          </div>
        </header>
        <div className="space-y-3">
          {availableClasses.length === 0 ? (
            <p className="text-sm text-on-surface/70">
              No active classes are available in your school.
            </p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 max-h-96 overflow-y-auto">
              {availableClasses.map((record) => {
                const isAssigned = currentAssignments.includes(record._id);
                const isSelected = selections.includes(record._id);
                const disabled = !record.isActive;
                return (
                  <label
                    key={record._id}
                    className={`flex min-h-[44px] items-center gap-2 rounded-lg border px-3 py-2 text-sm ${
                      disabled
                        ? 'border-on-surface/10 bg-on-surface/5 opacity-50 cursor-not-allowed'
                        : 'border-on-surface/10 hover:bg-on-surface/5'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => !disabled && onToggle(record._id)}
                      disabled={disabled}
                      className="h-4 w-4 rounded border-on-surface/20 text-primary focus-visible:ring-primary"
                    />
                    <span className={disabled ? 'line-through text-on-surface/50' : ''}>
                      {getClassLabel(record._id)}
                    </span>
                    {isAssigned && !isSelected && (
                      <span className="ml-auto inline-flex items-center rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                        Currently assigned
                      </span>
                    )}
                  </label>
                );
              })}
            </div>
          )}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button onClick={onCancel} variant="secondary" disabled={isSaving}>
            Cancel
          </Button>
          <Button onClick={onSave} disabled={isSaving}>
            {isSaving ? 'Saving...' : 'Save assignments'}
          </Button>
        </div>
      </section>
    </div>
  );
}

function ConfirmDeactivateDialog({ teacher, onConfirm, onCancel, isPending }) {
  return (
    <div className={DIALOG_CLASSES}>
      <section
        aria-labelledby="confirm-deactivate-title"
        aria-modal="true"
        className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl md:p-6"
        role="dialog"
      >
        <h2 className="font-heading text-xl font-semibold text-on-surface" id="confirm-deactivate-title">
          Deactivate teacher
        </h2>
        <p className="mt-2 text-sm text-on-surface/75">
          Are you sure you want to deactivate <strong>{teacher.name}</strong>? The teacher will
          no longer be able to sign in, but all historical attendance records will be preserved.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button onClick={onCancel} variant="secondary" disabled={isPending}>
            Cancel
          </Button>
          <Button onClick={onConfirm} variant="danger" disabled={isPending}>
            {isPending ? 'Deactivating...' : 'Deactivate'}
          </Button>
        </div>
      </section>
    </div>
  );
}

export function TeacherManagementPage() {
  const [teachers, setTeachers] = useState([]);
  const [classes, setClasses] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [assignedClasses, setAssignedClasses] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [temporaryPassword, setTemporaryPassword] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [refreshError, setRefreshError] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [feedback, setFeedback] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [busyAction, setBusyAction] = useState(null);
  const [actionFeedback, setActionFeedback] = useState(null);
  const [classManagerId, setClassManagerId] = useState(null);
  const [classSelections, setClassSelections] = useState([]);
  const [confirmingDeactivateId, setConfirmingDeactivateId] = useState(null);
  const requestLock = useRef(false);
  const formCardRef = useRef(null);

  useEffect(() => {
    let isMounted = true;

    async function loadManagementData() {
      setIsLoading(true);
      setLoadError('');
      setRefreshError('');
      try {
        const [teacherRecords, classRecords] = await Promise.all([
          getManagedTeachers(),
          getManagedClasses(),
        ]);
        if (isMounted) {
          setTeachers(teacherRecords);
          setClasses(classRecords);
        }
      } catch (error) {
        if (isMounted) {
          setLoadError(
            getErrorMessage(error, 'Unable to load teachers and classes.')
          );
        }
      } finally {
        if (isMounted) setIsLoading(false);
      }
    }

    loadManagementData();
    return () => {
      isMounted = false;
    };
  }, [loadAttempt]);

  async function refreshTeacherList(
    failureMessage = 'Teacher was created, but the list could not be refreshed. Retry to reload it.'
  ) {
    try {
      setTeachers(await getManagedTeachers());
      setRefreshError('');
    } catch {
      setRefreshError(failureMessage);
    }
  }

  function closePasswordDialog() {
    setTemporaryPassword(null);
    refreshTeacherList();
  }

  function replaceTeacher(savedTeacher) {
    setTeachers((current) =>
      current.map((record) =>
        record._id === savedTeacher._id ? savedTeacher : record
      )
    );
  }

  function startEditing(teacher) {
    if (requestLock.current) return;
    setEditingId(teacher._id);
    setForm({
      name: teacher.name || '',
      email: teacher.email || '',
      phone: teacher.phone || '',
    });
    setFeedback(null);
    setActionFeedback(null);
    setClassManagerId(null);
    setClassSelections([]);
    setConfirmingDeactivateId(null);
    formCardRef.current?.scrollIntoView?.({ block: 'start' });
  }

  function cancelEditing() {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setActionFeedback(null);
  }

  async function handleEditSubmit() {
    const teacherData = {
      name: form.name.trim(),
      email: form.email.trim(),
      phone: form.phone.trim(),
    };
    if (!teacherData.name) {
      setActionFeedback({ type: 'error', message: 'Enter a teacher name.' });
      return;
    }
    if (!teacherData.email && !teacherData.phone) {
      setActionFeedback({
        type: 'error',
        message: 'Enter an email address or phone number.',
      });
      return;
    }
    if (teacherData.email && !/^\S+@\S+\.\S+$/.test(teacherData.email)) {
      setActionFeedback({
        type: 'error',
        message: 'Enter a valid email address.',
      });
      return;
    }
    if (
      teacherData.phone &&
      !/^\+?[1-9]\d{9,14}$/.test(teacherData.phone.replace(/[\s\-()]/g, ''))
    ) {
      setActionFeedback({
        type: 'error',
        message: 'Enter a valid phone number (10–15 digits, optionally starting with +).',
      });
      return;
    }

    const targetId = editingId;
    requestLock.current = true;
    setBusyAction('save');
    setActionFeedback(null);
    try {
      const savedTeacher = await updateTeacher(targetId, {
        ...teacherData,
        email: teacherData.email || null,
        phone: teacherData.phone || null,
      });
      replaceTeacher(savedTeacher);
      setEditingId(null);
      setForm(EMPTY_FORM);
      setActionFeedback({ type: 'success', message: 'Teacher updated.' });
      refreshTeacherList(
        'Teacher was updated, but the list could not be refreshed. Retry to reload it.'
      );
    } catch (error) {
      setActionFeedback({
        type: 'error',
        message: getErrorMessage(error, 'Unable to update the teacher. Try again.'),
      });
    } finally {
      requestLock.current = false;
      setBusyAction(null);
    }
  }

  function openClassManager(teacher) {
    if (requestLock.current) return;
    const activeClassIds = new Set(
      classes.filter((record) => record.isActive).map((record) => record._id)
    );
    setClassManagerId(teacher._id);
    setClassSelections(
      (Array.isArray(teacher.assignedClasses) ? teacher.assignedClasses : []).filter(
        (classId) => activeClassIds.has(classId)
      )
    );
    setConfirmingDeactivateId(null);
    setActionFeedback(null);
  }

  function cancelClassManager() {
    setClassManagerId(null);
    setClassSelections([]);
  }

  function toggleClassSelection(classId) {
    setClassSelections((current) =>
      current.includes(classId)
        ? current.filter((id) => id !== classId)
        : [...current, classId]
    );
  }

  async function handleSaveClassAssignments(teacher) {
    if (requestLock.current) return;

    const targetId = teacher._id;
    requestLock.current = true;
    setBusyAction(`${targetId}:classes`);
    setActionFeedback(null);
    try {
      const savedTeacher = await updateTeacherClasses(targetId, classSelections);
      replaceTeacher(savedTeacher);
      setClassManagerId(null);
      setClassSelections([]);
      setActionFeedback({
        type: 'success',
        message: 'Class assignments updated.',
      });
      refreshTeacherList(
        'Class assignments were updated, but the list could not be refreshed. Retry to reload it.'
      );
    } catch (error) {
      setActionFeedback({
        type: 'error',
        message: getErrorMessage(
          error,
          'Unable to save class assignments. Try again.'
        ),
      });
    } finally {
      requestLock.current = false;
      setBusyAction(null);
    }
  }

  async function handleStatusChange(teacher, nextActiveState) {
    if (requestLock.current) return;

    requestLock.current = true;
    setBusyAction(`${teacher._id}:status`);
    setActionFeedback(null);
    try {
      const savedTeacher = await updateTeacherStatus(
        teacher._id,
        nextActiveState
      );
      replaceTeacher(savedTeacher);
      setConfirmingDeactivateId(null);
      setActionFeedback({
        type: 'success',
        message: nextActiveState ? 'Teacher activated.' : 'Teacher deactivated.',
      });
      refreshTeacherList(
        'Teacher status was updated, but the list could not be refreshed. Retry to reload it.'
      );
    } catch (error) {
      setActionFeedback({
        type: 'error',
        message: getErrorMessage(
          error,
          'Unable to update teacher status. Try again.'
        ),
      });
    } finally {
      requestLock.current = false;
      setBusyAction(null);
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (requestLock.current) return;

    if (editingId) {
      await handleEditSubmit();
      return;
    }

    const teacherData = {
      name: form.name.trim(),
      email: form.email.trim(),
      phone: form.phone.trim(),
      assignedClasses,
    };
    if (!teacherData.name) {
      setFeedback({ type: 'error', message: 'Enter a teacher name.' });
      return;
    }
    if (!teacherData.email && !teacherData.phone) {
      setFeedback({
        type: 'error',
        message: 'Enter an email address or phone number.',
      });
      return;
    }

    requestLock.current = true;
    setIsSubmitting(true);
    setFeedback(null);
    try {
      const result = await createTeacher(teacherData);
      if (typeof result?.temporaryPassword !== 'string' || !result.temporaryPassword) {
        throw new Error('Invalid teacher creation response from server.');
      }
      setTemporaryPassword(result.temporaryPassword);
      setTeachers((current) => [
        result.teacher,
        ...current.filter((record) => record._id !== result.teacher._id),
      ]);
      setForm(EMPTY_FORM);
      setAssignedClasses([]);
      setRefreshError('');
    } catch (error) {
      setFeedback({
        type: 'error',
        message: getErrorMessage(error, 'Unable to create the teacher. Try again.'),
      });
    } finally {
      requestLock.current = false;
      setIsSubmitting(false);
    }
  }

  function toggleAssignedClass(classId) {
    setAssignedClasses((current) =>
      current.includes(classId)
        ? current.filter((id) => id !== classId)
        : [...current, classId]
    );
  }

  function getClassLabel(classId) {
    const classRecord = classes.find((record) => record._id === classId);
    return classRecord
      ? `${classRecord.name} — Section ${classRecord.section}`
      : 'Unknown class';
  }

  const availableClasses = classes.filter((record) => record.isActive);
  const normalizedSearch = searchQuery.trim().toLocaleLowerCase();
  const filteredTeachers = teachers.filter((teacher) =>
    [teacher.name, teacher.email, teacher.phone].some(
      (value) =>
        typeof value === 'string' &&
        value.toLocaleLowerCase().includes(normalizedSearch)
    )
  );
  const isFormDisabled =
    isLoading || Boolean(loadError) || isSubmitting || Boolean(busyAction);
  const isActionDisabled = Boolean(busyAction) || isSubmitting;

  return (
    <div className="space-y-6">
      <div ref={formCardRef}>
      <Card
        title={editingId ? 'Edit teacher' : 'Add teacher'}
        subtitle={
          editingId
            ? 'Update the teacher name, email, or phone.'
            : 'Create a teacher account and assign active classes in your school.'
        }
      >
        <form className="space-y-4" noValidate onSubmit={handleSubmit}>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <label className="block font-sans text-sm font-semibold text-on-surface">
              Teacher name
              <input
                autoComplete="name"
                className={INPUT_CLASSES}
                disabled={isFormDisabled}
                name="name"
                onChange={(event) =>
                  setForm((current) => ({ ...current, name: event.target.value }))
                }
                required
                value={form.name}
              />
            </label>
            <label className="block font-sans text-sm font-semibold text-on-surface">
              Email (optional)
              <input
                autoComplete="email"
                className={INPUT_CLASSES}
                disabled={isFormDisabled}
                inputMode="email"
                name="email"
                onChange={(event) =>
                  setForm((current) => ({ ...current, email: event.target.value }))
                }
                type="email"
                value={form.email}
              />
            </label>
            <label className="block font-sans text-sm font-semibold text-on-surface">
              Phone (optional)
              <input
                autoComplete="tel"
                className={INPUT_CLASSES}
                disabled={isFormDisabled}
                name="phone"
                onChange={(event) =>
                  setForm((current) => ({ ...current, phone: event.target.value }))
                }
                type="tel"
                value={form.phone}
              />
            </label>
          </div>

          {!editingId && (
            <fieldset className="space-y-2" disabled={isFormDisabled}>
            <legend className="font-sans text-sm font-semibold text-on-surface">
              Assigned classes
            </legend>
            {availableClasses.length === 0 ? (
              <p className="text-sm text-on-surface/70">
                No active classes are available. You can create this teacher without
                class assignments.
              </p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {availableClasses.map((record) => (
                  <label
                    className="flex min-h-[44px] items-center gap-2 rounded-lg border border-on-surface/10 px-3 py-2 text-sm"
                    key={record._id}
                  >
                    <input
                      checked={assignedClasses.includes(record._id)}
                      name="assignedClasses"
                      onChange={() => toggleAssignedClass(record._id)}
                      type="checkbox"
                      value={record._id}
                    />
                    <span>{getClassLabel(record._id)}</span>
                  </label>
                ))}
              </div>
            )}
          </fieldset>
          )}

          <div className="flex flex-wrap gap-2">
            <Button disabled={isFormDisabled} type="submit">
              {editingId ? (isSubmitting ? 'Saving...' : 'Save changes') : (isSubmitting ? 'Saving...' : 'Add teacher')}
            </Button>
            {editingId && (
              <Button
                type="button"
                variant="secondary"
                disabled={isFormDisabled}
                onClick={cancelEditing}
              >
                Cancel
              </Button>
            )}
          </div>
          {feedback && (
            <p
              aria-live="polite"
              className="rounded-lg bg-error/10 px-4 py-3 text-sm text-error"
              role="alert"
            >
              {feedback.message}
            </p>
          )}
          {actionFeedback && (
            <p
              aria-live="polite"
              className={`rounded-lg px-4 py-3 text-sm ${
                actionFeedback.type === 'success'
                  ? 'bg-primary/10 text-primary'
                  : 'bg-error/10 text-error'
              }`}
              role="alert"
            >
              {actionFeedback.message}
            </p>
          )}
        </form>
      </Card>

      <Card
        title="Teachers"
        subtitle="Teachers in your school. Temporary passwords are never shown in this list."
      >
        <label className="mb-4 block font-sans text-sm font-semibold text-on-surface">
          Search teachers
          <input
            className={INPUT_CLASSES}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Name, email, or phone"
            type="search"
            value={searchQuery}
          />
        </label>

        {isLoading ? (
          <p aria-live="polite" className="py-6 text-center text-sm" role="status">
            Loading teachers...
          </p>
        ) : loadError ? (
          <div className="space-y-3 py-3">
            <p className="text-sm text-error" role="alert">{loadError}</p>
            <Button
              onClick={() => setLoadAttempt((attempt) => attempt + 1)}
              variant="secondary"
            >
              Retry
            </Button>
          </div>
        ) : (
          <>
            {refreshError && (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-error" role="alert">{refreshError}</p>
                <Button
                  onClick={() => setLoadAttempt((attempt) => attempt + 1)}
                  size="sm"
                  variant="secondary"
                >
                  Retry
                </Button>
              </div>
            )}
            {teachers.length === 0 ? (
              <p className="py-6 text-center text-sm text-on-surface/70">
                No teachers yet. Use the form above to add the first teacher.
              </p>
            ) : filteredTeachers.length === 0 ? (
              <p className="py-6 text-center text-sm text-on-surface/70">
                No teachers match your search.
              </p>
            ) : (
              <ul className="space-y-3">
                {filteredTeachers.map((teacher) => (
                  <li
                    className="flex flex-col gap-3 rounded-lg border border-on-surface/10 p-4 sm:flex-row sm:items-start sm:justify-between"
                    key={teacher._id}
                  >
                    <div className="min-w-0 space-y-2">
                      <h3 className="break-words font-heading font-semibold">
                        {teacher.name}
                      </h3>
                      <div className="flex flex-wrap items-center gap-2 text-sm text-on-surface/70">
                        <span>{teacher.email || 'No email'}</span>
                        <span aria-hidden="true">·</span>
                        <span>{teacher.phone || 'No phone'}</span>
                        <StatusBadge
                          label={teacher.isActive ? 'Active' : 'Inactive'}
                          status={teacher.isActive ? 'online' : 'neutral'}
                        />
                      </div>
                      <p className="text-sm text-on-surface/70">
                        Assigned classes:{' '}
                        {Array.isArray(teacher.assignedClasses) &&
                        teacher.assignedClasses.length > 0
                          ? teacher.assignedClasses
                              .map((classId) => getClassLabel(classId))
                              .join(', ')
                          : 'None'}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0" role="group" aria-label={`Actions for ${teacher.name}`}>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => startEditing(teacher)}
                        disabled={isActionDisabled}
                      >
                        Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => openClassManager(teacher)}
                        disabled={isActionDisabled}
                      >
                        Classes
                      </Button>
                      <Button
                        size="sm"
                        variant={teacher.isActive ? 'secondary' : 'primary'}
                        onClick={() => {
                          if (teacher.isActive) {
                            setConfirmingDeactivateId(teacher._id);
                          } else {
                            handleStatusChange(teacher, true);
                          }
                        }}
                        disabled={isActionDisabled}
                      >
                        {teacher.isActive ? 'Deactivate' : 'Activate'}
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </Card>

      {classManagerId && (
        <ClassManagerDialog
          teacher={teachers.find((t) => t._id === classManagerId)}
          classes={classes}
          selections={classSelections}
          onToggle={toggleClassSelection}
          onSave={() => handleSaveClassAssignments(teachers.find((t) => t._id === classManagerId))}
          onCancel={cancelClassManager}
          isSaving={busyAction === `${classManagerId}:classes`}
        />
      )}

      {confirmingDeactivateId && (
        <ConfirmDeactivateDialog
          teacher={teachers.find((t) => t._id === confirmingDeactivateId)}
          onConfirm={() => handleStatusChange(teachers.find((t) => t._id === confirmingDeactivateId), false)}
          onCancel={() => setConfirmingDeactivateId(null)}
          isPending={busyAction === `${confirmingDeactivateId}:status`}
        />
      )}

      {temporaryPassword && (
        <TemporaryPasswordDialog
          onClose={closePasswordDialog}
          password={temporaryPassword}
        />
      )}
    </div>
      </div>
  );
}
