import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../App';
import { AuthProvider } from '../context/AuthContext';

function renderWithAuth(initialEntry: string, meResponse: unknown | null) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/v1/auth/me')) {
        if (!meResponse) {
          return new Response(JSON.stringify({ error: 'Not authenticated' }), {
            status: 401,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify(meResponse), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/admin/kpis')) {
        return new Response(
          JSON.stringify({
            awaitingDeposit: 0,
            receivedByAdmin: 0,
            readyForCollection: 0,
            pendingClaims: 0,
            verificationPending: 0,
            returned: 0,
            unclaimedEscalated: 0,
            openLostReports: 0,
            activeUsers: 6,
            recentActivity: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    })
  );

  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={[initialEntry]}>
        <AppRoutes />
      </MemoryRouter>
    </AuthProvider>
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Phase 1 — Two-Interface Routing & Login Guards', () => {
  it('renders login page without any manual role selector', async () => {
    renderWithAuth('/login', null);
    await waitFor(() => {
      expect(screen.getByText(/Single Institutional Sign-In/i)).toBeInTheDocument();
    });
    expect(screen.queryByLabelText(/select role/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  });

  it('blocks a STUDENT user from accessing /admin/dashboard', async () => {
    renderWithAuth('/admin/dashboard', {
      user: {
        id: 'u1',
        institutionalId: '4BD22CS001',
        fullName: 'Aarav Kulkarni',
        email: 'aarav.4bd22cs001@bietdvg.edu',
        phone: null,
        department: 'CSE',
        roleCode: 'STUDENT',
        roleName: 'Student',
        interfaceTarget: 'STUDENT_STAFF',
        status: 'ACTIVE',
        createdAt: '2026-12-01T00:00:00Z',
      },
      redirectTo: '/dashboard',
    });

    await waitFor(() => {
      expect(
        screen.getByText(/403 — Administrator Access Required/i)
      ).toBeInTheDocument();
    });
  });

  it('renders AdminLayout for ADMIN user on /admin/dashboard', async () => {
    renderWithAuth('/admin/dashboard', {
      user: {
        id: 'u2',
        institutionalId: 'BIET-ADM-001',
        fullName: 'Kavitha Deshpande',
        email: 'lostfound.admin@bietdvg.edu',
        phone: null,
        department: 'Admin',
        roleCode: 'ADMIN',
        roleName: 'Lost & Found Administrator',
        interfaceTarget: 'ADMIN',
        status: 'ACTIVE',
        createdAt: '2026-12-01T00:00:00Z',
      },
      redirectTo: '/admin/dashboard',
    });

    await waitFor(() => {
      expect(screen.getByText(/BIET Admin Desk/i)).toBeInTheDocument();
    });
  });
});
