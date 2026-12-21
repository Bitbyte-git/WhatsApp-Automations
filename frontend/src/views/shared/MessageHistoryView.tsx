import React, { useState, useEffect, useMemo } from 'react';
import {
  Search,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Send,
  Layers,
  Key,
  Calendar,
  ChevronsUpDown,
  MoreHorizontal,
  ShieldCheck,
  AlertCircle,
  Eye,
} from 'lucide-react';
import { api } from '../../services/api';
import { Campaign } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { TableSkeleton, useInfiniteScroll, InfiniteScrollFooter } from '../../components/Skeleton';
import { CampaignDetailView } from './CampaignDetailView';

type DateRangeKey = '7d' | '30d' | '90d' | 'all';
type SortField = 'created_at' | 'recipients';
type SortOrder = 'asc' | 'desc';

export const MessageHistoryView: React.FC = () => {
  const { user, activeTenantId } = useAuth();
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'COMPLETED' | 'FAILED' | 'IN_PROGRESS'>('ALL');
  const [dateRange, setDateRange] = useState<DateRangeKey>('30d');
  const [sortField, setSortField] = useState<SortField>('created_at');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');
  const [selectedCampaignId, setSelectedCampaignId] = useState<number | null>(null);
  const [openMenuId, setOpenMenuId] = useState<number | null>(null);
  const [effectiveRates, setEffectiveRates] = useState({
    MARKETING: 1.0,
    UTILITY: 0.25,
    SERVICE: 0.5,
    AUTHENTICATION: 0.25,
  });

  const loadHistory = async () => {
    setLoading(true);
    setError('');
    try {
      const params = user?.role === 'SUPERADMIN' && activeTenantId ? `client_id=${activeTenantId}` : '';
      const [res, wallRes] = await Promise.all([
        api.getCampaigns(params),
        api.getWallet(params).catch(() => null),
      ]);
      if (res && res.results) {
        setCampaigns(res.results);
      } else if (Array.isArray(res)) {
        setCampaigns(res);
      } else {
        setCampaigns([]);
      }
      const r = wallRes?.effective_rates || wallRes?.meta_cost_rates || wallRes?.default_rates;
      if (r) {
        setEffectiveRates({
          MARKETING: parseFloat(r.MARKETING || '1.00'),
          UTILITY: parseFloat(r.UTILITY || '0.25'),
          SERVICE: parseFloat(r.SERVICE || '0.50'),
          AUTHENTICATION: parseFloat(r.AUTHENTICATION || '0.25'),
        });
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load delivery transactions.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadHistory();
  }, [activeTenantId]);

  const getEffectiveDelivered = (camp: any) => {
    if (camp.status === 'FAILED') return 0;
    if (camp.delivered_count && camp.delivered_count > 0) return camp.delivered_count;
    return camp.failed_count === 0 ? (camp.sent_count || 0) : 0;
  };

  const getEffectiveFailed = (camp: any) => {
    return camp.failed_count || (camp.status === 'FAILED' ? camp.total_recipients || 0 : 0);
  };

  const getCampaignCostInfo = (camp: any) => {
    const nameLower = (camp.name || '').toLowerCase();
    const paramCat = (camp.template_params?.message_category || '').toUpperCase();
    const tplName = (camp.template_name || camp.template_details?.name || '').toLowerCase();
    const cat = paramCat || (camp.template_details?.category || '').toUpperCase();
    const isService =
      cat === 'SERVICE' ||
      nameLower.includes('service reply') ||
      nameLower.includes('support reply');
    if (isService) {
      return { key: 'SERVICE', label: 'Service', unitRate: effectiveRates.SERVICE };
    }
    if (
      cat === 'UTILITY' ||
      (!paramCat &&
        (tplName === 'bitbyte_utility_update' ||
          nameLower.includes('utility') ||
          nameLower.includes('payment') ||
          nameLower.includes('order')))
    ) {
      return { key: 'UTILITY', label: 'Utility', unitRate: effectiveRates.UTILITY };
    }
    if (cat === 'AUTHENTICATION' || nameLower.includes('otp') || nameLower.includes('auth')) {
      return { key: 'AUTHENTICATION', label: 'Authentication', unitRate: effectiveRates.AUTHENTICATION };
    }
    return { key: 'MARKETING', label: 'Marketing', unitRate: effectiveRates.MARKETING };
  };

  const dateFilteredCampaigns = useMemo(() => {
    if (dateRange === 'all') return campaigns;
    const days = dateRange === '7d' ? 7 : dateRange === '90d' ? 90 : 30;
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    return campaigns.filter((c) => {
      if (!c.created_at) return true;
      return new Date(c.created_at).getTime() >= cutoff;
    });
  }, [campaigns, dateRange]);

  const filteredCampaigns = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = dateFilteredCampaigns.filter((c: any) => {
      const tpl = (c.template_name || c.template_details?.name || '').toLowerCase();
      const matchesSearch =
        !q ||
        (c.name || '').toLowerCase().includes(q) ||
        tpl.includes(q) ||
        String(c.id).includes(q);
      const st = (c.status || '').toUpperCase();
      const matchesStatus =
        statusFilter === 'ALL'
          ? true
          : statusFilter === 'IN_PROGRESS'
          ? ['SENDING', 'PENDING', 'IN_PROGRESS', 'SCHEDULED'].includes(st)
          : st === statusFilter;
      return matchesSearch && matchesStatus;
    });

    return [...list].sort((a, b) => {
      if (sortField === 'recipients') {
        const diff = (a.total_recipients || 0) - (b.total_recipients || 0);
        return sortOrder === 'asc' ? diff : -diff;
      }
      const ta = a.created_at ? new Date(a.created_at).getTime() : 0;
      const tb = b.created_at ? new Date(b.created_at).getTime() : 0;
      return sortOrder === 'asc' ? ta - tb : tb - ta;
    });
  }, [dateFilteredCampaigns, searchQuery, statusFilter, sortField, sortOrder]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortOrder('desc');
    }
  };

  const { visibleCount, hasMore, loadingMore, sentinelRef } = useInfiniteScroll(
    filteredCampaigns.length,
    15,
    15
  );
  const visibleCampaigns = filteredCampaigns.slice(0, visibleCount);

  const totalBroadcasts = dateFilteredCampaigns.length;
  const totalDelivered = dateFilteredCampaigns.reduce((acc, c) => acc + getEffectiveDelivered(c), 0);
  const totalFailed = dateFilteredCampaigns.reduce((acc, c) => acc + getEffectiveFailed(c), 0);

  const renderStatusPill = (status: string) => {
    const s = (status || '').toUpperCase();
    if (s === 'COMPLETED' || s === 'DELIVERED') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-[#E8F9EF] text-[#075E54] border border-[#CBEAD7]">
          <span className="w-1.5 h-1.5 rounded-full bg-[#16A765]" />
          <span>{s === 'DELIVERED' ? 'Delivered' : 'Completed'}</span>
        </span>
      );
    }
    if (s === 'FAILED') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
          <span className="w-1.5 h-1.5 rounded-full bg-rose-600" />
          <span>Failed</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
        <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
        <span>{s === 'SENDING' || s === 'IN_PROGRESS' ? 'In Progress' : status}</span>
      </span>
    );
  };

  if (selectedCampaignId) {
    return (
      <CampaignDetailView
        campaignId={selectedCampaignId}
        onBack={() => setSelectedCampaignId(null)}
      />
    );
  }

  return (
    <div className="space-y-5 w-full pb-10">
      {/* Page Header */}
      <div className="relative overflow-hidden rounded-2xl border border-[#DCEFE4] bg-gradient-to-r from-[#E8F9EF] via-[#F5FBF7] to-white px-6 py-5 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold rounded-full bg-[#E8F9EF] text-[#075E54] border border-[#CBEAD7]">
            <ShieldCheck className="w-3.5 h-3.5 text-[#16A765]" />
            <span>Delivery Transactions</span>
          </span>
          <h1 className="text-2xl font-extrabold text-[#17211D] tracking-tight mt-2">
            Message History
          </h1>
          <p className="text-xs text-[#718078] mt-1">
            Complete history of all WhatsApp Marketing, Utility, and Service broadcasts sent from your workspace.
          </p>
        </div>

        <button
          type="button"
          onClick={loadHistory}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white hover:bg-[#F5FBF7] text-[#17211D] border border-[#DCEFE4] text-xs font-bold shadow-xs transition-all self-start sm:self-auto cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 text-[#16A765] ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Logs</span>
        </button>
      </div>

      {/* Error State */}
      {error && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl text-rose-800 text-xs font-semibold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* 3 Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-[#DCEFE4] shadow-xs flex items-center justify-between overflow-hidden relative">
          <div className="flex items-center gap-3.5 z-10">
            <div className="w-11 h-11 rounded-2xl bg-[#E8F9EF] text-[#16A765] flex items-center justify-center shrink-0">
              <Send className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[11px] font-bold text-[#718078]">Total Broadcasts</p>
              <p className="text-2xl font-black text-[#17211D] mt-0.5">{totalBroadcasts}</p>
            </div>
          </div>
          <svg viewBox="0 0 110 42" className="w-24 h-10 shrink-0 opacity-85">
            <defs>
              <linearGradient id="txBroadcastGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#25D366" stopOpacity="0.35" />
                <stop offset="100%" stopColor="#25D366" stopOpacity="0.02" />
              </linearGradient>
            </defs>
            <path d="M2 36 Q24 22 44 28 T78 16 T108 10 L108 42 L2 42 Z" fill="url(#txBroadcastGrad)" />
            <path d="M2 36 Q24 22 44 28 T78 16 T108 10" fill="none" stroke="#16A765" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-[#DCEFE4] shadow-xs flex items-center justify-between overflow-hidden relative">
          <div className="flex items-center gap-3.5 z-10">
            <div className="w-11 h-11 rounded-2xl bg-[#E8F9EF] text-[#16A765] flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[11px] font-bold text-[#718078]">Total Delivered</p>
              <p className="text-2xl font-black text-[#16A765] mt-0.5">{totalDelivered}</p>
            </div>
          </div>
          <svg viewBox="0 0 110 42" className="w-24 h-10 shrink-0 opacity-85">
            <defs>
              <linearGradient id="txDelivGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#16A765" stopOpacity="0.35" />
                <stop offset="100%" stopColor="#16A765" stopOpacity="0.02" />
              </linearGradient>
            </defs>
            <path d="M2 38 Q26 32 48 24 T80 12 T108 8 L108 42 L2 42 Z" fill="url(#txDelivGrad)" />
            <path d="M2 38 Q26 32 48 24 T80 12 T108 8" fill="none" stroke="#16A765" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-[#DCEFE4] shadow-xs flex items-center justify-between overflow-hidden relative">
          <div className="flex items-center gap-3.5 z-10">
            <div className="w-11 h-11 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
              <XCircle className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[11px] font-bold text-[#718078]">Total Failed</p>
              <p className="text-2xl font-black text-rose-600 mt-0.5">{totalFailed}</p>
            </div>
          </div>
          <svg viewBox="0 0 110 42" className="w-24 h-10 shrink-0 opacity-85">
            <defs>
              <linearGradient id="txFailGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#E11D48" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#E11D48" stopOpacity="0.02" />
              </linearGradient>
            </defs>
            <path d="M2 36 Q28 34 50 28 T84 18 T108 26 L108 42 L2 42 Z" fill="url(#txFailGrad)" />
            <path d="M2 36 Q28 34 50 28 T84 18 T108 26" fill="none" stroke="#E11D48" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </div>
      </div>

      {/* Search & Filter Toolbar */}
      <div className="bg-white rounded-2xl border border-[#DCEFE4] p-3.5 shadow-xs flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#718078] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search campaign name, template or ID..."
            className="w-full pl-10 pr-3 py-2 text-xs font-medium text-[#17211D] bg-[#F5FBF7] border border-[#DCEFE4] rounded-xl focus:outline-none focus:border-[#16A765] focus:bg-white transition-colors"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {[
            { id: 'ALL', label: 'All' },
            { id: 'COMPLETED', label: 'Completed' },
            { id: 'FAILED', label: 'Failed' },
            { id: 'IN_PROGRESS', label: 'In Progress' },
          ].map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => setStatusFilter(st.id as any)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                statusFilter === st.id
                  ? 'bg-[#16A765] text-white shadow-xs'
                  : 'bg-[#F5FBF7] text-[#17211D] border border-[#DCEFE4] hover:bg-[#E8F9EF]'
              }`}
            >
              {st.label}
            </button>
          ))}

          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#DCEFE4] bg-white text-xs font-bold text-[#17211D]">
            <Calendar className="w-3.5 h-3.5 text-[#16A765]" />
            <select
              value={dateRange}
              onChange={(e) => setDateRange(e.target.value as DateRangeKey)}
              className="bg-transparent text-xs font-bold text-[#17211D] focus:outline-none cursor-pointer"
              aria-label="Filter by date range"
            >
              <option value="7d">Last 7 Days</option>
              <option value="30d">Last 30 Days</option>
              <option value="90d">Last 90 Days</option>
              <option value="all">All Time</option>
            </select>
          </div>
        </div>
      </div>

      {/* Transaction History Table */}
      <div className="bg-white rounded-2xl border border-[#DCEFE4] shadow-xs overflow-hidden">
        {loading ? (
          <TableSkeleton rows={7} cols={8} />
        ) : filteredCampaigns.length === 0 ? (
          <div className="py-16 text-center space-y-1.5">
            <p className="text-sm font-bold text-[#17211D]">No broadcast records found</p>
            <p className="text-xs text-[#718078]">
              Try adjusting your search query, status filter, or date range.
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F5FBF7] border-b border-[#DCEFE4] text-[#17211D] font-bold">
                  <tr>
                    <th className="py-3.5 px-5">Campaign Name</th>
                    <th
                      onClick={() => toggleSort('recipients')}
                      className="py-3.5 px-4 cursor-pointer select-none hover:text-[#16A765]"
                    >
                      <span className="inline-flex items-center gap-1">
                        <span>Recipients</span>
                        <ChevronsUpDown className="w-3.5 h-3.5 text-[#718078]" />
                      </span>
                    </th>
                    <th className="py-3.5 px-4">Status</th>
                    <th className="py-3.5 px-4">Delivered</th>
                    <th className="py-3.5 px-4">Failed</th>
                    <th className="py-3.5 px-4">Rate / Cost</th>
                    <th
                      onClick={() => toggleSort('created_at')}
                      className="py-3.5 px-4 cursor-pointer select-none hover:text-[#16A765]"
                    >
                      <span className="inline-flex items-center gap-1">
                        <span>Date &amp; Time</span>
                        <ChevronsUpDown className="w-3.5 h-3.5 text-[#718078]" />
                      </span>
                    </th>
                    <th className="py-3.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8F9EF] text-[#17211D]">
                  {visibleCampaigns.map((camp) => {
                    const costInfo = getCampaignCostInfo(camp);
                    const delivered = getEffectiveDelivered(camp);
                    const failed = getEffectiveFailed(camp);
                    const totalCost = delivered * costInfo.unitRate;
                    const CatIcon =
                      costInfo.key === 'UTILITY' || costInfo.key === 'SERVICE'
                        ? Layers
                        : costInfo.key === 'AUTHENTICATION'
                        ? Key
                        : Send;

                    return (
                      <tr
                        key={camp.id}
                        onClick={() => setSelectedCampaignId(camp.id)}
                        className="hover:bg-[#F5FBF7] cursor-pointer transition-colors group"
                      >
                        <td className="py-3.5 px-5">
                          <div className="flex items-center gap-3">
                            <span className="w-8 h-8 rounded-full bg-[#E8F9EF] text-[#16A765] flex items-center justify-center shrink-0">
                              <CatIcon className="w-3.5 h-3.5" />
                            </span>
                            <div>
                              <p className="font-bold text-[#17211D] group-hover:text-[#075E54]">
                                {camp.name}
                              </p>
                              <span className="inline-block mt-0.5 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[#F5FBF7] text-[#718078] border border-[#DCEFE4]">
                                {costInfo.label}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 font-semibold">{camp.total_recipients}</td>
                        <td className="py-3.5 px-4">{renderStatusPill(camp.status)}</td>
                        <td className="py-3.5 px-4 font-extrabold text-[#16A765]">{delivered}</td>
                        <td className="py-3.5 px-4 font-extrabold text-rose-600">{failed}</td>
                        <td className="py-3.5 px-4">
                          <div className="flex flex-col">
                            <span className="font-extrabold text-[#17211D]">₹{totalCost.toFixed(2)}</span>
                            <span className="text-[10px] text-[#718078]">
                              {costInfo.label} (₹{costInfo.unitRate.toFixed(2)}/msg)
                            </span>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-[#718078] whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5">
                            <Calendar className="w-3.5 h-3.5 text-[#16A765]" />
                            <span>
                              {camp.created_at
                                ? new Date(camp.created_at).toLocaleString('en-IN', {
                                    day: '2-digit',
                                    month: '2-digit',
                                    year: 'numeric',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                    second: '2-digit',
                                    hour12: false,
                                  })
                                : 'N/A'}
                            </span>
                          </span>
                        </td>
                        <td
                          className="py-3.5 px-4 text-right relative"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => setOpenMenuId(openMenuId === camp.id ? null : camp.id)}
                            className="p-1.5 rounded-full border border-[#DCEFE4] bg-white hover:bg-[#E8F9EF] text-[#718078] hover:text-[#075E54] transition-colors cursor-pointer"
                            title="Row Actions"
                          >
                            <MoreHorizontal className="w-4 h-4" />
                          </button>

                          {openMenuId === camp.id && (
                            <div className="absolute right-4 mt-1 w-44 bg-white rounded-xl shadow-lg border border-[#DCEFE4] py-1 z-30 text-left">
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  setSelectedCampaignId(camp.id);
                                }}
                                className="w-full px-3 py-2 text-xs font-semibold text-[#17211D] hover:bg-[#E8F9EF] flex items-center gap-2 cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5 text-[#16A765]" />
                                <span>View Recipient Logs</span>
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <InfiniteScrollFooter
              hasMore={hasMore}
              loadingMore={loadingMore}
              sentinelRef={sentinelRef}
              shownCount={visibleCampaigns.length}
              totalCount={filteredCampaigns.length}
            />
          </>
        )}
      </div>
    </div>
  );
};
