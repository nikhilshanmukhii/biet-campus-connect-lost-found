import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../App';
import { AuthProvider } from '../context/AuthContext';

function renderRoute(path: string, roleCode: 'ADMIN' | 'SYSTEM_OWNER') {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/v1/auth/me')) {
        return new Response(
          JSON.stringify({
            user: {
              id: roleCode === 'SYSTEM_OWNER' ? 'o1' : 'a1',
              institutionalId: roleCode === 'SYSTEM_OWNER' ? 'BIET-OWN-001' : 'BIET-ADM-001',
              fullName: roleCode === 'SYSTEM_OWNER' ? 'Prof. Mahesh' : 'Kavitha',
              email: 'admin@bietdvg.edu',
              phone: null,
              department: 'Admin',
              roleCode,
              roleName: roleCode,
              interfaceTarget: 'ADMIN',
              status: 'ACTIVE',
              createdAt: '2026-12-01T00:00:00Z',
            },
            redirectTo: '/admin/dashboard',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/api/v1/admin/users')) {
        return new Response(
          JSON.stringify({
            users: [
              {
                id: 'u-staff',
                institutionalId: 'BIET-FAC-101',
                fullName: 'Dr. Ramesh Babu',
                email: 'ramesh@bietdvg.edu',
                phone: null,
                department: 'ISE',
                roleCode: 'TEACHING_STAFF',
                roleName: 'Teaching Staff',
                interfaceTarget: 'STUDENT_STAFF',
                status: 'ACTIVE',
                createdAt: '2026-12-01T00:00:00Z',
              },
            ],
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
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </AuthProvider>
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Phase 6 — System Owner Exclusive Controls in /admin/users', () => {
  it('hides Authorise Admin button from regular ADMIN and shows it to SYSTEM_OWNER', async () => {
    renderRoute('/admin/users', 'ADMIN');
    await waitFor(() => {
      expect(screen.getByText('Dr. Ramesh Babu')).toBeInTheDocument();
    });
    expect(screen.queryByText(/Authorise Admin/i)).not.toBeInTheDocument();

    vi.unstubAllGlobals();
    renderRoute('/admin/users', 'SYSTEM_OWNER');
    await waitFor(() => {
      expect(screen.getByText(/Authorise Admin/i)).toBeInTheDocument();
    });
  });
});
