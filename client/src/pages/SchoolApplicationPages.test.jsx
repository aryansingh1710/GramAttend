import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { BrowserRouter, MemoryRouter, Route, Routes } from 'react-router-dom';

const { registerMock, requestVerificationMock, statusMock, resubmitMock, activateMock, verifyApplicantMock, sessionState } = vi.hoisted(() => ({ registerMock: vi.fn(), requestVerificationMock: vi.fn(), statusMock: vi.fn(), resubmitMock: vi.fn(), activateMock: vi.fn(), verifyApplicantMock: vi.fn(), sessionState: { token: null } }));
vi.mock('../api/schoolApplicationApi', () => ({
  registerSchoolApplication: registerMock, requestApplicantVerification: requestVerificationMock,
  getSchoolApplicationStatus: statusMock, resubmitSchoolApplication: resubmitMock,
  resendSchoolActivation: vi.fn(), activateSchoolAdmin: activateMock,
  getApplicantSession: () => sessionState.token,
  verifyApplicantEmail: async (...args) => { const result = await verifyApplicantMock(...args); sessionState.token = result.applicantSession; return result; },
}));
import { SchoolRegistrationPage } from './SchoolRegistrationPage';
import { ApplicationStatusPage } from './ApplicationStatusPage';
import { ActivateAccountPage } from './ActivateAccountPage';
import { ApplicantEmailVerificationPage } from './ApplicantEmailVerificationPage';

describe('school application pages', () => {
  beforeEach(() => { vi.clearAllMocks(); sessionState.token = null; });
  afterEach(() => { cleanup(); window.history.replaceState({}, '', '/'); });

  it('submits registration and displays only the generic next-step response', async () => {
    registerMock.mockResolvedValue({ status: 'success', message: 'If these details are eligible, check the initial administrator email for next steps.' });
    render(<MemoryRouter><SchoolRegistrationPage /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText('School name'), { target: { value: 'Green Valley' } });
    fireEvent.change(screen.getByLabelText('School address'), { target: { value: '12 Main Road' } });
    fireEvent.change(screen.getByLabelText('School contact email'), { target: { value: 'school@example.org' } });
    fireEvent.change(screen.getByLabelText('School contact phone'), { target: { value: '+919876543210' } });
    fireEvent.change(screen.getByLabelText('Initial School Admin name'), { target: { value: 'Asha Admin' } });
    fireEvent.change(screen.getByLabelText('Initial School Admin email'), { target: { value: 'admin@example.org' } });
    fireEvent.change(screen.getByLabelText('Initial School Admin phone'), { target: { value: '+919876543211' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit application' }));
    expect(await screen.findByRole('status')).toHaveTextContent('If these details are eligible');
    expect(screen.queryByText('APP-7K9M2X')).not.toBeInTheDocument();
    expect(registerMock).toHaveBeenCalledWith(expect.objectContaining({ adminEmail: 'admin@example.org' }));
  });

  it('does not display duplicate-contact details from a registration conflict response', async () => {
    registerMock.mockRejectedValue({ response: { status: 409, data: { message: 'An application or account already exists for one of the submitted contacts.' } } });
    render(<MemoryRouter><SchoolRegistrationPage /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText('School name'), { target: { value: 'Green Valley' } });
    fireEvent.change(screen.getByLabelText('School address'), { target: { value: '12 Main Road' } });
    fireEvent.change(screen.getByLabelText('School contact email'), { target: { value: 'school@example.org' } });
    fireEvent.change(screen.getByLabelText('School contact phone'), { target: { value: '+919876543210' } });
    fireEvent.change(screen.getByLabelText('Initial School Admin name'), { target: { value: 'Asha Admin' } });
    fireEvent.change(screen.getByLabelText('Initial School Admin email'), { target: { value: 'admin@example.org' } });
    fireEvent.change(screen.getByLabelText('Initial School Admin phone'), { target: { value: '+919876543211' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit application' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('If these details are eligible');
    expect(screen.queryByText(/already exists/i)).not.toBeInTheDocument();
  });

  it('does not show private status before verification and only requests an email link', async () => {
    requestVerificationMock.mockResolvedValue({ status: 'success' });
    render(<MemoryRouter><ApplicationStatusPage /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText('Application reference'), { target: { value: 'APP-7K9M2X' } });
    fireEvent.change(screen.getByLabelText('Registered initial administrator email'), { target: { value: 'admin@example.org' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send verification link' }));
    expect(await screen.findByRole('status')).toHaveTextContent('If the details match');
    expect(statusMock).not.toHaveBeenCalled();
  });

  it('lets a verified rejected applicant correct fields without resubmitting email or reference', async () => {
    sessionState.token = 'session-token';
    statusMock.mockResolvedValue({ referenceId: 'APP-7K9M2X', status: 'REJECTED', rejectionReason: 'Missing proof', editableApplication: {
      schoolName: 'Green Valley', address: '12 Main Road', schoolContactEmail: 'school@example.org', schoolContactPhone: '+919876543210',
      adminName: 'Asha Admin', adminPhone: '+919876543211',
    } });
    resubmitMock.mockResolvedValue({ application: { referenceId: 'APP-7K9M2X', status: 'PENDING' } });
    render(<MemoryRouter><ApplicationStatusPage /></MemoryRouter>);
    expect(await screen.findByText(/Missing proof/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('School name'), { target: { value: 'Green Valley Public School' } });
    fireEvent.click(screen.getByRole('button', { name: 'Resubmit application' }));
    await waitFor(() => expect(resubmitMock).toHaveBeenCalledWith(expect.objectContaining({ schoolName: 'Green Valley Public School' })));
    expect(resubmitMock.mock.calls[0][0]).not.toHaveProperty('email');
    expect(resubmitMock.mock.calls[0][0]).not.toHaveProperty('referenceId');
    expect(await screen.findByRole('status')).toHaveTextContent('resubmitted for review');
  });

  it('verifies from a URL fragment, removes it, and keeps the applicant session in memory', async () => {
    const rawVerificationToken = 'A'.repeat(43);
    window.history.replaceState({}, '', `/applicant-verify#token=${rawVerificationToken}`);
    verifyApplicantMock.mockResolvedValue({ applicantSession: 'short-lived-session', referenceId: 'APP-7K9M2X' });
    statusMock.mockResolvedValue({ referenceId: 'APP-7K9M2X', status: 'PENDING' });
    render(<BrowserRouter><Routes><Route path="/applicant-verify" element={<ApplicantEmailVerificationPage />} /><Route path="/application-status" element={<ApplicationStatusPage />} /></Routes></BrowserRouter>);
    await waitFor(() => expect(window.location.hash).toBe(''));
    fireEvent.click(screen.getByRole('button', { name: 'Verify email and view application' }));
    expect(verifyApplicantMock).toHaveBeenCalledWith(rawVerificationToken);
    expect(await screen.findByText('Application PENDING')).toBeInTheDocument();
    expect(sessionState.token).toBe('short-lived-session');
  });

  it('activates with the URL token and only shows sign-in guidance after success', async () => {
    activateMock.mockResolvedValue({ status: 'success' });
    render(<MemoryRouter initialEntries={['/activate?token=activation-test-token-12345678901234567890']}><ActivateAccountPage /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'NewStrong1!Password' } });
    fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'NewStrong1!Password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Set password and activate' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Your account is activated');
    expect(activateMock).toHaveBeenCalledWith({ token: 'activation-test-token-12345678901234567890', password: 'NewStrong1!Password', confirmPassword: 'NewStrong1!Password' });
  });
});
