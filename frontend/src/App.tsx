import React from 'react';
import { BrowserRouter, Routes, Route, Navigate, useParams, useNavigate } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import { Layout } from './components/Layout';
import { ClientLayout } from './components/ClientLayout';
// Public Views
import { LandingView } from './views/public/LandingView';
import { LoginView } from './views/public/LoginView';
import { RegisterView } from './views/public/RegisterView';
import { LegalView } from './views/public/LegalView';

// Superadmin-Only Views
import { OverviewView } from './views/admin/AdminOverviewView';
import { ClientsView } from './views/admin/ClientsView';
import { SecureDataView } from './views/admin/SecureDataView';
import { WhatsAppAccountsView } from './views/admin/WhatsAppAccountsView';
import { ApiWebhooksView } from './views/admin/ApiWebhooksView';
import { MetaBalanceView } from './views/admin/MetaBalanceView';
import { AdminAuthenticationView } from './views/admin/AdminAuthenticationView';
import { ApiProviderView } from './views/admin/ApiProviderView';
import { AdminBusinessProfileView } from './views/admin/AdminBusinessProfileView';

// Client-Only Views
import { ClientOverviewView } from './views/client/ClientOverviewView';
import { ClientAuthenticationView } from './views/client/ClientAuthenticationView';
import { ClientBusinessProfileView } from './views/client/ClientBusinessProfileView';

// Shared Portal Views (Admin & Client)
import { InboxView } from './views/shared/InboxView';
import { ContactsView } from './views/shared/ContactsView';
import { TemplatesView } from './views/shared/TemplatesView';
import { CampaignsView } from './views/shared/CampaignsView';
import { MessageHistoryView } from './views/shared/MessageHistoryView';
import { ChatbotView } from './views/shared/ChatbotView';
import { PayrollAttendanceView } from './views/shared/PayrollAttendanceView';
import { LeavesView } from './views/shared/LeavesView';
import { ParcelLoadsView } from './views/shared/ParcelLoadsView';
import { BookingsView } from './views/shared/BookingsView';
import { EcommerceView } from './views/shared/EcommerceView';
import { AnalyticsView } from './views/shared/AnalyticsView';
import { WalletBillingView } from './views/shared/WalletBillingView';
import { TransactionsView } from './views/shared/TransactionsView';
import { SettingsView } from './views/shared/SettingsView';

const LoadingScreen: React.FC = () => (
  <div className="min-h-screen bg-[#F5F7F8] flex flex-col items-center justify-center">
    <img
      src="/assets/loading-logo.jpeg"
      alt="BitByte Technologies"
      className="w-16 h-16 rounded-2xl object-cover shadow-lg mb-4 animate-pulse"
    />
    <p className="text-sm font-bold text-gray-800">Bit Byte Technologies</p>
    <p className="text-xs text-gray-500 mt-1">Connecting to WhatsApp Engine...</p>
  </div>
);

const ADMIN_TABS = new Set([
  'overview',
  'clients',
  'whatsapp-accounts',
  'team-inbox',
  'contacts',
  'templates',
  'campaigns',
  'marketing',
  'utility',
  'authentication',
  'service',
  'ecommerce',
  'delivery-logs',
  'chatbot',
  'hr-payroll',
  'secure-data',
  'api-provider',
  'leaves',
  'parcel-loads',
  'bookings',
  'confirm-bookings',
  'analytics',
  'billing',
  'transactions',
  'webhooks',
  'meta-balance',
  'business-profile',
  'settings',
]);

const CLIENT_TABS = new Set([
  'overview',
  'campaigns',
  'marketing',
  'utility',
  'authentication',
  'service',
  'ecommerce',
  'chatbot',
  'hr-payroll',
  'secure-data',
  'api-provider',
  'leaves',
  'parcel-loads',
  'bookings',
  'confirm-bookings',
  'team-inbox',
  'delivery-logs',
  'contacts',
  'templates',
  'billing',
  'transactions',
  'analytics',
  'business-profile',
  'settings',
]);

// 1. Dedicated Admin Portal (/admin/:tab) - Real URL per page
const AdminDashboardApp: React.FC = () => {
  const { user, loading } = useAuth();
  const { tab } = useParams<{ tab?: string }>();
  const navigate = useNavigate();

  if (loading) return <LoadingScreen />;
  if (!user) return <Navigate to="/login" replace />;
  if (user.role !== 'SUPERADMIN') return <Navigate to="/client/overview" replace />;

  const currentTab = tab || 'overview';
  if (currentTab === 'dashboard') return <Navigate to="/admin/overview" replace />;
  if (currentTab === 'message-history') return <Navigate to="/admin/delivery-logs" replace />;
  if (currentTab === 'inbox') return <Navigate to="/admin/team-inbox" replace />;
  if (!ADMIN_TABS.has(currentTab)) return <Navigate to="/admin/overview" replace />;

  const setCurrentTab = (nextTab: string) => {
    navigate(`/admin/${nextTab}`);
  };

  return (
    <Layout currentTab={currentTab} setCurrentTab={setCurrentTab}>
      {currentTab === 'overview' && <OverviewView onNavigate={setCurrentTab} />}
      {currentTab === 'clients' && <ClientsView />}
      {currentTab === 'whatsapp-accounts' && <WhatsAppAccountsView />}
      {currentTab === 'team-inbox' && <InboxView />}
      {currentTab === 'contacts' && <ContactsView />}
      {currentTab === 'templates' && <TemplatesView />}
      {(currentTab === 'campaigns' || currentTab === 'marketing') && <CampaignsView initialCategory="MARKETING" onNavigate={setCurrentTab} />}
      {currentTab === 'utility' && <CampaignsView initialCategory="UTILITY" onNavigate={setCurrentTab} />}
      {currentTab === 'authentication' && <AdminAuthenticationView />}
      {currentTab === 'api-provider' && <ApiProviderView />}
      {currentTab === 'service' && <CampaignsView initialCategory="SERVICE" onNavigate={setCurrentTab} />}
      {currentTab === 'ecommerce' && <EcommerceView />}
      {currentTab === 'delivery-logs' && <MessageHistoryView />}
      {currentTab === 'chatbot' && <ChatbotView />}
      {currentTab === 'hr-payroll' && <PayrollAttendanceView />}
      {currentTab === 'secure-data' && <SecureDataView />}
      {currentTab === 'leaves' && <LeavesView />}
      {currentTab === 'parcel-loads' && <ParcelLoadsView />}
      {currentTab === 'bookings' && <BookingsView />}
      {currentTab === 'confirm-bookings' && <BookingsView confirmedOnly />}
      {currentTab === 'analytics' && <AnalyticsView />}
      {currentTab === 'billing' && <WalletBillingView />}
      {currentTab === 'transactions' && <TransactionsView />}
      {currentTab === 'webhooks' && <ApiWebhooksView />}
      {currentTab === 'meta-balance' && <MetaBalanceView />}
      {currentTab === 'settings' && <SettingsView />}
      {currentTab === 'business-profile' && <AdminBusinessProfileView />}
    </Layout>
  );
};

