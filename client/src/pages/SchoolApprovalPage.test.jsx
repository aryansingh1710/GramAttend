import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const { getLegacyMock, getPendingMock, decideLegacyMock, decideApplicationMock } = vi.hoisted(() => ({
  getLegacyMock: vi.fn(), getPendingMock: vi.fn(), decideLegacyMock: vi.fn(), decideApplicationMock: vi.fn(),
}));
vi.mock('../api/schoolApprovalApi', () => ({ getSchoolApprovals: getLegacyMock, decideSchoolApproval: decideLegacyMock }));
vi.mock('../api/schoolApplicationApi', () => ({ getPendingSchoolApplications: getPendingMock, decideSchoolApplication: decideApplicationMock }));
import { SchoolApprovalPage } from './SchoolApprovalPage';

const application = {
  id: 'application-id', referenceId: 'APP-7K9M2X', submittedAt: '2026-12-12T10:00:00.000Z',
  school: { name: 'Green Valley', schoolCode: 'GRAM-ABC123', address: '12 Main Road', contactEmail: 'school@example.org', contactPhone: '+919876543210' },
  initialAdmin: { name: 'Asha Admin', email: 'admin@example.org', phone: '+919876543211', isActivated: false },
  activationDeliveryStatus: 'PENDING', submissionHistory: [{ submittedAt: '2026-12-12T10:00:00.000Z', school: { name: 'Green Valley' }, initialAdmin: { name: 'Asha Admin' } }], reviewHistory: [],
};

describe('SchoolApprovalPage', () => {
  beforeEach(() => {
    vi.clearAllMocks(); vi.spyOn(window, 'confirm').mockReturnValue(true);
    getLegacyMock.mockResolvedValue([]); getPendingMock.mockResolvedValue([application]);
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it('shows application details, requires a rejection reason, and submits the Super Admin decision', async () => {
    decideApplicationMock.mockResolvedValue({ status: 'APPROVED' });
    render(<SchoolApprovalPage />);
    expect(await screen.findByText('APP-7K9M2X')).toBeInTheDocument();
    expect(screen.getByText(/Initial admin: Asha Admin/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a reason');
    expect(decideApplicationMock).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Rejection reason'), { target: { value: 'Missing proof' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(decideApplicationMock).toHaveBeenCalledWith('application-id', 'REJECTED', 'Missing proof'));
    expect(window.confirm).toHaveBeenCalled();
  });
});
