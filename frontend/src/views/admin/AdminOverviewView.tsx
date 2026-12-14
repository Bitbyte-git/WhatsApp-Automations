import React, { useEffect, useState } from 'react';
import {
  AlertCircle, ArrowRight, BarChart3, CheckCheck, FileCode, Megaphone,
  MessageSquare, Plus, Send, Smartphone, Users, Wallet,
} from 'lucide-react';
import { OverviewSkeleton } from '../../components/Skeleton';
import { Badge } from '../../components/Badge';
import { api } from '../../services/api';
import { Client, Message, OverviewStats, WalletTransaction } from '../../types';
import { useAuth } from '../../context/AuthContext';

type Range = 'today' | '7d' | '30d';
type Activity = {
  recent_clients: Client[];
  recent_transactions: WalletTransaction[];
  recent_messages: Message[];
};
type Analytics = {
  time_series: { date: string; sent: number; delivered: number; failed: number }[];
};
type ChartData = { scope: string | null; range: Range; analytics: Analytics };
type UsageRange = 'all' | '30d' | '90d' | '180d' | '365d';
type UsageData = { scope: string | null; range: UsageRange; categories: OverviewStats['category_breakdown'] };

const rangeLabels: Record<Range, string> = {
  today: 'Today',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
};
const usageRangeLabels: Record<UsageRange, string> = {
  all: 'All time',
  '30d': '1 month · 30 days',
  '90d': '3 months · 90 days',
  '180d': '6 months · 180 days',
  '365d': '1 year · 365 days',
};

const number = (value: number) => value.toLocaleString('en-IN');
const money = (value: number) => value.toLocaleString('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const MessageChart: React.FC<{ data: Analytics; range: Range }> = ({ data, range }) => {
  const [selected, setSelected] = useState<number | null>(null);
  const points = data.time_series;
  const max = Math.max(4, Math.ceil(Math.max(0, ...points.map((point) => point.sent)) / 4) * 4);
  const left = 44;
  const right = 602;
  const top = 18;
  const bottom = 178;
  const coordinates = points.map((point, index) => ({
    ...point,
    x: points.length === 1 ? (left + right) / 2 : left + index * (right - left) / (points.length - 1),
    y: bottom - point.sent / max * (bottom - top),
  }));
  const line = coordinates.reduce((path, point, index) => {
    if (index === 0) return `M ${point.x} ${point.y}`;
    const previous = coordinates[index - 1];
    const middle = (previous.x + point.x) / 2;
    return `${path} C ${middle} ${previous.y}, ${middle} ${point.y}, ${point.x} ${point.y}`;
  }, '');
  const area = coordinates.length > 1
    ? `${line} L ${coordinates[coordinates.length - 1].x} ${bottom} L ${coordinates[0].x} ${bottom} Z`
    : '';
  const activePoint = coordinates[selected !== null && coordinates[selected] ? selected : coordinates.length - 1];
  const labelStep = Math.ceil((points.length - 1) / 5);

  if (!points.length) {
    return <p className="flex h-56 items-center justify-center text-center text-xs text-[#718078]">No message activity is available for this period.</p>;
  }

  return (
    <div key={range} className="admin-message-chart mt-4">
      <style>{`
        @keyframes adminChartFade { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: translateY(0); } }
        .admin-message-chart { animation: adminChartFade 500ms ease-out both; }
        @media (prefers-reduced-motion: reduce) { .admin-message-chart { animation: none; } }
      `}</style>
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-[#718078]">Select a point to see its count</p>
        <p className="rounded-lg bg-[#E8F9EF] px-3 py-1.5 text-xs font-bold text-[#075E54]" aria-live="polite">
          {activePoint.date} · {number(activePoint.sent)} sent
        </p>
      </div>
      <svg viewBox="0 0 620 210" className="mt-2 h-52 w-full select-none" role="group" aria-label={`Messages sent: ${rangeLabels[range]}`}>
        <defs>
          <linearGradient id="adminMessageChartFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#25D366" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#25D366" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {[0, 1, 2, 3, 4].map((index) => {
          const value = max * index / 4;
          const y = bottom - index * (bottom - top) / 4;
          return (
            <g key={index}>
              <line x1={left} x2={right} y1={y} y2={y} stroke="#E8F2EB" strokeWidth="1" />
              <text x={left - 8} y={y + 3} textAnchor="end" className="fill-[#718078] text-[9px]">{number(value)}</text>
            </g>
          );
        })}
        <line x1={activePoint.x} x2={activePoint.x} y1={top} y2={bottom} stroke="#16A765" strokeDasharray="3 4" opacity="0.5" />
        {area && <path d={area} fill="url(#adminMessageChartFill)" />}
        {coordinates.length > 1 && <path d={line} fill="none" stroke="#16A765" strokeWidth="3" strokeLinecap="round" />}
        {coordinates.map((point, index) => {
          const isActive = point === activePoint;
          const showLabel = points.length <= 6 || index === 0 || index === points.length - 1 || (index % labelStep === 0 && index < points.length - 2);
          const hitWidth = points.length === 1 ? 40 : (right - left) / (points.length - 1);
          return (
            <g key={`${point.date}-${index}`} role="button" tabIndex={0} aria-label={`${point.date}: ${number(point.sent)} messages sent`} onMouseEnter={() => setSelected(index)} onFocus={() => setSelected(index)} onClick={() => setSelected(index)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelected(index); } }} className="cursor-pointer">
              <rect x={point.x - hitWidth / 2} y={top} width={hitWidth} height={bottom - top} fill="transparent" />
              {isActive && <circle cx={point.x} cy={point.y} r="9" fill="#25D366" opacity="0.2" />}
              <circle cx={point.x} cy={point.y} r={isActive ? 5 : 3} fill="white" stroke="#16A765" strokeWidth="2" />
              {showLabel && <text x={point.x} y="199" textAnchor="middle" className="fill-[#718078] text-[9px]">{point.date}</text>}
            </g>
          );
        })}
      </svg>
    </div>
  );
};

