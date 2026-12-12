import { useEffect, useRef, useState } from 'react';
import { createClass, getManagedClasses, updateClass, updateClassStatus } from '../api/classApi';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { StatusBadge } from '../components/ui/StatusBadge';

const EMPTY_FORM = { name: '', section: '' };

function getErrorMessage(error, fallback) {
  if (error?.response?.status === 409) {
    return 'A class with this name and section already exists. Reactivate the existing class instead.';
  }

  const serverMessage = error?.response?.data?.message;
  return typeof serverMessage === 'string' ? serverMessage : fallback;
}

export function ClassManagementPage() {
  const [classes, setClasses] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [feedback, setFeedback] = useState(null);
  const [busyAction, setBusyAction] = useState(null);
  const requestLock = useRef(false);

  useEffect(() => {
    let isMounted = true;

    async function loadClasses() {
      setIsLoading(true);
      setLoadError('');
      try {
        const records = await getManagedClasses();
        if (isMounted) {
          setClasses(records);
        }
      } catch (error) {
        if (isMounted) {
          setLoadError(getErrorMessage(error, 'Unable to load classes.'));
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    loadClasses();
    return () => {
      isMounted = false;
    };
  }, [loadAttempt]);

  function startEditing(record) {
    setEditingId(record._id);
    setForm({ name: record.name, section: record.section });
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

    const name = form.name.trim();
    const section = form.section.trim().toUpperCase();
    if (!name || !section) {
      setFeedback({
        type: 'error',
        message: 'Enter both a class name and section.',
      });
      return;
    }

    requestLock.current = true;
    setBusyAction('save');
    setFeedback(null);
    try {
      const savedClass = editingId
        ? await updateClass(editingId, { name, section })
        : await createClass({ name, section });

      setClasses((current) =>
        editingId
          ? current.map((record) =>
              record._id === editingId ? savedClass : record
            )
          : [...current, savedClass]
      );
      setFeedback({
        type: 'success',
        message: editingId ? 'Class updated.' : 'Class created.',
      });
      setEditingId(null);
      setForm(EMPTY_FORM);
    } catch (error) {
      setFeedback({
        type: 'error',
        message: getErrorMessage(error, 'Unable to save the class.'),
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
      const updatedClass = await updateClassStatus(
        record._id,
        nextActiveState
      );
      setClasses((current) =>
        current.map((item) =>
          item._id === updatedClass._id ? updatedClass : item
        )
      );
      setFeedback({
        type: 'success',
        message: `Class ${nextActiveState ? 'activated' : 'deactivated'}.`,
      });
    } catch (error) {
      setFeedback({
        type: 'error',
        message: getErrorMessage(error, 'Unable to update class status.'),
      });
    } finally {
      requestLock.current = false;
      setBusyAction(null);
    }
  }

  const isMutating = Boolean(busyAction);

  return (
    <div className="space-y-6">
      <Card
        title={editingId ? 'Edit class' : 'Create class'}
        subtitle={
          editingId
            ? 'Update the class name or section.'
            : 'Add a class to your school roster.'
        }
      >
        <form className="space-y-4" onSubmit={handleSubmit}>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block font-sans text-sm font-semibold text-on-surface">
              Class name
              <input
                autoComplete="off"
                className="mt-1.5 min-h-[44px] w-full rounded-lg border border-on-surface/20 bg-white px-3 py-2 font-normal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                disabled={isMutating}
                name="name"
                onChange={(event) =>
                  setForm((current) => ({ ...current, name: event.target.value }))
                }
                required
                value={form.name}
              />
            </label>
            <label className="block font-sans text-sm font-semibold text-on-surface">
              Section
              <input
                autoComplete="off"
                className="mt-1.5 min-h-[44px] w-full rounded-lg border border-on-surface/20 bg-white px-3 py-2 font-normal uppercase focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                disabled={isMutating}
                name="section"
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    section: event.target.value,
                  }))
                }
                required
                value={form.section}
              />
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button disabled={isMutating} type="submit">
              {isMutating ? 'Saving...' : editingId ? 'Save changes' : 'Create class'}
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
        title="Classes"
        subtitle="Active and inactive classes in your school."
      >
        {isLoading ? (
          <p aria-live="polite" className="py-6 text-center text-sm" role="status">
            Loading classes...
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
        ) : classes.length === 0 ? (
          <p className="py-6 text-center text-sm text-on-surface/70">
            No classes yet. Use the form above to create your first class.
          </p>
        ) : (
          <ul className="space-y-3">
            {classes.map((record) => (
              <li
                className="flex flex-col gap-3 rounded-lg border border-on-surface/10 p-4 sm:flex-row sm:items-center sm:justify-between"
                key={record._id}
              >
                <div className="min-w-0 space-y-2">
                  <h3 className="break-words font-heading font-semibold">
                    {record.name}
                  </h3>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm text-on-surface/70">
                      Section {record.section}
                    </span>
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