// 2. Dedicated Client Portal (/client/:tab) - Real URL per page
const ClientDashboardApp: React.FC = () => {
  const { user, loading } = useAuth();
  const { tab } = useParams<{ tab?: string }>();
  const navigate = useNavigate();

  if (loading) return <LoadingScreen />;
  if (!user) return <Navigate to="/login" replace />;
  if (user.role === 'SUPERADMIN') return <Navigate to="/admin/overview" replace />;

  const currentTab = tab || 'overview';
  if (currentTab === 'dashboard') return <Navigate to="/client/overview" replace />;
  if (currentTab === 'message-history') return <Navigate to="/client/delivery-logs" replace />;
  if (currentTab === 'inbox') return <Navigate to="/client/team-inbox" replace />;
  if (!CLIENT_TABS.has(currentTab)) return <Navigate to="/client/overview" replace />;

  const setCurrentTab = (nextTab: string) => {
    navigate(`/client/${nextTab}`);
  };

  return (
    <ClientLayout currentTab={currentTab} setCurrentTab={setCurrentTab}>
      {currentTab === 'overview' && <ClientOverviewView onNavigate={setCurrentTab} />}
      {(currentTab === 'campaigns' || currentTab === 'marketing') && <CampaignsView initialCategory="MARKETING" onNavigate={setCurrentTab} />}
      {currentTab === 'utility' && <CampaignsView initialCategory="UTILITY" onNavigate={setCurrentTab} />}
      {currentTab === 'authentication' && <ClientAuthenticationView />}
      {currentTab === 'service' && <CampaignsView initialCategory="SERVICE" onNavigate={setCurrentTab} />}
      {currentTab === 'ecommerce' && <EcommerceView />}
      {currentTab === 'chatbot' && <ChatbotView />}
      {currentTab === 'hr-payroll' && <PayrollAttendanceView />}
      {currentTab === 'secure-data' && <SecureDataView />}
      {currentTab === 'leaves' && <LeavesView />}
      {currentTab === 'parcel-loads' && <ParcelLoadsView />}
      {currentTab === 'bookings' && <BookingsView />}
      {currentTab === 'confirm-bookings' && <BookingsView confirmedOnly />}
      {currentTab === 'team-inbox' && <InboxView />}
      {currentTab === 'delivery-logs' && <MessageHistoryView />}
      {currentTab === 'contacts' && <ContactsView />}
      {currentTab === 'templates' && <TemplatesView />}
      {currentTab === 'billing' && <WalletBillingView />}
      {currentTab === 'transactions' && <TransactionsView />}
      {currentTab === 'analytics' && <AnalyticsView />}
      {currentTab === 'settings' && <SettingsView />}
      {currentTab === 'business-profile' && <ClientBusinessProfileView />}
    </ClientLayout>
  );
};

// Role-based smart redirect for /dashboard
const RoleDashboardRedirect: React.FC = () => {
  const { user, loading } = useAuth();
  if (loading) return <LoadingScreen />;
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={user.role === 'SUPERADMIN' ? '/admin/overview' : '/client/overview'} replace />;
};

export const AppContent: React.FC = () => {
  return (
    <BrowserRouter>
      <Routes>
        {/* Public Landing Home */}
        <Route path="/" element={<LandingView />} />

        {/* Dedicated Separate Login Page */}
        <Route path="/login" element={<LoginView />} />

        {/* Dedicated Separate Register Page */}
        <Route path="/register" element={<RegisterView />} />

        {/* Separate Role-Based Portals with Real Per-Page URLs */}
        <Route path="/admin" element={<Navigate to="/admin/overview" replace />} />
        <Route path="/admin/:tab" element={<AdminDashboardApp />} />
        <Route path="/client" element={<Navigate to="/client/overview" replace />} />
        <Route path="/client/:tab" element={<ClientDashboardApp />} />
        <Route path="/dashboard" element={<RoleDashboardRedirect />} />

        {/* Public Legal & Meta Review Compliance Pages */}
        <Route path="/privacy-policy" element={<LegalView section="privacy" />} />
        <Route path="/terms" element={<LegalView section="terms" />} />
        <Route path="/data-deletion" element={<LegalView section="deletion" />} />

        {/* Fallback Catch-all */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
};

export default AppContent;
