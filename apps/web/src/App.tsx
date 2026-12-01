import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { HomeRedirect, RequireInterface } from './components/RouteGuards';
import { AuthProvider } from './context/AuthContext';
import { AdminLayout } from './layouts/AdminLayout';
import { StudentStaffLayout } from './layouts/StudentStaffLayout';
import { LoginPage } from './pages/LoginPage';
import { AdminClaimsPage } from './pages/admin/AdminClaimsPage';
import { AdminDashboardPage } from './pages/admin/AdminDashboardPage';
import { AdminFoundReportsPage } from './pages/admin/AdminFoundReportsPage';
import { AdminInventoryPage } from './pages/admin/AdminInventoryPage';
import { AdminManualRegistrationPage } from './pages/admin/AdminManualRegistrationPage';
import { AdminReportsPage } from './pages/admin/AdminReportsPage';
import { AdminReturnsPage } from './pages/admin/AdminReturnsPage';
import { AdminSettingsPage } from './pages/admin/AdminSettingsPage';
import { AdminUsersPage } from './pages/admin/AdminUsersPage';
import { BrowseItemsPage } from './pages/student/BrowseItemsPage';
import { ItemDetailPage } from './pages/student/ItemDetailPage';
import { MyActivityPage } from './pages/student/MyActivityPage';
import { NotificationsPage } from './pages/student/NotificationsPage';
import { ProfilePage } from './pages/student/ProfilePage';
import { ReportFoundPage } from './pages/student/ReportFoundPage';
import { ReportLostPage } from './pages/student/ReportLostPage';
import { StudentDashboardPage } from './pages/student/StudentDashboardPage';

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<HomeRedirect />} />
      <Route path="/login" element={<LoginPage />} />

      {/* Student & Staff Interface */}
      <Route
        element={
          <RequireInterface target="STUDENT_STAFF">
            <StudentStaffLayout />
          </RequireInterface>
        }
      >
        <Route path="/dashboard" element={<StudentDashboardPage />} />
        <Route path="/browse" element={<BrowseItemsPage />} />
        <Route path="/items/:id" element={<ItemDetailPage />} />
        <Route path="/report/lost" element={<ReportLostPage />} />
        <Route path="/report/found" element={<ReportFoundPage />} />
        <Route path="/my-activity" element={<MyActivityPage />} />
        <Route path="/notifications" element={<NotificationsPage />} />
        <Route path="/profile" element={<ProfilePage />} />
      </Route>

      {/* Authorised Administrator Interface */}
      <Route
        element={
          <RequireInterface target="ADMIN">
            <AdminLayout />
          </RequireInterface>
        }
      >
        <Route path="/admin/dashboard" element={<AdminDashboardPage />} />
        <Route path="/admin/found-reports" element={<AdminFoundReportsPage />} />
        <Route path="/admin/inventory" element={<AdminInventoryPage />} />
        <Route path="/admin/inventory/new" element={<AdminManualRegistrationPage />} />
        <Route path="/admin/claims" element={<AdminClaimsPage />} />
        <Route path="/admin/returns" element={<AdminReturnsPage />} />
        <Route path="/admin/users" element={<AdminUsersPage />} />
        <Route path="/admin/reports" element={<AdminReportsPage />} />
        <Route path="/admin/settings" element={<AdminSettingsPage />} />
      </Route>

      <Route path="*" element={<HomeRedirect />} />
    </Routes>
  );
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
