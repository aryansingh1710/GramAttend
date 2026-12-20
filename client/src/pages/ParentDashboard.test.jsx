import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const { getMyChildren, getChildAttendanceHistory, getChildAttendanceReport } = vi.hoisted(() => ({
  getMyChildren: vi.fn(), getChildAttendanceHistory: vi.fn(), getChildAttendanceReport: vi.fn(),
}));
vi.mock('../api/parentApi', () => ({ getMyChildren, getChildAttendanceHistory, getChildAttendanceReport }));
import { ParentDashboard } from './ParentDashboard';

describe('ParentDashboard', () => {
  afterEach(() => { cleanup(); vi.clearAllMocks(); });
  it('loads linked children and requests only the selected child attendance', async () => {
    getMyChildren.mockResolvedValue([
      { id: 'child-1', name: 'Asha', className: 'Grade 2', section: 'A' },
      { id: 'child-2', name: 'Ravi', className: 'Grade 4', section: 'B' },
    ]);
    getChildAttendanceHistory.mockResolvedValue({ records: [{ date: '2026-12-01', status: 'PRESENT' }] });
    getChildAttendanceReport.mockResolvedValue({ report: { present: 1, absent: 0, rate: 100 } });
    render(<ParentDashboard />);
    await screen.findByLabelText('Child');
    expect(screen.getByLabelText('Child').value).toBe('child-1');
    await waitFor(() => expect(getChildAttendanceHistory).toHaveBeenCalledWith('child-1', expect.objectContaining({ month: expect.any(String) })));
    expect(await screen.findByText('PRESENT')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Child'), { target: { value: 'child-2' } });
    await waitFor(() => expect(getChildAttendanceHistory).toHaveBeenLastCalledWith('child-2', expect.objectContaining({ month: expect.any(String) })));
  });
});
