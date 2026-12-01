import { useState } from 'react';
import {
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  FileBarChart2,
  Inbox,
  LayoutDashboard,
  LogOut,
  Menu,
  PlusSquare,
  Settings,
  Shield,
  Users,
  X,
} from 'lucide-react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

const ADMIN_NAV = [
  { to: '/admin/dashboard', label: 'Admin Dashboard', icon: LayoutDashboard },
  { to: '/admin/found-reports', label: 'Awaiting Deposit Queue', icon: Inbox },
  { to: '/admin/inventory', label: 'Physical Inventory', icon: Boxes },
  { to: '/admin/inventory/new', label: 'Manual Registration', icon: PlusSquare },
  { to: '/admin/claims', label: 'Claims Verification', icon: ClipboardCheck },
  { to: '/admin/returns', label: 'Returns & Handover', icon: CheckCircle2 },
  { to: '/admin/users', label: 'Users & Authority', icon: Users },
  { to: '/admin/reports', label: 'Escalations & Audit Logs', icon: FileBarChart2 },
  { to: '/admin/settings', label: 'Campus Settings', icon: Settings },
];

export function AdminLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 flex">
      {sidebarOpen && (
        <div
          className="no-print fixed inset-0 z-30 bg-slate-900/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <aside
        className={`no-print fixed inset-y-0 left-0 z-40 w-68 transform bg-slate-950 text-slate-100 transition-transform lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-full flex-col">
          <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
            <Link to="/admin/dashboard" className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-500 text-slate-950">
                <Shield className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-white">BIET Admin Desk</div>
                <div className="text-[11px] text-amber-300">
                  {user?.roleCode === 'SYSTEM_OWNER' ? 'System Owner' : 'Custody Admin'}
                </div>
              </div>
            </Link>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              className="rounded p-1 text-slate-400 hover:bg-slate-800 lg:hidden"
              aria-label="Close admin sidebar"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Admin Navigation">
            {ADMIN_NAV.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/admin/inventory'}
                  onClick={() => setSidebarOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                      isActive
                        ? 'bg-amber-500 text-slate-950 font-semibold'
                        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`
                  }
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </nav>

          <div className="border-t border-slate-800 p-4">
            <div className="mb-3">
              <div className="text-xs font-semibold text-white">{user?.fullName}</div>
              <div className="text-[11px] text-slate-400">
                {user?.institutionalId} · {user?.roleName}
              </div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-20 flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 sm:px-6 lg:hidden">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="rounded-lg border border-slate-200 p-2 text-slate-700 hover:bg-slate-100"
            aria-label="Open admin sidebar"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="text-sm font-bold text-slate-900">
            BIET Lost &amp; Found — Admin Desk
          </span>
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
            {user?.roleCode}
          </span>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
