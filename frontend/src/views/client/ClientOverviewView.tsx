import React, { useEffect, useMemo, useState } from 'react';
import {
  Send,
  AlertCircle,
  Wallet,
  MessageSquare,
  Users,
  Link2,
  Layers,
  CheckCircle2,
  FileText,
  BarChart3,
  Zap,
  TrendingUp,
  ArrowRight,
  Calendar,
  MessageCircle,
} from 'lucide-react';
import { api } from '../../services/api';
import { Campaign, OverviewStats } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { OverviewSkeleton } from '../../components/Skeleton';

interface ClientOverviewViewProps {
  onNavigate: (tab: string) => void;
}

type RangeKey = 'today' | '7d' | '30d';
type PerfRangeKey = '7d' | '30d' | '90d' | '180d';

interface TimeSeriesPoint {
  date: string;
  sent: number;
  delivered: number;
  failed: number;
}

export const ClientOverviewView: React.FC<ClientOverviewViewProps> = ({ onNavigate }) => {
  const { user } = useAuth();
  const [stats, setStats] = useState<OverviewStats | null>(null);
  const [rates, setRates] = useState({
    MARKETING: '1.00',
    UTILITY: '0.25',
    AUTHENTICATION: '0.25',
    SERVICE: '0.50',
  });
  const [range, setRange] = useState<RangeKey>('7d');
  const [perfRange, setPerfRange] = useState<PerfRangeKey>('7d');
  const [perfSeries, setPerfSeries] = useState<TimeSeriesPoint[]>([]);
  const [periodCategories, setPeriodCategories] = useState<{
    marketing: number;
    utility: number;
    authentication: number;
    service: number;
  } | null>(null);
  const [recentCampaigns, setRecentCampaigns] = useState<Campaign[]>([]);
  const [metaConfigured, setMetaConfigured] = useState<boolean | null>(null);
  const [templatesCount, setTemplatesCount] = useState<number>(0);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [perfLoading, setPerfLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const loadInitial = async () => {
      setLoading(true);
      setError('');
      try {
        const [overviewRes, wallRes, analyticsRes, campaignsRes, metaRes, templatesRes] =
          await Promise.all([
            api.getOverviewStats(''),
            api.getWallet('').catch(() => null),
            api.getMessageAnalytics('7d', '').catch(() => null),
            api.getCampaigns('').catch(() => null),
            api.getMetaStatus().catch(() => null),
            api.getTemplates('').catch(() => null),
          ]);

        setStats(overviewRes);
        if (wallRes?.effective_rates) {
          setRates(wallRes.effective_rates);
        }
        if (analyticsRes) {
          setPerfSeries(Array.isArray(analyticsRes.time_series) ? analyticsRes.time_series : []);
          if (analyticsRes.categories) {
            setPeriodCategories(analyticsRes.categories);
          }
        }
        const campList = campaignsRes?.results || (Array.isArray(campaignsRes) ? campaignsRes : []);
        setRecentCampaigns(campList.slice(0, 3));
        setMetaConfigured(
          metaRes ? Boolean(metaRes.configured || metaRes.app_id_set || metaRes.status === 'configured') : false
        );
        const tplList = templatesRes?.results || (Array.isArray(templatesRes) ? templatesRes : []);
        setTemplatesCount(typeof templatesRes?.count === 'number' ? templatesRes.count : tplList.length);
      } catch (err: any) {
        setError(err.message || 'Failed to load workspace summary.');
      } finally {
        setLoading(false);
      }
    };
    loadInitial();
  }, []);

  const handleRangeChange = async (nextRange: RangeKey) => {
    setRange(nextRange);
    setAnalyticsLoading(true);
    try {
      const res = await api.getMessageAnalytics(nextRange, '');
      if (res?.categories) {
        setPeriodCategories(res.categories);
      }
    } catch {
      // Preserve last valid breakdown if request fails
    } finally {
      setAnalyticsLoading(false);
    }
  };

  const handlePerfRangeChange = async (nextRange: PerfRangeKey) => {
    setPerfRange(nextRange);
    setPerfLoading(true);
    setHoveredIdx(null);
    setSelectedIdx(null);
    try {
      const res = await api.getMessageAnalytics(nextRange, '');
      setPerfSeries(Array.isArray(res?.time_series) ? res.time_series : []);
    } catch {
      // Preserve last valid series if request fails
    } finally {
      setPerfLoading(false);
    }
  };

  const clientName = user?.client_details?.name || 'My Business';
  const displayName = user?.full_name || clientName;

  const walletBalance = Number(stats?.total_wallet_balance || 0);
  const connectedAccounts = Number(stats?.connected_accounts || 0);
  const totalAccounts = Number(stats?.total_accounts || 0);
  const totalSent = Number(stats?.total_messages_sent || 0);
  const totalDelivered = Number(stats?.total_messages_delivered || 0);
  const sentDenominator = Math.max(totalSent, totalDelivered);
  const deliveryRate =
    sentDenominator > 0 ? Math.min(100, Math.round((totalDelivered / sentDenominator) * 1000) / 10) : 0;

  const breakdown = useMemo(() => {
    const src = periodCategories || stats?.category_breakdown || {
      marketing: 0,
      utility: 0,
      authentication: 0,
      service: 0,
    };
    const m = Number(src.marketing || 0);
    const u = Number(src.utility || 0);
    const a = Number(src.authentication || 0);
    const s = Number(src.service || 0);
    const total = m + u + a + s;
    const pct = (val: number) => (total > 0 ? ((val / total) * 100).toFixed(1) : '0.0');
    return {
      total,
      items: [
        { key: 'marketing', label: 'Marketing', count: m, pct: pct(m), color: '#16A765', rate: rates.MARKETING },
        { key: 'utility', label: 'Utility', count: u, pct: pct(u), color: '#60A5FA', rate: rates.UTILITY },
        { key: 'authentication', label: 'Authentication', count: a, pct: pct(a), color: '#FACC15', rate: rates.AUTHENTICATION },
        { key: 'service', label: 'Service', count: s, pct: pct(s), color: '#C084FC', rate: rates.SERVICE },
      ],
    };
  }, [periodCategories, stats, rates]);

  // Real SVG Donut geometry
  const donutRadius = 46;
  const donutCircumference = 2 * Math.PI * donutRadius;
  const donutSegments = useMemo(() => {
    if (breakdown.total === 0) return [];
    let offset = 0;
    return breakdown.items
      .filter((item) => item.count > 0)
      .map((item) => {
        const len = (item.count / breakdown.total) * donutCircumference;
        const seg = { ...item, dashArray: `${len} ${donutCircumference - len}`, dashOffset: -offset };
        offset += len;
        return seg;
      });
  }, [breakdown, donutCircumference]);

  // Real SVG Line/Area Chart geometry
  const chartGeom = useMemo(() => {
    const width = 520;
    const height = 175;
    const padL = 36;
    const padR = 18;
    const padT = 22;
    const padB = 28;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    if (perfSeries.length === 0) {
      return { width, height, padL, padR, padT, padB, plotH, maxVal: 0, points: [], linePath: '', areaPath: '', yTicks: [0] };
    }

    const rawMax = Math.max(...perfSeries.map((d) => Number(d.delivered || 0)), 0);
    const maxVal = rawMax === 0 ? 10 : Math.ceil(rawMax * 1.25);
    const stepX = perfSeries.length > 1 ? plotW / (perfSeries.length - 1) : plotW / 2;

    const points = perfSeries.map((d, idx) => {
      const val = Number(d.delivered || 0);
      const x = perfSeries.length === 1 ? padL + plotW / 2 : padL + idx * stepX;
      const y = padT + plotH - (val / maxVal) * plotH;
      return { x, y, val, sent: Number(d.sent || 0), failed: Number(d.failed || 0), date: d.date };
    });

    let linePath = '';
    if (points.length === 1) {
      linePath = `M ${points[0].x} ${points[0].y}`;
    } else if (points.length > 1) {
      linePath = `M ${points[0].x} ${points[0].y}`;
      for (let i = 0; i < points.length - 1; i++) {
        const p0 = points[i];
        const p1 = points[i + 1];
        const cx = (p0.x + p1.x) / 2;
        linePath += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`;
      }
    }

    const baseLineY = padT + plotH;
    const areaPath =
      points.length > 1
        ? `${linePath} L ${points[points.length - 1].x} ${baseLineY} L ${points[0].x} ${baseLineY} Z`
        : '';

    const yTicks = [0, Math.round(maxVal * 0.25), Math.round(maxVal * 0.5), Math.round(maxVal * 0.75), maxVal];
    return { width, height, padL, padR, padT, padB, plotH, maxVal, points, linePath, areaPath, yTicks };
  }, [perfSeries]);

  const formatYLabel = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(v % 1000 === 0 ? 0 : 1)}K` : String(v));

  const activePointIdx =
    hoveredIdx !== null && chartGeom.points[hoveredIdx]
      ? hoveredIdx
      : selectedIdx !== null && chartGeom.points[selectedIdx]
      ? selectedIdx
      : chartGeom.points.length > 0
      ? chartGeom.points.length - 1
      : null;

  const gatewayHealthy = connectedAccounts > 0;
  const apiHealthy = Boolean(metaConfigured) && gatewayHealthy;
  const allOperational = apiHealthy && templatesCount > 0;

  if (loading) {
    return <OverviewSkeleton />;
  }

  if (error) {
    return (
      <div className="p-6 bg-rose-50 border border-rose-100 rounded-2xl text-rose-800 text-sm flex items-center space-x-2">
        <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
        <span>{error}</span>
      </div>
    );
  }

  const formatCampaignStatus = (status: string) => {
    const s = (status || '').toUpperCase();
    if (s === 'COMPLETED' || s === 'DELIVERED') {
      return {
        label: s === 'DELIVERED' ? 'Delivered' : 'Completed',
        cls: 'bg-[#E8F9EF] text-[#075E54] border-[#CBEAD7]',
      };
    }
    if (s === 'SENDING' || s === 'SCHEDULED') {
      return { label: s === 'SENDING' ? 'Sending' : 'Scheduled', cls: 'bg-sky-50 text-sky-700 border-sky-200' };
    }
    if (s === 'FAILED') {
      return { label: 'Failed', cls: 'bg-rose-50 text-rose-700 border-rose-200' };
    }
    return { label: status || 'Draft', cls: 'bg-slate-100 text-slate-600 border-slate-200' };
  };

  return (
    <div className="space-y-5 max-w-[1360px] mx-auto pb-8">
      {/* C. WELCOME HERO SECTION */}
      <section className="relative overflow-hidden rounded-2xl border border-[#DCEFE4] bg-gradient-to-r from-[#E8F9EF] via-[#F5FBF7] to-[#E8F9EF] px-6 py-5 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
          {/* Left Welcome Copy */}
          <div className="max-w-xl z-10">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl sm:text-2xl font-extrabold text-[#17211D] tracking-tight">
                Welcome back, <span className="text-[#075E54]">{displayName}</span> 👋
              </h1>
              <span className="px-3 py-0.5 rounded-full bg-white/90 text-[#075E54] text-xs font-bold border border-[#DCEFE4] shadow-2xs">
                {clientName}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-[#718078] mt-1.5 leading-relaxed">
              Manage your WhatsApp campaigns, automate customer conversations, and track performance in real time.
            </p>
          </div>

          {/* Center-Right Uploaded Hero Visual + Action Buttons */}
          <div className="flex flex-col sm:flex-row items-center gap-5 z-10">
            <img
              src="/assets/Glossy WhatsApp Icon on Green Pedestal.png"
              alt="WhatsApp Cloud API"
              className="h-32 sm:h-36 w-auto object-contain shrink-0 drop-shadow-md transition-transform duration-300 hover:scale-105"
            />
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate('campaigns')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#075E54] hover:bg-[#064e46] text-white text-xs font-bold shadow-sm transition-all cursor-pointer"
              >
                <Send className="w-3.5 h-3.5 text-[#25D366]" />
                <span>New Broadcast</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('team-inbox')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white hover:bg-[#F5FBF7] text-[#17211D] border border-[#DCEFE4] text-xs font-bold shadow-2xs transition-all cursor-pointer"
              >
                <MessageSquare className="w-3.5 h-3.5 text-[#16A765]" />
                <span>Open Live Chat</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* D. FOUR KPI CARDS */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* 1. Wallet Balance */}
        <div
          onClick={() => onNavigate('billing')}
          className="bg-white rounded-2xl border border-[#DCEFE4] p-4 sm:p-5 shadow-xs hover:border-[#25D366] transition-all cursor-pointer flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-[#E8F9EF] text-[#16A765] flex items-center justify-center shrink-0">
              <Wallet className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-[#718078]">Wallet Balance</p>
              <p className="text-xl font-black text-[#17211D] tracking-tight mt-0.5 truncate">
                ₹{walletBalance.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </p>
              <p className="text-[11px] font-bold text-[#16A765] mt-0.5 inline-flex items-center gap-1">
                <span>Add Money</span>
                <ArrowRight className="w-3 h-3" />
              </p>
            </div>
          </div>
        </div>

        {/* 2. WhatsApp Gateway */}
        <div
          onClick={() => onNavigate('business-profile')}
          className="bg-white rounded-2xl border border-[#DCEFE4] p-4 sm:p-5 shadow-xs hover:border-[#25D366] transition-all cursor-pointer flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-[#E8F9EF] text-[#16A765] flex items-center justify-center shrink-0">
              <Link2 className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[11px] font-semibold text-[#718078]">WhatsApp Gateway</p>
              <p className="text-xl font-black text-[#17211D] tracking-tight mt-0.5">
                {connectedAccounts} / {totalAccounts}
              </p>
              <p className="text-[11px] text-[#718078] mt-0.5">Official Cloud API</p>
            </div>
          </div>
          <div
            className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
              gatewayHealthy ? 'bg-[#25D366] text-white' : 'bg-slate-100 text-slate-400'
            }`}
            title={gatewayHealthy ? 'Connected' : 'Not Connected'}
          >
            <CheckCircle2 className="w-4 h-4" />
          </div>
        </div>

        {/* 3. Messages Sent */}
        <div
          onClick={() => onNavigate('delivery-logs')}
          className="bg-white rounded-2xl border border-[#DCEFE4] p-4 sm:p-5 shadow-xs hover:border-[#25D366] transition-all cursor-pointer flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-[#E8F9EF] text-[#16A765] flex items-center justify-center shrink-0">
              <Send className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[11px] font-semibold text-[#718078]">Messages Sent</p>
              <p className="text-xl font-black text-[#17211D] tracking-tight mt-0.5">
                {totalSent.toLocaleString('en-IN')}
              </p>
              <p className="text-[11px] text-[#718078] mt-0.5">Total Outbound</p>
            </div>
          </div>
          {/* Mini signal bars */}
          <div className="flex items-end gap-1 h-7 shrink-0">
            <span className="w-1.5 h-2.5 rounded-sm bg-[#25D366]/40" />
            <span className="w-1.5 h-4 rounded-sm bg-[#25D366]/65" />
            <span className="w-1.5 h-5 rounded-sm bg-[#16A765]/85" />
            <span className="w-1.5 h-7 rounded-sm bg-[#16A765]" />
          </div>
        </div>

        {/* 4. Delivered */}
        <div
          onClick={() => onNavigate('analytics')}
          className="bg-white rounded-2xl border border-[#DCEFE4] p-4 sm:p-5 shadow-xs hover:border-[#25D366] transition-all cursor-pointer flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-[#E8F9EF] text-[#16A765] flex items-center justify-center shrink-0">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[11px] font-semibold text-[#718078]">Delivered</p>
              <p className="text-xl font-black text-[#17211D] tracking-tight mt-0.5">
                {totalDelivered.toLocaleString('en-IN')}
              </p>
              <p className="text-[11px] text-[#718078] mt-0.5">Confirmed by Meta</p>
            </div>
          </div>
          {/* Real Delivery Rate Circular Ring */}
          <div className="relative w-12 h-12 shrink-0 flex items-center justify-center">
            <svg viewBox="0 0 44 44" className="w-12 h-12 -rotate-90">
              <circle cx="22" cy="22" r="18" fill="none" stroke="#E8F9EF" strokeWidth="4.5" />
              <circle
                cx="22"
                cy="22"
                r="18"
                fill="none"
                stroke="#25D366"
                strokeWidth="4.5"
                strokeLinecap="round"
                strokeDasharray={`${(deliveryRate / 100) * (2 * Math.PI * 18)} ${2 * Math.PI * 18}`}
              />
            </svg>
            <span className="absolute text-[10px] font-black text-[#17211D]">{deliveryRate}%</span>
          </div>
        </div>
      </section>

      {/* E. USAGE BREAKDOWN + F. MESSAGE PERFORMANCE */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Your WhatsApp Usage Breakdown */}
        <div className="lg:col-span-6 bg-white rounded-2xl border border-[#DCEFE4] p-5 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between gap-3 mb-4">
            <h2 className="text-sm font-extrabold text-[#17211D]">Your WhatsApp Usage Breakdown</h2>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-[#DCEFE4] bg-[#F5FBF7] text-xs font-semibold text-[#17211D]">
              <Calendar className="w-3.5 h-3.5 text-[#16A765]" />
              <select
                value={range}
                onChange={(e) => handleRangeChange(e.target.value as RangeKey)}
                className="bg-transparent text-xs font-semibold text-[#17211D] focus:outline-none cursor-pointer"
                aria-label="Select analytics period"
              >
                <option value="today">Today</option>
                <option value="7d">Last 7 Days</option>
                <option value="30d">Last 30 Days</option>
              </select>
            </div>
          </div>

          <div className={`grid grid-cols-1 sm:grid-cols-12 items-center gap-5 ${analyticsLoading ? 'opacity-60' : ''}`}>
            {/* Real Dynamic SVG Donut */}
            <div className="sm:col-span-5 flex items-center justify-center">
              <div className="relative w-36 h-36 flex items-center justify-center">
                <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90">
                  <circle cx="60" cy="60" r={donutRadius} fill="none" stroke="#E8F9EF" strokeWidth="14" />
                  {donutSegments.map((seg) => (
                    <circle
                      key={seg.key}
                      cx="60"
                      cy="60"
                      r={donutRadius}
                      fill="none"
                      stroke={seg.color}
                      strokeWidth="14"
                      strokeDasharray={seg.dashArray}
                      strokeDashoffset={seg.dashOffset}
                      className="transition-all duration-500"
                    />
                  ))}
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="text-xl font-black text-[#17211D] leading-none">
                    {breakdown.total.toLocaleString('en-IN')}
                  </span>
                  <span className="text-[11px] font-semibold text-[#718078] mt-1">Total</span>
                </div>
              </div>
            </div>

            {/* Category Rows with Real Counts, Percentages & Rates */}
            <div className="sm:col-span-7 space-y-2.5">
              {breakdown.items.map((item) => (
                <div key={item.key} className="flex items-center justify-between text-xs py-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: item.color }}
                    />
                    <span className="font-semibold text-[#17211D] truncate">{item.label}</span>
                    <span className="text-[10px] font-bold text-[#075E54] bg-[#E8F9EF] px-1.5 py-0.5 rounded border border-[#DCEFE4]">
                      ₹{parseFloat(item.rate || '0').toFixed(2)}
                    </span>
                  </div>
                  <div className="flex items-center gap-4 shrink-0 font-mono">
                    <span className="font-extrabold text-[#17211D]">
                      {item.count.toLocaleString('en-IN')}
                    </span>
                    <span className="text-[#718078] w-11 text-right">{item.pct}%</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right: Message Performance Area/Line Graph */}
        <div className="lg:col-span-6 bg-white rounded-2xl border border-[#DCEFE4] p-5 shadow-xs hover:shadow-md transition-all duration-200 flex flex-col justify-between">
          <style>{`
            @keyframes waDrawLine {
              0% { stroke-dashoffset: 1600; opacity: 0.35; }
              100% { stroke-dashoffset: 0; opacity: 1; }
            }
            @keyframes waFadeArea {
              0% { opacity: 0; transform: translateY(6px); }
              100% { opacity: 1; transform: translateY(0); }
            }
            .wa-line-anim {
              stroke-dasharray: 1600;
              stroke-dashoffset: 1600;
              animation: waDrawLine 1.85s cubic-bezier(0.16, 1, 0.3, 1) forwards;
            }
            .wa-area-anim {
              opacity: 0;
              animation: waFadeArea 1.6s cubic-bezier(0.16, 1, 0.3, 1) 0.2s forwards;
            }
          `}</style>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h2 className="text-sm font-extrabold text-[#17211D]">Message Performance</h2>
              <p className="text-[10px] text-[#718078]">Click or hover any point to inspect delivery count</p>
            </div>
            <div className="flex items-center gap-2">
              {activePointIdx !== null && chartGeom.points[activePointIdx] && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#16A765] text-white text-[11px] font-bold shadow-xs transition-all">
                  <MessageCircle className="w-3 h-3" />
                  <span>
                    {chartGeom.points[activePointIdx].val.toLocaleString('en-IN')} Delivered •{' '}
                    {chartGeom.points[activePointIdx].date}
                  </span>
                </span>
              )}
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-[#DCEFE4] bg-[#F5FBF7] text-xs font-semibold text-[#17211D]">
                <Calendar className="w-3.5 h-3.5 text-[#16A765]" />
                <select
                  value={perfRange}
                  onChange={(e) => handlePerfRangeChange(e.target.value as PerfRangeKey)}
                  className="bg-transparent text-xs font-semibold text-[#17211D] focus:outline-none cursor-pointer"
                  aria-label="Select performance range"
                >
                  <option value="7d">7 Days</option>
                  <option value="30d">1 Month</option>
                  <option value="90d">3 Months</option>
                  <option value="180d">6 Months</option>
                </select>
              </div>
            </div>
          </div>

          {perfSeries.length === 0 ? (
            <div className="h-44 flex items-center justify-center rounded-xl bg-[#F5FBF7] border border-dashed border-[#DCEFE4] text-xs text-[#718078]">
              No message delivery activity recorded for this period.
            </div>
          ) : (
            <div className={`w-full overflow-hidden transition-opacity duration-300 ${perfLoading ? 'opacity-50' : 'opacity-100'}`}>
              <svg
                key={perfRange}
                viewBox={`0 0 ${chartGeom.width} ${chartGeom.height}`}
                className="w-full h-44 overflow-visible select-none"
              >
                <defs>
                  <linearGradient id="waPerfGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#25D366" stopOpacity="0.35" />
                    <stop offset="100%" stopColor="#25D366" stopOpacity="0.02" />
                  </linearGradient>
                </defs>

                {/* Horizontal Grid Lines + Y-Axis Labels */}
                {chartGeom.yTicks.map((tick, i) => {
                  const y =
                    chartGeom.padT +
                    chartGeom.plotH -
                    (chartGeom.maxVal > 0 ? (tick / chartGeom.maxVal) * chartGeom.plotH : 0);
                  return (
                    <g key={i}>
                      <line
                        x1={chartGeom.padL}
                        x2={chartGeom.width - chartGeom.padR}
                        y1={y}
                        y2={y}
                        stroke="#E8F9EF"
                        strokeWidth="1"
                      />
                      <text
                        x={chartGeom.padL - 8}
                        y={y + 3}
                        textAnchor="end"
                        className="fill-[#718078] text-[9px] font-medium"
                      >
                        {formatYLabel(tick)}
                      </text>
                    </g>
                  );
                })}

                {/* Active Vertical Crosshair */}
                {activePointIdx !== null && chartGeom.points[activePointIdx] && (
                  <line
                    x1={chartGeom.points[activePointIdx].x}
                    x2={chartGeom.points[activePointIdx].x}
                    y1={chartGeom.padT}
                    y2={chartGeom.padT + chartGeom.plotH}
                    stroke="#16A765"
                    strokeWidth="1"
                    strokeDasharray="3 3"
                    opacity="0.55"
                  />
                )}

                {/* Area Fill */}
                {chartGeom.areaPath && (
                  <path d={chartGeom.areaPath} fill="url(#waPerfGrad)" className="wa-area-anim" />
                )}

                {/* Smooth Animated Curve */}
                {chartGeom.linePath && (
                  <path
                    d={chartGeom.linePath}
                    fill="none"
                    stroke="#25D366"
                    strokeWidth="2.75"
                    strokeLinecap="round"
                    className="wa-line-anim"
                  />
                )}

                {/* Interactive Data Points + X-Axis Labels */}
                {chartGeom.points.map((pt, idx) => {
                  const showLabel =
                    perfSeries.length <= 10 ||
                    idx === 0 ||
                    idx === perfSeries.length - 1 ||
                    idx % Math.ceil(perfSeries.length / 7) === 0;
                  const isActive = activePointIdx === idx;
                  return (
                    <g
                      key={idx}
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onMouseLeave={() => setHoveredIdx(null)}
                      onClick={() => setSelectedIdx(idx)}
                      className="cursor-pointer"
                    >
                      {/* Wide invisible click/hover hit target */}
                      <circle cx={pt.x} cy={pt.y} r={14} fill="transparent" />
                      {isActive && (
                        <circle
                          cx={pt.x}
                          cy={pt.y}
                          r={9}
                          fill="#25D366"
                          opacity="0.2"
                          className="transition-all duration-200"
                        />
                      )}
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={isActive ? 5.5 : 3.5}
                        fill="#FFFFFF"
                        stroke="#16A765"
                        strokeWidth={isActive ? 2.5 : 2}
                        className="transition-all duration-200"
                      />
                      {showLabel && (
                        <text
                          x={pt.x}
                          y={chartGeom.height - 6}
                          textAnchor="middle"
                          className={`text-[9px] transition-colors ${
                            isActive ? 'fill-[#075E54] font-bold' : 'fill-[#718078] font-medium'
                          }`}
                        >
                          {pt.date}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>
          )}
        </div>
      </section>

      {/* G. QUICK ACTIONS + H. RECENT CAMPAIGNS + I. SYSTEM STATUS */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Quick Actions */}
        <div className="lg:col-span-4 bg-white rounded-2xl border border-[#DCEFE4] p-5 shadow-xs">
          <h2 className="text-sm font-extrabold text-[#17211D] mb-3.5">Quick Actions</h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('contacts')}
              className="p-3 rounded-xl bg-[#F5FBF7] hover:bg-[#E8F9EF] border border-[#DCEFE4] flex flex-col items-center text-center gap-2 transition-all cursor-pointer"
            >
              <div className="w-9 h-9 rounded-xl bg-white border border-[#DCEFE4] text-[#16A765] flex items-center justify-center">
                <Users className="w-4 h-4" />
              </div>
              <span className="text-[11px] font-bold text-[#17211D] leading-tight">Manage Contacts</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('templates')}
              className="p-3 rounded-xl bg-[#F5FBF7] hover:bg-[#E8F9EF] border border-[#DCEFE4] flex flex-col items-center text-center gap-2 transition-all cursor-pointer"
            >
              <div className="w-9 h-9 rounded-xl bg-white border border-[#DCEFE4] text-[#16A765] flex items-center justify-center">
                <FileText className="w-4 h-4" />
              </div>
              <span className="text-[11px] font-bold text-[#17211D] leading-tight">Message Templates</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('billing')}
              className="p-3 rounded-xl bg-[#F5FBF7] hover:bg-[#E8F9EF] border border-[#DCEFE4] flex flex-col items-center text-center gap-2 transition-all cursor-pointer"
            >
              <div className="w-9 h-9 rounded-xl bg-white border border-[#DCEFE4] text-[#16A765] flex items-center justify-center">
                <Wallet className="w-4 h-4" />
              </div>
              <span className="text-[11px] font-bold text-[#17211D] leading-tight">Wallet &amp; Credits</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('analytics')}
              className="p-3 rounded-xl bg-[#F5FBF7] hover:bg-[#E8F9EF] border border-[#DCEFE4] flex flex-col items-center text-center gap-2 transition-all cursor-pointer"
            >
              <div className="w-9 h-9 rounded-xl bg-white border border-[#DCEFE4] text-[#16A765] flex items-center justify-center">
                <BarChart3 className="w-4 h-4" />
              </div>
              <span className="text-[11px] font-bold text-[#17211D] leading-tight">Reports &amp; Analytics</span>
            </button>
          </div>
        </div>

        {/* Recent Campaigns */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-[#DCEFE4] p-5 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-extrabold text-[#17211D]">Recent Campaigns</h2>
            <button
              type="button"
              onClick={() => onNavigate('delivery-logs')}
              className="text-xs font-bold text-[#16A765] hover:text-[#075E54] inline-flex items-center gap-1 cursor-pointer"
            >
              <span>View All</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {recentCampaigns.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center py-6 text-center rounded-xl bg-[#F5FBF7] border border-dashed border-[#DCEFE4]">
              <Send className="w-5 h-5 text-[#16A765] mb-1.5" />
              <p className="text-xs font-bold text-[#17211D]">No campaigns sent yet</p>
              <p className="text-[11px] text-[#718078] mt-0.5">
                Launch your first WhatsApp broadcast to see delivery stats here.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#E8F9EF]">
              {recentCampaigns.map((camp) => {
                const badge = formatCampaignStatus(camp.status);
                const msgCount = Number(camp.sent_count || camp.total_recipients || 0);
                return (
                  <div
                    key={camp.id}
                    onClick={() => onNavigate('delivery-logs')}
                    className="py-2.5 flex items-center justify-between gap-3 hover:bg-[#F5FBF7] px-2 -mx-2 rounded-xl transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-7 h-7 rounded-full bg-[#E8F9EF] text-[#16A765] flex items-center justify-center shrink-0">
                        <MessageCircle className="w-3.5 h-3.5" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#17211D] truncate">{camp.name}</p>
                        <p className="text-[10px] text-[#718078]">
                          {new Date(camp.created_at).toLocaleString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${badge.cls}`}>
                        {badge.label}
                      </span>
                      <span className="text-xs font-black text-[#17211D] font-mono w-10 text-right">
                        {msgCount.toLocaleString('en-IN')}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* System Status */}
        <div className="lg:col-span-3 bg-white rounded-2xl border border-[#DCEFE4] p-5 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="text-sm font-extrabold text-[#17211D]">System Status</h2>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-bold border inline-flex items-center gap-1 ${
                allOperational
                  ? 'bg-[#E8F9EF] text-[#075E54] border-[#CBEAD7]'
                  : 'bg-amber-50 text-amber-800 border-amber-200'
              }`}
            >
              <CheckCircle2 className="w-3 h-3" />
              <span>{allOperational ? 'All Systems Operational' : 'Setup Incomplete'}</span>
            </span>
          </div>

          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-[#17211D] font-medium">
                <MessageCircle className="w-3.5 h-3.5 text-[#16A765]" />
                <span>WhatsApp Cloud API</span>
              </div>
              <span className={`font-bold ${apiHealthy ? 'text-[#16A765]' : 'text-amber-600'}`}>
                {apiHealthy ? 'Connected' : gatewayHealthy ? 'API Pending' : 'Disconnected'}
              </span>
            </div>

            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-[#17211D] font-medium">
                <Send className="w-3.5 h-3.5 text-[#16A765]" />
                <span>Message Delivery</span>
              </div>
              <span className={`font-bold ${gatewayHealthy ? 'text-[#16A765]' : 'text-[#718078]'}`}>
                {gatewayHealthy ? 'Healthy' : 'Idle'}
              </span>
            </div>

            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-[#17211D] font-medium">
                <FileText className="w-3.5 h-3.5 text-[#16A765]" />
                <span>Template Sync</span>
              </div>
              <span className={`font-bold ${templatesCount > 0 ? 'text-[#16A765]' : 'text-[#718078]'}`}>
                {templatesCount > 0 ? `Up to date (${templatesCount})` : 'No Templates'}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* J. BOTTOM PROMOTIONAL BANNER */}
      <section className="rounded-2xl border border-[#DCEFE4] bg-gradient-to-r from-[#E8F9EF] via-white to-[#F5FBF7] px-6 py-4 shadow-xs">
        <div className="flex flex-col lg:flex-row items-center justify-between gap-6">
          {/* Uploaded Banner Visual + Copy */}
          <div className="flex flex-col sm:flex-row items-center gap-5">
            <img
              src="/assets/Glossy Green Chat Smartphone Scene.png"
              alt="WhatsApp Automation"
              className="h-32 sm:h-36 w-auto object-contain shrink-0 drop-shadow-sm transition-transform duration-300 hover:scale-105"
            />
            <div className="text-center sm:text-left">
              <h3 className="text-lg font-extrabold text-[#17211D] tracking-tight">
                Automate. Broadcast. Engage.
              </h3>
              <p className="text-xs text-[#718078] mt-1 max-w-md">
                Power your business with WhatsApp automation — from campaigns to real-time customer support.
              </p>
            </div>
          </div>

          {/* 3 Benefit Sections */}
          <div className="grid grid-cols-3 gap-6 shrink-0">
            <div className="flex flex-col items-center text-center gap-1.5">
              <div className="w-8 h-8 rounded-xl bg-[#E8F9EF] text-[#16A765] flex items-center justify-center">
                <Zap className="w-4 h-4" />
              </div>
              <span className="text-[11px] font-bold text-[#17211D] leading-tight">
                Faster
                <br />
                Communication
              </span>
            </div>

            <div className="flex flex-col items-center text-center gap-1.5">
              <div className="w-8 h-8 rounded-xl bg-[#E8F9EF] text-[#16A765] flex items-center justify-center">
                <Users className="w-4 h-4" />
              </div>
              <span className="text-[11px] font-bold text-[#17211D] leading-tight">
                Higher
                <br />
                Engagement
              </span>
            </div>

            <div className="flex flex-col items-center text-center gap-1.5">
              <div className="w-8 h-8 rounded-xl bg-[#E8F9EF] text-[#16A765] flex items-center justify-center">
                <TrendingUp className="w-4 h-4" />
              </div>
              <span className="text-[11px] font-bold text-[#17211D] leading-tight">
                Better
                <br />
                Conversions
              </span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
