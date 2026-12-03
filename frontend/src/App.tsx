import React, { useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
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
import { WhatsAppAccountsView } from './views/admin/WhatsAppAccountsView';
import { ApiWebhooksView } from './views/admin/ApiWebhooksView';
import { MetaBalanceView } from './views/admin/MetaBalanceView';
import { AdminAuthenticationView } from './views/admin/AdminAuthenticationView';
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
import { AnalyticsView } from './views/shared/AnalyticsView';
import { WalletBillingView } from './views/shared/WalletBillingView';
import { TransactionsView } from './views/shared/TransactionsView';
import { SettingsView } from './views/shared/SettingsView';

const LoadingScreen: React.FC = () => (
  <div className="min-h-screen bg-[#F5F7F8] flex flex-col items-center justify-center">
    <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-[#075E54] to-[#25D366] flex items-center justify-center text-white shadow-lg mb-4 animate-pulse">
      <span className="font-extrabold text-2xl tracking-wider">BB</span>
    </div>
    <p className="text-sm font-bold text-gray-800">BitByte Technologies</p>
    <p className="text-xs text-gray-500 mt-1">Connecting to WhatsApp SaaS Engine...</p>
  </div>
);

// 1. Dedicated Admin Dashboard (/admin/dashboard) - Untouched Admin Experience
const AdminDashboardApp: React.FC = () => {
  const { user, loading } = useAuth();
  const [currentTab, setCurrentTab] = useState('overview');

  if (loading) return <LoadingScreen />;
  if (!user) return <Navigate to="/login" replace />;
  if (user.role !== 'SUPERADMIN') return <Navigate to="/client/dashboard" replace />;

  return (
    <Layout currentTab={currentTab} setCurrentTab={setCurrentTab}>
      {currentTab === 'overview' && <OverviewView onNavigate={setCurrentTab} />}
      {currentTab === 'clients' && <ClientsView />}
      {currentTab === 'whatsapp-accounts' && <WhatsAppAccountsView />}
      {currentTab === 'inbox' && <InboxView />}
      {currentTab === 'contacts' && <ContactsView />}
      {currentTab === 'templates' && <TemplatesView />}
      {(currentTab === 'campaigns' || currentTab === 'marketing') && <CampaignsView initialCategory="MARKETING" onNavigate={setCurrentTab} />}
      {currentTab === 'utility' && <CampaignsView initialCategory="UTILITY" onNavigate={setCurrentTab} />}
      {currentTab === 'authentication' && <AdminAuthenticationView />}
      {currentTab === 'service' && <CampaignsView initialCategory="SERVICE" onNavigate={setCurrentTab} />}
      {currentTab === 'message-history' && <MessageHistoryView />}
      {currentTab === 'chatbot' && <ChatbotView />}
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

// 2. Dedicated Client Dashboard (/client/dashboard) - Completely Separate Client Portal
const ClientDashboardApp: React.FC = () => {
  const { user, loading } = useAuth();
  const [currentTab, setCurrentTab] = useState('overview');

  if (loading) return <LoadingScreen />;
  if (!user) return <Navigate to="/login" replace />;
  if (user.role === 'SUPERADMIN') return <Navigate to="/admin/dashboard" replace />;

  return (
    <ClientLayout currentTab={currentTab} setCurrentTab={setCurrentTab}>
      {currentTab === 'overview' && <ClientOverviewView onNavigate={setCurrentTab} />}
      {(currentTab === 'campaigns' || currentTab === 'marketing') && <CampaignsView initialCategory="MARKETING" onNavigate={setCurrentTab} />}
      {currentTab === 'utility' && <CampaignsView initialCategory="UTILITY" onNavigate={setCurrentTab} />}
      {currentTab === 'authentication' && <ClientAuthenticationView />}
      {currentTab === 'service' && <CampaignsView initialCategory="SERVICE" onNavigate={setCurrentTab} />}
      {currentTab === 'chatbot' && <ChatbotView />}
      {currentTab === 'inbox' && <InboxView />}
      {currentTab === 'message-history' && <MessageHistoryView />}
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
  return <Navigate to={user.role === 'SUPERADMIN' ? '/admin/dashboard' : '/client/dashboard'} replace />;
};

export const AppContent: React.FC = () => {
  const { user } = useAuth();
  const homeRedirect = user?.role === 'SUPERADMIN' ? '/admin/dashboard' : '/client/dashboard';

  return (
    <BrowserRouter>
      <Routes>
        {/* Public Landing Home */}
        <Route path="/" element={<LandingView />} />

        {/* Dedicated Separate Login Page */}
        <Route path="/login" element={<LoginView />} />

        {/* Dedicated Separate Register Page */}
        <Route path="/register" element={<RegisterView />} />

        {/* Separate Role-Based Dashboards */}
        <Route path="/admin/dashboard" element={<AdminDashboardApp />} />
        <Route path="/client/dashboard" element={<ClientDashboardApp />} />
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
