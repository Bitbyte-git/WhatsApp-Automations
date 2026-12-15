import React, { useState, useEffect } from 'react';
import {
  LayoutDashboard,
  MessageSquare,
  Users,
  FileCode,
  Send,
  BarChart3,
  Wallet,
  Receipt,
  Settings,
  LogOut,
  Menu,
  X,
  History,
  Smartphone,
  Bot,
  Package,
  Headphones,
  ChevronDown,
  ChevronRight,
  Layers,
  CheckCircle2,
  Building2,
  Key,
  Bell,
  Crown,
  ArrowRight,
  ArrowLeft,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ConnectWhatsAppModal } from './ConnectWhatsAppModal';
import { api } from '../services/api';

interface ClientLayoutProps {
  currentTab: string;
  setCurrentTab: (tab: string) => void;
  hideSidebar?: boolean;
  children: React.ReactNode;
}

export const ClientLayout: React.FC<ClientLayoutProps> = ({
  currentTab,
  setCurrentTab,
  hideSidebar = false,
  children,
}) => {
  const { user, logout } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [connectModalOpen, setConnectModalOpen] = useState(false);
  const [servicesOpen, setServicesOpen] = useState(true);
  const [connectedAccount, setConnectedAccount] = useState<any>(null);
  const [creditBalance, setCreditBalance] = useState<number | null>(null);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState<any[]>([]);

  const fetchConnectedAccount = async () => {
    try {
      const res = await api.getWhatsAppAccounts();
      const accounts = Array.isArray(res) ? res : res?.results || [];
      const connected = accounts.find((a: any) => a.connection_status === 'CONNECTED');
      if (connected) {
        setConnectedAccount(connected);
      } else {
        setConnectedAccount(null);
      }
    } catch {
      setConnectedAccount(null);
    }
  };

  const fetchWalletBalance = async () => {
    try {
      const res = await api.getWallet();
      if (res && res.balance !== undefined) {
        setCreditBalance(parseFloat(String(res.balance)));
      }
    } catch {
      // silent fallback
    }
  };

  useEffect(() => {
    fetchConnectedAccount();
    fetchWalletBalance();
    const onWalletUpdate = () => fetchWalletBalance();
    window.addEventListener('bitbyte-wallet-updated', onWalletUpdate);
    return () => window.removeEventListener('bitbyte-wallet-updated', onWalletUpdate);
  }, [user]);

  useEffect(() => {
    fetchWalletBalance();
    api.getNotifications().then((data) => {
      if (Array.isArray(data)) setNotifications(data);
      else if (data && data.results) setNotifications(data.results);
    }).catch(() => {});
  }, [currentTab]);

  const clientName = user?.client_details?.name || 'My Business';

  const serviceItems = [
    { id: 'marketing', label: 'Marketing', icon: Send, badge: 'Offers' },
    { id: 'utility', label: 'Utility', icon: Package, badge: 'Orders' },
    { id: 'authentication', label: 'Authentication', icon: Key, badge: 'OTP' },
    { id: 'service', label: 'Service', icon: Headphones, badge: '24h' },
    { id: 'ecommerce', label: 'E-commerce', icon: Package, badge: 'Products' },
    { id: 'chatbot', label: 'Chatbot', icon: Bot, badge: 'AI' },
  ];

  const topNavItems = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'business-profile', label: 'Business Profile', icon: Building2 },
    { id: 'templates', label: 'Meta Templates', icon: FileCode },
  ];

  const bottomNavItems = [
    { id: 'delivery-logs', label: 'Delivery Logs', icon: History },
    { id: 'team-inbox', label: 'Team Inbox', icon: MessageSquare },
    { id: 'contacts', label: 'Contacts', icon: Users },
    { id: 'parcel-loads', label: 'Order', icon: Package },
    { id: 'bookings', label: 'Bookings', icon: Receipt },
    { id: 'confirm-bookings', label: 'Confirm Booking', icon: Receipt },
    { id: 'billing', label: 'Wallet & Plans', icon: Wallet },
    { id: 'transactions', label: 'Transactions', icon: Receipt },
    { id: 'analytics', label: 'Reports & Analytics', icon: BarChart3 },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const allNavItems = [...topNavItems, ...bottomNavItems];

  const isServiceActive = ['marketing', 'campaigns', 'utility', 'authentication', 'service', 'ecommerce', 'chatbot'].includes(currentTab);

  const getPageTitle = (tab: string) => {
    if (tab === 'marketing' || tab === 'campaigns') return 'Marketing Broadcast Studio';
    if (tab === 'utility') return 'Utility Notifications';
    if (tab === 'authentication') return 'Authentication / OTP';
    if (tab === 'service') return 'Customer Service';
    if (tab === 'ecommerce') return 'E-commerce';
    if (tab === 'chatbot') return 'AI Autonomous Chatbot';
    const found = allNavItems.find((n) => n.id === tab);
    return found ? found.label : 'Client Portal';
  };

  const renderNavButtons = () => (
    <>
      {/* Top Items: Overview, Business Profile, Meta Templates */}
      <div className="space-y-1">
        {topNavItems.map((item) => {
          const Icon = item.icon;
          const active = currentTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => {
                setCurrentTab(item.id);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
                active
                  ? 'bg-[#075E54] text-white shadow-sm'
                  : 'text-gray-600 hover:bg-emerald-50 hover:text-[#075E54]'
              }`}
            >
              <Icon className={`w-4 h-4 mr-3 transition-colors ${active ? 'text-[#25D366]' : 'text-gray-400'}`} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Services Dropdown/Group */}
      <div className="pt-2">
        <button
          onClick={() => setServicesOpen(!servicesOpen)}
          className={`w-full flex items-center justify-between px-3.5 py-2 rounded-xl text-xs font-bold uppercase tracking-wider transition-all ${
            isServiceActive ? 'text-[#075E54] bg-emerald-50/70' : 'text-slate-500 hover:bg-slate-50'
          }`}
        >
          <div className="flex items-center space-x-2.5">
            <Layers className={`w-4 h-4 ${isServiceActive ? 'text-[#075E54]' : 'text-slate-400'}`} />
            <span>Services</span>
          </div>
          {servicesOpen ? (
            <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
          )}
        </button>

        {servicesOpen && (
          <div className="ml-3 pl-2.5 border-l-2 border-emerald-100 mt-1 space-y-0.5">
            {serviceItems.map((item) => {
              const Icon = item.icon;
              const active =
                currentTab === item.id || (item.id === 'marketing' && currentTab === 'campaigns');
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    setCurrentTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-bold transition-all ${
                    active
                      ? 'bg-[#075E54] text-white shadow-xs'
                      : 'text-slate-600 hover:bg-emerald-50 hover:text-[#075E54]'
                  }`}
                >
                  <div className="flex items-center space-x-2.5">
                    <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#25D366]' : 'text-slate-400'}`} />
                    <span>{item.label}</span>
                  </div>
                  <span
                    className={`text-[9px] uppercase px-1.5 py-0.5 rounded font-extrabold ${
                      active
                        ? 'bg-emerald-800 text-emerald-200'
                        : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {item.badge}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom Nav Items: Delivery Logs, Team Inbox, Contacts, Wallet & Plans, Transactions, Reports & Analytics, Settings */}
      <div className="pt-2 border-t border-slate-100 space-y-1">
        {bottomNavItems.map((item) => {
          const Icon = item.icon;
          const active = currentTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => {
                setCurrentTab(item.id);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
                active
                  ? 'bg-[#075E54] text-white shadow-sm'
                  : 'text-gray-600 hover:bg-emerald-50 hover:text-[#075E54]'
              }`}
            >
              <Icon className={`w-4 h-4 mr-3 transition-colors ${active ? 'text-[#25D366]' : 'text-gray-400'}`} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>
    </>
  );

  return (
    <div className="flex h-screen bg-[#F5FBF7] overflow-hidden">
      {/* Client Desktop Sidebar */}
      {!hideSidebar && (
      <aside className="hidden lg:flex flex-col w-64 bg-white border-r border-slate-200 shadow-xs z-30">
        {/* Brand Header */}
        <div className="flex items-center px-5 h-20 border-b border-slate-200/80 bg-white">
          <div className="flex items-center gap-3">
            <img
              src="/assets/BB-logo.png"
              alt="Bit Byte Technologies"
              className="h-11 w-auto object-contain shrink-0"
            />
            <div className="border-l border-slate-200 pl-3 flex flex-col justify-center">
              <span className="font-extrabold text-[13px] text-slate-900 tracking-tight leading-none">
                WhatsApp
              </span>
              <span className="text-[11px] font-bold text-[#075E54] tracking-wide uppercase mt-1 leading-none">
                Automation
              </span>
            </div>
          </div>
        </div>

        {/* Navigation Items (Smooth thin scrollbar, clean spacing) */}
        <div className="flex-1 overflow-y-auto scroll-smooth px-3 py-4 space-y-1 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-emerald-200/70 hover:[&::-webkit-scrollbar-thumb]:bg-emerald-300">
          {renderNavButtons()}
        </div>

        {/* Upgrade to Pro Card — Shown ONLY when Wallet Balance is 0 */}
        {creditBalance !== null && creditBalance <= 0 && (
          <div className="px-3 pb-4 pt-2 border-t border-slate-100/80">
            <div className="rounded-2xl bg-gradient-to-br from-[#E8F9EF] via-[#F5FBF7] to-[#E8F9EF] border border-[#DCEFE4] p-3.5 text-center space-y-2 shadow-2xs">
              <div className="w-8 h-8 mx-auto rounded-xl bg-gradient-to-br from-[#16A765] to-[#25D366] flex items-center justify-center text-white shadow-xs">
                <Crown className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs font-extrabold text-[#17211D]">Upgrade to Pro</p>
                <p className="text-[10px] text-[#718078] leading-snug mt-0.5">
                  Wallet balance is ₹0.00. Add credits to unlock broadcasts &amp; automation.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCurrentTab('billing')}
                className="w-full py-2 px-3 rounded-xl bg-gradient-to-r from-[#16A765] to-[#25D366] hover:from-[#075E54] hover:to-[#16A765] text-white text-[11px] font-bold shadow-xs transition-all flex items-center justify-center gap-1 cursor-pointer"
              >
                <span>Upgrade Now</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>
          </div>
        )}
      </aside>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top Bar */}
        <header className="h-16 bg-white border-b border-slate-200/80 px-4 sm:px-6 flex items-center justify-between shrink-0 z-20">
          <div className="flex items-center space-x-3">
            {hideSidebar ? (
              <button
                type="button"
                onClick={() => setCurrentTab('overview')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#F5FBF7] hover:bg-[#E8F9EF] border border-[#DCEFE4] text-xs font-bold text-[#075E54] transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Overview</span>
              </button>
            ) : (
              <button
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100"
              >
                <Menu className="w-5 h-5" />
              </button>
            )}
            <span className="font-bold text-slate-700 text-xs hidden sm:inline">{clientName}</span>
          </div>

          <div className="flex items-center space-x-2.5">
            {/* Always-Visible Top-Right Credit Balance Card */}
            <button
              type="button"
              onClick={() => setCurrentTab('billing')}
              title={
                creditBalance !== null && creditBalance <= 0
                  ? 'Credits empty! Contact Bit Byte Technologies Admin to top up.'
                  : 'Available messaging credit balance'
              }
              className={`inline-flex items-center space-x-2 px-3 py-1.5 rounded-xl border text-xs font-bold shadow-xs transition-all cursor-pointer ${
                creditBalance !== null && creditBalance <= 0
                  ? 'bg-rose-50 hover:bg-rose-100 border-rose-300 text-rose-800'
                  : 'bg-slate-50 hover:bg-emerald-50 border-slate-200 hover:border-emerald-300 text-slate-900'
              }`}
            >
              <Wallet
                className={`w-3.5 h-3.5 ${
                  creditBalance !== null && creditBalance <= 0 ? 'text-rose-600' : 'text-[#075E54]'
                }`}
              />
              <span className="hidden sm:inline text-[11px] font-semibold text-slate-500">Balance:</span>
              <span className="font-mono font-black">
                {creditBalance === null
                  ? '...'
                  : `₹${creditBalance.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
              </span>
              {creditBalance !== null && creditBalance <= 0 && (
                <span className="text-[9px] bg-rose-600 text-white px-1.5 py-0.5 rounded font-extrabold uppercase">
                  Empty
                </span>
              )}
            </button>

            {connectedAccount && connectedAccount.connection_status === 'CONNECTED' ? (
              <button
                onClick={() => setConnectModalOpen(true)}
                title="Click to view connected WhatsApp account details"
                className="inline-flex items-center space-x-2 px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-900 text-xs font-bold shadow-xs transition-all cursor-pointer group"
              >
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                <Smartphone className="w-3.5 h-3.5 text-emerald-600 group-hover:scale-110 transition-transform" />
                <span className="font-mono text-emerald-950 font-black">
                  {connectedAccount.display_phone_number || connectedAccount.phone_number}
                </span>
                <span className="hidden md:inline text-[9px] bg-emerald-200/90 text-emerald-900 px-1.5 py-0.5 rounded font-extrabold uppercase tracking-wide">
                  Connected
                </span>
              </button>
            ) : (
              <button
                onClick={() => setConnectModalOpen(true)}
                className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-[#25D366] hover:bg-[#1ebe5d] text-white text-xs font-bold shadow-xs transition-all cursor-pointer"
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Connect WhatsApp</span>
              </button>
            )}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotificationsOpen(!notificationsOpen)}
                className="p-2 text-slate-500 hover:text-[#075E54] hover:bg-[#E8F9EF] rounded-xl relative transition-colors"
                title="Notifications"
              >
                <Bell className="w-4 h-4" />
                {notifications.length > 0 && (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#25D366] ring-2 ring-white" />
                )}
              </button>
              {notificationsOpen && (
                <div className="absolute right-0 mt-2 w-72 bg-white rounded-2xl shadow-xl border border-[#DCEFE4] p-3 z-50">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                    <span className="font-bold text-xs text-[#17211D]">Notifications</span>
                    <span className="text-[10px] text-[#718078]">{notifications.length}</span>
                  </div>
                  <div className="max-h-56 overflow-y-auto">
                    {notifications.length === 0 ? (
                      <p className="text-xs text-[#718078] p-4 text-center">No notifications yet.</p>
                    ) : (
                      notifications.map((n: any) => (
                        <div key={n.id} className="px-2 py-2 border-b border-slate-50 text-xs">
                          <p className="font-semibold text-[#17211D]">{n.title}</p>
                          <p className="text-[#718078] mt-0.5">{n.message}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setCurrentTab('settings')}
              title={user?.full_name || 'Profile Settings'}
              className="w-8 h-8 rounded-full bg-[#E8F9EF] border border-[#DCEFE4] text-[#075E54] flex items-center justify-center font-black text-xs shrink-0 hover:border-[#25D366] transition-colors"
            >
              {user?.full_name?.charAt(0)?.toUpperCase() || 'C'}
            </button>

            <button
              onClick={logout}
              className="p-2 text-slate-400 hover:text-rose-600 rounded-xl hover:bg-rose-50 transition-colors"
              title="Logout"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Dynamic View Body */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
          {children}
        </main>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/50" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative w-72 max-w-[85%] bg-white h-full flex flex-col shadow-2xl z-10">
            <div className="flex items-center justify-between px-5 h-16 border-b border-slate-100">
              <span className="font-black text-base text-slate-900">{clientName}</span>
              <button onClick={() => setMobileMenuOpen(false)} className="p-1.5 text-slate-500">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-1">
              {renderNavButtons()}
            </div>
          </div>
        </div>
      )}

      {/* Connect WhatsApp Modal */}
      <ConnectWhatsAppModal
        isOpen={connectModalOpen}
        onClose={() => {
          setConnectModalOpen(false);
          fetchConnectedAccount();
        }}
        onSuccess={() => fetchConnectedAccount()}
      />
    </div>
  );
};
