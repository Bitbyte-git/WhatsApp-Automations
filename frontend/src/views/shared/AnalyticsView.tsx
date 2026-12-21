import React, { useState, useEffect } from 'react';
import {
  BarChart3,
  Calendar,
  Filter,
  TrendingUp,
  Download,
  Send,
  CheckCheck,
  AlertCircle,
  PieChart,
  Wallet,
} from 'lucide-react';
import { api } from '../../services/api';
import { StatCard } from '../../components/StatCard';
import { OverviewSkeleton } from '../../components/Skeleton';
import { useAuth } from '../../context/AuthContext';

export const AnalyticsView: React.FC = () => {
  const { activeTenantId } = useAuth();
  const [range, setRange] = useState<'today' | '7d' | '30d'>('7d');
  const [data, setData] = useState<any>(null);
  const [overview, setOverview] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [rates, setRates] = useState({
    MARKETING: '1.00',
    UTILITY: '0.25',
    AUTHENTICATION: '0.25',
    SERVICE: '0.50',
  });
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [chartMounted, setChartMounted] = useState(false);

  const loadAnalytics = async () => {
    setLoading(true);
    setChartMounted(false);
    try {
      const tenantParam = activeTenantId ? `client_id=${activeTenantId}` : '';
      const [analyticsRes, overviewRes, wallRes] = await Promise.all([
        api.getMessageAnalytics(range, tenantParam),
        api.getOverviewStats(tenantParam),
        api.getWallet(tenantParam).catch(() => null),
      ]);
      setData(analyticsRes);
      setOverview(overviewRes);
      const er = wallRes?.effective_rates || wallRes?.meta_cost_rates || wallRes?.default_rates;
      if (er) {
        setRates(er);
      }
    } catch {
      setData(null);
    } finally {
      setLoading(false);
      setTimeout(() => setChartMounted(true), 60);
    }
  };

  useEffect(() => {
    loadAnalytics();
  }, [range, activeTenantId]);

  if (loading && !data) {
    return <OverviewSkeleton />;
  }

  return (
    <div className="space-y-5 w-full pb-10">
      {/* Mint-Gradient Page Header */}
      <div className="relative overflow-hidden rounded-2xl border border-[#DCEFE4] bg-gradient-to-r from-[#E8F9EF] via-[#F5FBF7] to-white px-6 py-5 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold rounded-full bg-[#E8F9EF] text-[#075E54] border border-[#CBEAD7]">
            <BarChart3 className="w-3.5 h-3.5 text-[#16A765]" />
            <span>Usage Insights</span>
          </span>
          <h2 className="text-2xl font-extrabold text-[#17211D] tracking-tight mt-2">
            Analytics &amp; Usage Reports
          </h2>
          <p className="text-xs text-[#718078] mt-1">
            Aggregated delivery rates, Meta category costs, and volume trends computed from actual PostgreSQL logs.
          </p>
        </div>
        <div className="flex items-center space-x-1 bg-white p-1 rounded-xl border border-[#DCEFE4] shadow-2xs self-start sm:self-auto">
          {(['today', '7d', '30d'] as const).map((r) => (
            <button
              key={r}
              onClick={() => setRange(r)}
              className={`px-3.5 py-1.5 text-xs font-bold rounded-lg capitalize transition-colors cursor-pointer ${
                range === r ? 'bg-[#16A765] text-white shadow-xs' : 'text-[#718078] hover:text-[#17211D]'
              }`}
            >
              {r === '7d' ? 'Last 7 Days' : r === '30d' ? 'Last 30 Days' : 'Today'}
            </button>
          ))}
        </div>
      </div>

      {/* Summary Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title="Period Messages"
          value={data?.total_messages ?? 0}
          icon={Send}
          subtext={`Calculated for ${range}`}
        />
        <StatCard
          title="Delivered Rate"
          value={overview?.total_messages_sent > 0
            ? `${Math.round(((overview.total_messages_delivered || 0) / overview.total_messages_sent) * 100)}%`
            : '0%'
          }
          icon={CheckCheck}
          subtext="Meta delivery confirmation"
        />
        <StatCard
          title="Failure Rate"
          value={overview?.total_messages_sent > 0
            ? `${Math.round(((overview.total_messages_failed || 0) / overview.total_messages_sent) * 100)}%`
            : '0%'
          }
          icon={AlertCircle}
          subtext="Undelivered or invalid numbers"
        />
        <StatCard
          title="Total Wallet Debits"
          value={`₹${(overview?.total_wallet_balance ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`}
          icon={Wallet}
          subtext="Active balance remaining"
        />
      </div>

      {/* Smooth Animated Traffic Chart */}
      <div className="bg-white rounded-2xl p-6 border border-gray-100 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
          <div>
            <h3 className="text-sm font-bold text-gray-900 uppercase tracking-wider">
              Message Traffic Breakdown ({range === '7d' ? 'Last 7 Days' : range === '30d' ? 'Last 30 Days' : 'Today'})
            </h3>
            <p className="text-[11px] text-gray-400 mt-0.5">Hover any day bar to view sent, delivered &amp; failed counts</p>
          </div>
          <div className="flex items-center gap-3 text-[11px] font-bold">
            <span className="inline-flex items-center gap-1.5 text-emerald-700">
              <span className="w-2.5 h-2.5 rounded-full bg-[#25D366]" /> Delivered
            </span>
            <span className="inline-flex items-center gap-1.5 text-sky-700">
              <span className="w-2.5 h-2.5 rounded-full bg-sky-500" /> Sent
            </span>
            <span className="inline-flex items-center gap-1.5 text-rose-600">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-400" /> Failed
            </span>
          </div>
        </div>

        {data && data.time_series && data.time_series.length > 0 ? (() => {
          const series = data.time_series;
          const maxVal = Math.max(
            1,
            ...series.map((d: any) => Math.max(d.sent || 0, d.delivered || 0, d.failed || 0))
          );

          return (
            <div className="relative pt-4">
              {/* Subtle Horizontal Grid Lines */}
              <div className="h-56 flex items-end gap-2 sm:gap-3 border-b border-slate-200 pb-2 px-1 relative">
                {[0.25, 0.5, 0.75, 1].map((line) => (
                  <div
                    key={line}
                    style={{ bottom: `${line * 100}%` }}
                    className="absolute left-0 right-0 border-t border-dashed border-slate-100 pointer-events-none"
                  />
                ))}

                {series.map((item: any, idx: number) => {
                  const delivH = chartMounted ? Math.max((item.delivered || 0) > 0 ? 8 : 2, Math.round(((item.delivered || 0) / maxVal) * 100)) : 2;
                  const sentH = chartMounted ? Math.max((item.sent || 0) > 0 ? 8 : 2, Math.round(((item.sent || 0) / maxVal) * 100)) : 2;
                  const failH = chartMounted ? Math.max((item.failed || 0) > 0 ? 6 : 0, Math.round(((item.failed || 0) / maxVal) * 100)) : 0;
                  const isHover = hoveredIdx === idx;

                  return (
                    <div
                      key={idx}
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onMouseLeave={() => setHoveredIdx(null)}
                      className="flex-1 h-full flex flex-col justify-end items-center group relative cursor-pointer"
                    >
                      {/* Hover Tooltip */}
                      {isHover && (
                        <div className="absolute -top-14 z-20 bg-slate-900 text-white rounded-xl px-2.5 py-1.5 text-[10px] shadow-lg whitespace-nowrap pointer-events-none animate-in fade-in duration-150">
                          <p className="font-bold text-emerald-300">{item.date}</p>
                          <p>Delivered: {item.delivered || 0} • Sent: {item.sent || 0} • Failed: {item.failed || 0}</p>
                        </div>
                      )}

                      <div className={`w-full max-w-[44px] h-full flex items-end justify-center gap-1 px-1 rounded-t-xl transition-colors ${isHover ? 'bg-emerald-50/70' : ''}`}>
                        <div
                          style={{ height: `${delivH}%`, transitionDelay: `${idx * 45}ms` }}
                          className="flex-1 bg-gradient-to-t from-[#075E54] to-[#25D366] rounded-t-md transition-all duration-700 ease-out"
                        />
                        <div
                          style={{ height: `${sentH}%`, transitionDelay: `${idx * 45 + 30}ms` }}
                          className="flex-1 bg-gradient-to-t from-sky-600 to-sky-400 rounded-t-md transition-all duration-700 ease-out opacity-85"
                        />
                        {failH > 0 && (
                          <div
                            style={{ height: `${failH}%`, transitionDelay: `${idx * 45 + 60}ms` }}
                            className="flex-1 bg-rose-400 rounded-t-md transition-all duration-700 ease-out"
                          />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* X-Axis Labels */}
              <div className="flex gap-2 sm:gap-3 pt-2 px-1">
                {series.map((item: any, idx: number) => (
                  <div key={idx} className="flex-1 text-center text-[10px] font-semibold text-slate-500 truncate">
                    {item.date}
                  </div>
                ))}
              </div>
            </div>
          );
        })() : (
          <div className="py-12 text-center text-xs text-gray-400 bg-gray-50 rounded-xl border border-dashed border-gray-200">
            No message analytics recorded in the database yet.
          </div>
        )}
      </div>

      {/* Categories Breakdown */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl p-6 border border-gray-100 shadow-card">
          <h3 className="text-sm font-bold text-gray-900 uppercase tracking-wider mb-4">
            WhatsApp Category Usage
          </h3>
          <div className="space-y-4 text-xs">
            <div>
              <div className="flex justify-between font-semibold text-gray-700 mb-1">
                <span>Marketing (Promotions)</span>
                <span>{data?.categories?.marketing ?? 0} msgs</span>
              </div>
              <div className="w-full bg-gray-100 h-2.5 rounded-full overflow-hidden">
                <div className="bg-emerald-500 h-full transition-all duration-700 ease-out" style={{ width: chartMounted ? `${Math.min(100, (data?.categories?.marketing || 0) * 10)}%` : '0%' }} />
              </div>
            </div>
            <div>
              <div className="flex justify-between font-semibold text-gray-700 mb-1">
                <span>Utility (Orders &amp; Invoices)</span>
                <span>{data?.categories?.utility ?? 0} msgs</span>
              </div>
              <div className="w-full bg-gray-100 h-2.5 rounded-full overflow-hidden">
                <div className="bg-blue-500 h-full transition-all duration-700 ease-out" style={{ width: chartMounted ? `${Math.min(100, (data?.categories?.utility || 0) * 10)}%` : '0%' }} />
              </div>
            </div>
            <div>
              <div className="flex justify-between font-semibold text-gray-700 mb-1">
                <span>Authentication (OTPs &amp; Security)</span>
                <span>{data?.categories?.authentication ?? 0} msgs</span>
              </div>
              <div className="w-full bg-gray-100 h-2.5 rounded-full overflow-hidden">
                <div className="bg-amber-500 h-full transition-all duration-700 ease-out" style={{ width: chartMounted ? `${Math.min(100, (data?.categories?.authentication || 0) * 10)}%` : '0%' }} />
              </div>
            </div>
            <div>
              <div className="flex justify-between font-semibold text-gray-700 mb-1">
                <span>Service (Customer Support 24h)</span>
                <span>{data?.categories?.service ?? 0} msgs</span>
              </div>
              <div className="w-full bg-gray-100 h-2.5 rounded-full overflow-hidden">
                <div className="bg-purple-500 h-full transition-all duration-700 ease-out" style={{ width: chartMounted ? `${Math.min(100, (data?.categories?.service || 0) * 10)}%` : '0%' }} />
              </div>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-2xl p-6 border border-gray-100 shadow-card">
          <h3 className="text-sm font-bold text-gray-900 uppercase tracking-wider mb-2">
            Active Messaging Rate Card
          </h3>
          <p className="text-xs text-gray-500 mb-4">
            Per-message credits deducted from your prepaid wallet across WhatsApp Cloud API categories.
          </p>
          <div className="space-y-2.5 text-xs">
            <div className="p-3 bg-emerald-50/60 rounded-xl border border-emerald-100 flex justify-between items-center">
              <div>
                <p className="font-bold text-gray-800">Marketing Broadcast</p>
                <p className="text-[11px] text-gray-500">Promotional campaigns &amp; updates</p>
              </div>
              <span className="font-black text-[#075E54] text-sm">₹{parseFloat(rates.MARKETING).toFixed(2)} / msg</span>
            </div>
            <div className="p-3 bg-blue-50/60 rounded-xl border border-blue-100 flex justify-between items-center">
              <div>
                <p className="font-bold text-gray-800">Utility Notification</p>
                <p className="text-[11px] text-gray-500">Orders, invoices &amp; alerts</p>
              </div>
              <span className="font-black text-blue-700 text-sm">₹{parseFloat(rates.UTILITY).toFixed(2)} / msg</span>
            </div>
            <div className="p-3 bg-amber-50/60 rounded-xl border border-amber-100 flex justify-between items-center">
              <div>
                <p className="font-bold text-gray-800">Authentication / OTP</p>
                <p className="text-[11px] text-gray-500">Verification &amp; login codes</p>
              </div>
              <span className="font-black text-amber-700 text-sm">₹{parseFloat(rates.AUTHENTICATION).toFixed(2)} / msg</span>
            </div>
            <div className="p-3 bg-purple-50/60 rounded-xl border border-purple-100 flex justify-between items-center">
              <div>
                <p className="font-bold text-gray-800">Service Conversation</p>
                <p className="text-[11px] text-gray-500">Live chat &amp; 24h customer replies</p>
              </div>
              <span className="font-black text-purple-700 text-sm">₹{parseFloat(rates.SERVICE).toFixed(2)} / msg</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
