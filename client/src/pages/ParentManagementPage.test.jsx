import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const { getManagedParentsMock, getManagedStudentsMock, getManagedClassesMock, setParentStatusMock } = vi.hoisted(() => ({
  getManagedParentsMock: vi.fn(), getManagedStudentsMock: vi.fn(), getManagedClassesMock: vi.fn(), setParentStatusMock: vi.fn(),
}));
vi.mock('../api/parentApi', () => ({
  getManagedParents: getManagedParentsMock, createParent: vi.fn(), linkParentChild: vi.fn(), unlinkParentChild: vi.fn(), setParentStatus: setParentStatusMock,
}));
vi.mock('../api/studentApi', () => ({ getManagedStudents: getManagedStudentsMock }));
vi.mock('../api/classApi', () => ({ getManagedClasses: getManagedClassesMock }));

import { ParentManagementPage } from './ParentManagementPage';

describe('ParentManagementPage status management', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    getManagedParentsMock.mockResolvedValue([{ id: 'parent-1', name: 'Parent One', email: 'parent@example.com', isActive: true, children: [] }]);
    getManagedStudentsMock.mockResolvedValue([]);
    getManagedClassesMock.mockResolvedValue([]);
    setParentStatusMock.mockResolvedValue({ id: 'parent-1', isActive: false });
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it('confirms deactivation and refreshes the account state', async () => {
    render(<ParentManagementPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Deactivate' }));
    await waitFor(() => expect(setParentStatusMock).toHaveBeenCalledWith('parent-1', false));
    expect(window.confirm).toHaveBeenCalled();
  });
});