export const OverviewView: React.FC<{ onNavigate: (tab: string) => void }> = ({ onNavigate }) => {
  const { user, activeTenantId } = useAuth();
  const [stats, setStats] = useState<OverviewStats | null>(null);
  const [activity, setActivity] = useState<Activity | null>(null);
  const [chartData, setChartData] = useState<ChartData | null>(null);
  const [range, setRange] = useState<Range>('7d');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [chartLoading, setChartLoading] = useState(true);
  const [chartError, setChartError] = useState('');
  const [chartRetry, setChartRetry] = useState(0);
  const [usageRange, setUsageRange] = useState<UsageRange>('all');
  const [usageData, setUsageData] = useState<UsageData | null>(null);
  const [usageLoading, setUsageLoading] = useState(true);
  const [usageError, setUsageError] = useState('');
  const [usageRetry, setUsageRetry] = useState(0);

  useEffect(() => {
    let active = true;
    const loadData = async () => {
      setLoading(true);
      setError('');
      try {
        const tenantParam = activeTenantId ? `client_id=${encodeURIComponent(activeTenantId)}` : '';
        const [overviewRes, activityRes] = await Promise.all([
          api.getOverviewStats(tenantParam),
          api.getRecentActivity(tenantParam),
        ]);
        if (active) {
          setStats(overviewRes);
          setActivity(activityRes);
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load dashboard data.');
      } finally {
        if (active) setLoading(false);
      }
    };
    loadData();
    return () => { active = false; };
  }, [activeTenantId, retry]);

  useEffect(() => {
    let active = true;
    const loadChart = async () => {
      setChartLoading(true);
      setChartError('');
      try {
        const tenantParam = activeTenantId ? `client_id=${encodeURIComponent(activeTenantId)}` : '';
        const analytics = await api.getMessageAnalytics(range, tenantParam);
        if (active) setChartData({ scope: activeTenantId, range, analytics });
      } catch (err) {
        if (active) setChartError(err instanceof Error ? err.message : 'Failed to load message activity.');
      } finally {
        if (active) setChartLoading(false);
      }
    };
    loadChart();
    return () => { active = false; };
  }, [activeTenantId, range, chartRetry]);

  useEffect(() => {
    let active = true;
    const loadUsage = async () => {
      setUsageLoading(true);
      setUsageError('');
      try {
        const params = new URLSearchParams({ range: usageRange });
        if (activeTenantId) params.set('client_id', activeTenantId);
        const result = await api.get<{ range: UsageRange; categories: OverviewStats['category_breakdown'] }>(`/analytics/usage/?${params}`);
        if (active) setUsageData({ scope: activeTenantId, range: result.range, categories: result.categories });
      } catch (err) {
        if (active) setUsageError(err instanceof Error ? err.message : 'Failed to load WhatsApp usage.');
      } finally {
        if (active) setUsageLoading(false);
      }
    };
    loadUsage();
    return () => { active = false; };
  }, [activeTenantId, usageRange, usageRetry]);

  if (loading) return <OverviewSkeleton />;

  if (error || !stats || !activity) {
    return (
      <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
        <div className="flex items-center gap-2 font-bold">
          <AlertCircle className="h-5 w-5" />
          <span>Unable to load dashboard</span>
        </div>
        <p className="mt-2">{error || 'Dashboard data is unavailable.'}</p>
        <button type="button" onClick={() => setRetry((value) => value + 1)} className="mt-4 rounded-xl bg-rose-700 px-4 py-2 text-xs font-bold text-white hover:bg-rose-800">
          Try again
        </button>
      </div>
    );
  }

  const cards = [
    { title: activeTenantId ? 'Selected client' : 'Active clients', value: number(stats.total_clients), detail: 'Manage clients', icon: Users, tab: 'clients' },
    { title: 'Connected accounts', value: `${number(stats.connected_accounts)} / ${number(stats.total_accounts)}`, detail: 'View gateways', icon: Smartphone, tab: 'whatsapp-accounts' },
    { title: 'Messages sent', value: number(stats.total_messages_sent), detail: 'View delivery logs', icon: Send, tab: 'delivery-logs' },
    { title: 'Delivered', value: number(stats.total_messages_delivered), detail: 'View delivery logs', icon: CheckCheck, tab: 'delivery-logs' },
    { title: 'Failed messages', value: number(stats.total_messages_failed), detail: 'Review delivery logs', icon: AlertCircle, tab: 'delivery-logs' },
    { title: 'Wallet balance', value: `₹${money(stats.total_wallet_balance)}`, detail: 'Manage wallets', icon: Wallet, tab: 'billing' },
  ];
  const visibleUsage = usageData?.scope === activeTenantId ? usageData : null;
  const breakdown = visibleUsage?.categories;
  const categories = breakdown ? [
    { label: 'Marketing', value: breakdown.marketing, color: 'bg-emerald-500', text: 'Promotions & broadcasts' },
    { label: 'Utility', value: breakdown.utility, color: 'bg-sky-400', text: 'Updates & receipts' },
    { label: 'Authentication', value: breakdown.authentication, color: 'bg-amber-400', text: 'OTPs & verification' },
    { label: 'Service', value: breakdown.service, color: 'bg-purple-400', text: 'Customer conversations' },
  ] : [];
  const categoryTotal = categories.reduce((sum, item) => sum + item.value, 0);
  const visibleChart = chartData?.scope === activeTenantId ? chartData : null;

  return (
    <div className="mx-auto max-w-[1360px] space-y-5 pb-8">
      <section className="relative overflow-hidden rounded-2xl border border-[#DCEFE4] bg-gradient-to-r from-[#E8F9EF] via-[#F5FBF7] to-[#E8F9EF] p-6 sm:p-7">
        <div className="relative z-10 flex flex-col gap-6 xl:flex-row xl:items-center xl:justify-between">
          <div className="max-w-xl">
            <span className="inline-flex items-center gap-2 rounded-full border border-[#CBEAD7] bg-white/80 px-3 py-1 text-[11px] font-bold text-[#075E54]">
              <span className="h-2 w-2 rounded-full bg-[#16A765]" /> ADMIN WORKSPACE
            </span>
            <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-[#17211D] sm:text-3xl">
              Welcome back{user?.full_name ? `, ${user.full_name}` : ''}
            </h1>
            <p className="mt-2 max-w-lg text-sm leading-relaxed text-[#62756B]">
              Your WhatsApp operations at a glance. Manage clients, monitor messages, and keep conversations moving.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <button type="button" onClick={() => { sessionStorage.setItem('bitbyte_open_create_client', '1'); onNavigate('clients'); }} className="inline-flex items-center gap-2 rounded-xl bg-[#075E54] px-4 py-3 text-xs font-bold text-white shadow-sm transition hover:bg-[#064e46]">
              <Plus className="h-4 w-4 text-[#69E795]" /> Create client
            </button>
            <button type="button" onClick={() => onNavigate('marketing')} className="inline-flex items-center gap-2 rounded-xl border border-[#D4E9DC] bg-white px-4 py-3 text-xs font-bold text-[#17473C] transition hover:bg-[#F5FBF7]">
              <Megaphone className="h-4 w-4 text-[#16A765]" /> New broadcast
            </button>
            <button type="button" onClick={() => onNavigate('team-inbox')} className="inline-flex items-center gap-2 rounded-xl border border-[#D4E9DC] bg-white px-4 py-3 text-xs font-bold text-[#17473C] transition hover:bg-[#F5FBF7]">
              <MessageSquare className="h-4 w-4 text-[#16A765]" /> Open inbox
            </button>
            <button type="button" onClick={() => onNavigate('templates')} className="inline-flex items-center gap-2 rounded-xl border border-[#D4E9DC] bg-white px-4 py-3 text-xs font-bold text-[#17473C] transition hover:bg-[#F5FBF7]">
              <FileCode className="h-4 w-4 text-[#16A765]" /> Meta templates
            </button>
          </div>
        </div>
      </section>

      <section aria-label="Overview metrics">
        <div className="mb-3 flex items-end justify-between gap-3">
          <div>
            <h2 className="text-sm font-extrabold text-[#17211D]">Platform overview</h2>
            <p className="mt-1 text-xs text-[#718078]">All-time totals for your current workspace</p>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
          {cards.map(({ title, value, detail, icon: Icon, tab }) => (
            <button key={title} type="button" onClick={() => onNavigate(tab)} className="group rounded-2xl border border-[#DCEFE4] bg-white p-4 text-left shadow-xs transition hover:-translate-y-0.5 hover:border-[#9DDDB6] hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#075E54]">
              <div className="flex items-center justify-between gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#E8F9EF] text-[#16835A]"><Icon className="h-5 w-5" /></span>
                <ArrowRight className="h-4 w-4 text-[#AAC5B5] transition group-hover:translate-x-1 group-hover:text-[#075E54]" />
              </div>
              <p className="mt-4 text-xs font-semibold text-[#718078]">{title}</p>
              <p className="mt-1 break-words text-2xl font-extrabold tracking-tight text-[#17211D]">{value}</p>
              <p className="mt-2 text-[11px] font-semibold text-[#16835A]">{detail}</p>
            </button>
          ))}
        </div>
      </section>

      <section className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div className="rounded-2xl border border-[#DCEFE4] bg-white p-5 shadow-xs sm:p-6 xl:col-span-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-extrabold text-[#17211D]">WhatsApp usage</h2>
              <p className="mt-1 text-xs text-[#718078]">Usage records by category</p>
            </div>
            <select
              aria-label="WhatsApp usage period"
              value={usageRange}
              onChange={(event) => setUsageRange(event.target.value as UsageRange)}
              className="max-w-[160px] rounded-xl border border-[#DCEFE4] bg-[#F5FBF7] px-2.5 py-2 text-xs font-bold text-[#075E54]"
            >
              {(Object.keys(usageRangeLabels) as UsageRange[]).map((period) => (
                <option key={period} value={period}>{usageRangeLabels[period]}</option>
              ))}
            </select>
          </div>
          {usageLoading && <p role="status" className="mt-3 text-xs text-[#718078]">{visibleUsage ? `Updating · showing ${usageRangeLabels[visibleUsage.range].toLowerCase()}` : 'Loading usage...'}</p>}
          {usageError && (
            <div role="alert" className="mt-3 rounded-xl bg-rose-50 p-3 text-xs text-rose-800">
              <p>Could not update usage: {usageError}</p>
              <button type="button" onClick={() => setUsageRetry((value) => value + 1)} className="mt-2 font-bold underline">Try again</button>
              {visibleUsage && <p className="mt-1">Showing {usageRangeLabels[visibleUsage.range].toLowerCase()}.</p>}
            </div>
          )}
          {visibleUsage && <div aria-busy={usageLoading} className={`transition-opacity duration-300 motion-reduce:transition-none ${usageLoading ? 'opacity-50' : 'opacity-100'}`}>
          <div className="mt-6 flex items-end justify-between gap-4">
            <div><p className="text-xs font-semibold text-[#718078]">Total usage records</p><p className="mt-1 text-3xl font-extrabold tracking-tight text-[#17211D]">{number(categoryTotal)}</p></div>
            <span className="rounded-full bg-[#F5FBF7] px-3 py-1 text-[11px] font-bold text-[#638373]">{usageRangeLabels[visibleUsage.range]}</span>
          </div>
          <div className="mt-5 flex h-2.5 overflow-hidden rounded-full bg-[#EDF4EF]" aria-hidden="true">
            {categoryTotal > 0 && categories.map((item) => <div key={item.label} className={item.color} style={{ width: `${item.value / categoryTotal * 100}%` }} />)}
          </div>
          <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {categories.map((item) => (
              <div key={item.label} className="flex items-center justify-between gap-2 rounded-xl border border-[#EEF4F0] bg-[#FAFCFA] px-3 py-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${item.color}`} />
                  <div className="min-w-0"><p className="text-xs font-bold text-[#263B31]">{item.label}</p><p className="mt-0.5 text-[11px] text-[#84948A]">{item.text}</p></div>
                </div>
                <span className="text-sm font-extrabold text-[#17211D]">{number(item.value)}</span>
              </div>
            ))}
          </div>
          </div>}
        </div>

        <div className="rounded-2xl border border-[#DCEFE4] bg-white p-5 shadow-xs sm:p-6 xl:col-span-7">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div><h2 className="text-sm font-extrabold text-[#17211D]">Message activity</h2><p className="mt-1 text-xs text-[#718078]">Outbound messages sent over time</p></div>
            <div className="flex rounded-xl border border-[#DCEFE4] bg-[#F5FBF7] p-1" aria-label="Message activity period">
              {(['today', '7d', '30d'] as const).map((item) => (
                <button key={item} type="button" aria-pressed={range === item} onClick={() => setRange(item)} className={`rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition sm:px-3 ${range === item ? 'bg-[#075E54] text-white shadow-sm' : 'text-[#718078] hover:text-[#075E54]'}`}>
                  {rangeLabels[item]}
                </button>
              ))}
            </div>
          </div>
          <div className="mt-2 min-h-[260px]" aria-busy={chartLoading}>
            {chartLoading && <p role="status" className="mt-3 text-xs text-[#718078]">Updating graph{visibleChart ? ` · showing ${rangeLabels[visibleChart.range].toLowerCase()} until ready` : '...'}</p>}
            {chartError && (
              <div role="alert" className="mt-3 rounded-xl bg-rose-50 p-3 text-xs text-rose-800">
                <p>Could not update message activity: {chartError}</p>
                <button type="button" onClick={() => setChartRetry((value) => value + 1)} className="mt-2 font-bold underline">Try again</button>
                {visibleChart && <p className="mt-1">Showing {rangeLabels[visibleChart.range].toLowerCase()}.</p>}
              </div>
            )}
            {visibleChart && (
              <div className={`transition-opacity duration-300 motion-reduce:transition-none ${chartLoading ? 'opacity-50' : 'opacity-100'}`}>
                <MessageChart key={`${visibleChart.scope}-${visibleChart.range}`} data={visibleChart.analytics} range={visibleChart.range} />
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <div className="min-w-0 rounded-2xl border border-[#DCEFE4] bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between gap-3"><div><h2 className="text-sm font-extrabold text-[#17211D]">Recent clients</h2><p className="mt-1 text-xs text-[#718078]">Latest registrations across the platform</p></div><button type="button" onClick={() => onNavigate('clients')} className="shrink-0 text-xs font-bold text-[#16835A] hover:text-[#075E54]">View all →</button></div>
          <div className="mt-4 divide-y divide-[#F0F5F1]">
            {activity.recent_clients.length ? activity.recent_clients.map((client) => (
              <div key={client.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0"><p className="truncate text-xs font-bold text-[#263B31]">{client.name}</p><p className="mt-1 truncate text-[11px] text-[#84948A]">{client.company_email}</p></div>
                <Badge status={client.status} className="shrink-0" />
              </div>
            )) : <p className="py-8 text-center text-xs text-[#84948A]">No client registrations yet.</p>}
          </div>
        </div>
        <div className="min-w-0 rounded-2xl border border-[#DCEFE4] bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between gap-3"><div><h2 className="text-sm font-extrabold text-[#17211D]">Recent transactions</h2><p className="mt-1 text-xs text-[#718078]">Latest wallet activity</p></div><button type="button" onClick={() => onNavigate('transactions')} className="shrink-0 text-xs font-bold text-[#16835A] hover:text-[#075E54]">View all →</button></div>
          <div className="mt-4 divide-y divide-[#F0F5F1]">
            {activity.recent_transactions.length ? activity.recent_transactions.map((transaction) => (
              <div key={transaction.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0"><p className="truncate text-xs font-bold text-[#263B31]">{transaction.description}</p><p className="mt-1 truncate text-[11px] text-[#84948A]">{transaction.client_name} · {new Date(transaction.created_at).toLocaleDateString('en-IN')}</p></div>
                <span className={`shrink-0 text-xs font-extrabold ${transaction.transaction_type === 'CREDIT' ? 'text-[#16835A]' : 'text-[#263B31]'}`}>{transaction.transaction_type === 'CREDIT' ? '+' : '-'}₹{money(Number(transaction.amount))}</span>
              </div>
            )) : <p className="py-8 text-center text-xs text-[#84948A]">No transactions yet.</p>}
          </div>
        </div>
        <div className="min-w-0 rounded-2xl border border-[#DCEFE4] bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between gap-3"><div><h2 className="text-sm font-extrabold text-[#17211D]">Recent messages</h2><p className="mt-1 text-xs text-[#718078]">Latest WhatsApp activity</p></div><button type="button" onClick={() => onNavigate('team-inbox')} className="shrink-0 text-xs font-bold text-[#16835A] hover:text-[#075E54]">Open inbox →</button></div>
          <div className="mt-4 divide-y divide-[#F0F5F1]">
            {activity.recent_messages.length ? activity.recent_messages.map((message) => (
              <div key={message.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0"><p className="text-xs font-bold text-[#263B31]">{message.direction === 'INBOUND' ? 'Incoming message' : 'Outgoing message'}</p><p className="mt-1 truncate text-[11px] text-[#84948A]">{message.content || `[${message.message_type}]`}</p></div>
                <Badge status={message.status} className="shrink-0" />
              </div>
            )) : <p className="py-8 text-center text-xs text-[#84948A]">No messages yet.</p>}
          </div>
        </div>
      </section>
    </div>
  );
};
