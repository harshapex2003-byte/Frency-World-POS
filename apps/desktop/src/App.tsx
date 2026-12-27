import React from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { AppShell } from './components/AppShell';
import { ToastContainer } from './components/UiPrimitives';
import { SetupWizardPage } from './pages/SetupWizardPage';
import { LoginPage } from './pages/LoginPage';
import { Curtain } from './components/AuthScene';
import { PosPage } from './pages/PosPage';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { SupervisorDashboardPage } from './pages/SupervisorDashboardPage';
import { InventoryPage } from './pages/InventoryPage';
import { StockCountPage } from './pages/StockCountPage';
import { ServicesPage } from './pages/ServicesPage';
import { SalesHistoryPage } from './pages/SalesHistoryPage';
import { CustomersSuppliersPage } from './pages/CustomersSuppliersPage';
import { CashRegisterExpensesPage } from './pages/CashRegisterExpensesPage';
import { ReportsPage } from './pages/ReportsPage';
import { HardwareSettingsPage } from './pages/HardwareSettingsPage';
import { BackupRecoveryPage } from './pages/BackupRecoveryPage';
import { UsersPermissionsPage } from './pages/UsersPermissionsPage';
import { SettingsPage } from './pages/SettingsPage';

const AppRouter: React.FC = () => {
  const { loading, needsSetup, session, activeRoute } = useApp();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#172554] text-white text-sm font-bold">
        Starting Frency World Smart POS &amp; ERP Pro...
      </div>
    );
  }

  if (needsSetup) return <SetupWizardPage />;
  if (!session) return <LoginPage />;

  const renderPage = () => {
    switch (activeRoute) {
      case 'admin_dashboard':
        return <AdminDashboardPage />;
      case 'supervisor_dashboard':
        return <SupervisorDashboardPage />;
      case 'pos':
        return <PosPage />;
      case 'inventory':
        return <InventoryPage />;
      case 'stock_count':
        return <StockCountPage />;
      case 'services':
        return <ServicesPage />;
      case 'sales_history':
        return <SalesHistoryPage />;
      case 'customers_suppliers':
        return <CustomersSuppliersPage />;
      case 'cash_expenses':
        return <CashRegisterExpensesPage />;
      case 'reports':
        return <ReportsPage />;
      case 'hardware':
        return <HardwareSettingsPage />;
      case 'backups':
        return <BackupRecoveryPage />;
      case 'users':
        return <UsersPermissionsPage />;
      case 'settings':
        return <SettingsPage />;
      default:
        return <PosPage />;
    }
  };

  return <AppShell>
      <Curtain />{renderPage()}</AppShell>;
};

export const App: React.FC = () => (
  <AppProvider>
    <AppRouter />
    <ToastContainer />
  </AppProvider>
);

export default App;
