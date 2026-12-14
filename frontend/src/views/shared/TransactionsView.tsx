import React, { useState, useEffect } from 'react';
import {
  Receipt,
  Search,
  Filter,
  Download,
  Calendar,
  Wallet,
  ArrowUpRight,
  ArrowDownLeft,
  FileText,
  Printer,
  CheckCircle,
  X,
  Building2,
  ArrowLeft,
  Flame,
  ShieldCheck,
} from 'lucide-react';
import { api } from '../../services/api';
import { WalletTransaction, UsageRecord } from '../../types';
import { Badge } from '../../components/Badge';
import { EmptyState } from '../../components/EmptyState';
import { useAuth } from '../../context/AuthContext';
import { Modal } from '../../components/Modal';
import { TableSkeleton, useInfiniteScroll, InfiniteScrollFooter } from '../../components/Skeleton';

export const TransactionsView: React.FC = () => {
  const { user, activeTenantId } = useAuth();
  const isSuperAdmin =
    user?.is_superuser ||
    user?.role === 'SUPER_ADMIN' ||
    user?.role === 'MASTER_ADMIN' ||
    user?.role === 'ADMIN' ||
    window.location.pathname.startsWith('/admin');
  const [adminTab, setAdminTab] = useState<'meta_less' | 'admin' | 'clients'>('meta_less');
  const [usageRecords, setUsageRecords] = useState<UsageRecord[]>([]);
  const [clientsList, setClientsList] = useState<any[]>([]);
  const [selectedClient, setSelectedClient] = useState<{ id: number; name: string } | null>(null);
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const { visibleCount, hasMore, loadingMore, sentinelRef } = useInfiniteScroll(transactions.length, 20, 20);
  const visibleTransactions = transactions.slice(0, visibleCount);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');

  // Selected Transaction for PDF Bill
  const [selectedTxForBill, setSelectedTxForBill] = useState<WalletTransaction | null>(null);

  const loadTransactions = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (activeTenantId) params.append('client_id', activeTenantId);
      if (search) params.append('search', search);
      if (typeFilter) params.append('type', typeFilter);
      if (categoryFilter) params.append('category', categoryFilter);

      const res = await api.getTransactions(params.toString());
      setTransactions(res.results || res || []);

      if (isSuperAdmin) {
        const [usageRes, clientsRes] = await Promise.all([
          api.getUsageRecords(''),
          api.getClients(),
        ]);
        setUsageRecords(usageRes.results || usageRes || []);
        setClientsList(clientsRes.results || clientsRes || []);
      }
    } catch {
      setTransactions([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTransactions();
  }, [activeTenantId, search, typeFilter, categoryFilter]);

  const handlePrintBill = () => {
    window.print();
  };

  const metaLessRecords = usageRecords.filter((r) => parseFloat(String(r.meta_cost || '0')) > 0);
  const totalMetaLess = metaLessRecords.reduce((acc, r) => acc + parseFloat(String(r.meta_cost || '0')), 0);
  const adminOwnUsage = usageRecords.filter(
    (r) =>
      (user?.client_details?.id && r.client === user.client_details.id) ||
      String(r.client_name || '').toLowerCase().includes('bit byte')
  );
  const nonAdminClients = clientsList.filter(
    (c) => !String(c.name || '').toLowerCase().includes('bit byte')
  );
  const selectedClientUsage = selectedClient
    ? usageRecords.filter((r) => r.client === selectedClient.id || r.client_name === selectedClient.name)
    : [];

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white p-6 rounded-2xl border border-slate-200 shadow-xs">
        <div>
          <div className="flex items-center space-x-2">
            <span className="px-2.5 py-1 text-[11px] font-bold uppercase rounded-md bg-emerald-50 text-[#075E54] border border-emerald-200">
              Billing Ledger
            </span>
            <span className="text-xs text-slate-400 font-medium">•</span>
            <span className="text-xs text-slate-600 font-semibold">{user?.client_details?.name || 'My Organization'}</span>
          </div>
          <h1 className="text-2xl font-black text-slate-900 tracking-tight mt-1.5">
            Payment Transactions & Bills
          </h1>
          <p className="text-xs text-slate-500 mt-1 max-w-2xl">
            {isSuperAdmin
              ? 'Separate tracking for Meta Real Deductions, Admin Own Transactions, and Client-wise Dual-Cost Ledger.'
              : 'View all wallet recharges, payments, and message debits. Download official PDF payment receipts.'}
          </p>
        </div>
      </div>

      {/* Admin 3-Tab Switcher */}
      {isSuperAdmin && (
        <div className="flex flex-wrap gap-2 bg-white p-2 rounded-2xl border border-slate-200 shadow-xs">
          <button
            type="button"
            onClick={() => { setAdminTab('meta_less'); setSelectedClient(null); }}
            className={`flex items-center space-x-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              adminTab === 'meta_less' ? 'bg-[#075E54] text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Flame className="w-4 h-4" />
            <span>Meta Less Transactions</span>
          </button>
          <button
            type="button"
            onClick={() => { setAdminTab('admin'); setSelectedClient(null); }}
            className={`flex items-center space-x-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              adminTab === 'admin' ? 'bg-[#075E54] text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            <span>Admin Transactions</span>
          </button>
          <button
            type="button"
            onClick={() => { setAdminTab('clients'); setSelectedClient(null); }}
            className={`flex items-center space-x-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              adminTab === 'clients' ? 'bg-[#075E54] text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Building2 className="w-4 h-4" />
            <span>Client Transactions</span>
          </button>
        </div>
      )}

      {/* TAB 1: Meta Less Transactions (Admin Only) */}
      {isSuperAdmin && adminTab === 'meta_less' && (
        <div className="space-y-4">
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-bold uppercase text-amber-700">Total Real Meta Balance Deducted</p>
              <p className="text-2xl font-black text-amber-900 mt-0.5">₹{totalMetaLess.toFixed(2)}</p>
            </div>
            <span className="text-xs font-bold text-amber-800 bg-amber-100 px-3 py-1 rounded-full">
              {metaLessRecords.length} Billable Messages
            </span>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500">
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Client</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3 text-right">Meta Cost (Real)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {metaLessRecords.length === 0 ? (
                    <tr><td colSpan={4} className="px-4 py-8 text-center text-slate-400">No billable Meta deductions yet.</td></tr>
                  ) : (
                    metaLessRecords.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 text-slate-600">{new Date(r.created_at).toLocaleString()}</td>
                        <td className="px-4 py-3 font-bold text-slate-800">{r.client_name || '-'}</td>
                        <td className="px-4 py-3"><span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">{r.category || '-'}</span></td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-amber-700">₹{parseFloat(String(r.meta_cost)).toFixed(2)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Admin Own Transactions */}
      {isSuperAdmin && adminTab === 'admin' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-4 border-b border-slate-100">
            <h2 className="text-sm font-bold text-slate-900">Admin Own Transactions (Bit Byte Technologies)</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500">
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3 text-right">Meta Cost (Real)</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {adminOwnUsage.length === 0 ? (
                  <tr><td colSpan={4} className="px-4 py-8 text-center text-slate-400">No Admin own transactions yet.</td></tr>
                ) : (
                  adminOwnUsage.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 text-slate-600">{new Date(r.created_at).toLocaleString()}</td>
                      <td className="px-4 py-3"><span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">{r.category || '-'}</span></td>
                      <td className="px-4 py-3 text-right font-mono text-amber-700">₹{parseFloat(String(r.meta_cost || '0')).toFixed(2)}</td>
                      <td className="px-4 py-3 text-right font-mono font-bold text-slate-900">₹{parseFloat(String(r.total_cost || r.cost || '0')).toFixed(2)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: Client Transactions (Business Name List -> Click -> Dual-Cost Table) */}
      {isSuperAdmin && adminTab === 'clients' && (
        <div className="space-y-4">
          {!selectedClient ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {nonAdminClients.map((c) => {
                const cCount = usageRecords.filter((r) => r.client === c.id || r.client_name === c.name).length;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedClient({ id: c.id, name: c.name })}
                    className="text-left bg-white p-5 rounded-2xl border border-slate-200 hover:border-[#075E54] hover:shadow-md transition-all cursor-pointer"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center space-x-2.5">
                        <div className="w-9 h-9 rounded-xl bg-emerald-50 text-[#075E54] flex items-center justify-center">
                          <Building2 className="w-4 h-4" />
                        </div>
                        <div>
                          <p className="text-sm font-black text-slate-900">{c.name}</p>
                          <p className="text-[11px] text-slate-500">{cCount} usage records</p>
                        </div>
                      </div>
                      <ArrowUpRight className="w-4 h-4 text-slate-400" />
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="space-y-3">
              <button
                type="button"
                onClick={() => setSelectedClient(null)}
                className="inline-flex items-center space-x-1.5 text-xs font-bold text-[#075E54] hover:underline cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to All Clients</span>
              </button>
              <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
                <div className="p-4 border-b border-slate-100">
                  <h2 className="text-sm font-bold text-slate-900">{selectedClient.name} — Transactions</h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500">
                        <th className="px-4 py-3">Date</th>
                        <th className="px-4 py-3">Client</th>
                        <th className="px-4 py-3">Category</th>
                        <th className="px-4 py-3 text-right">Meta Cost (Real)</th>
                        <th className="px-4 py-3 text-right">Bit Byte Profit</th>
                        <th className="px-4 py-3 text-right">Amount Charged</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {selectedClientUsage.length === 0 ? (
                        <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-400">No transactions for {selectedClient.name} yet.</td></tr>
                      ) : (
                        selectedClientUsage.map((r) => (
                          <tr key={r.id} className="hover:bg-slate-50/70">
                            <td className="px-4 py-3 text-slate-600">{new Date(r.created_at).toLocaleString()}</td>
                            <td className="px-4 py-3 font-bold text-slate-800">{r.client_name || selectedClient.name}</td>
                            <td className="px-4 py-3"><span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">{r.category || '-'}</span></td>
                            <td className="px-4 py-3 text-right font-mono text-amber-700">₹{parseFloat(String(r.meta_cost || '0')).toFixed(2)}</td>
                            <td className="px-4 py-3 text-right font-mono font-bold text-emerald-700">+₹{parseFloat(String(r.platform_fee || '0')).toFixed(2)}</td>
                            <td className="px-4 py-3 text-right font-mono font-bold text-slate-900">₹{parseFloat(String(r.total_cost || r.cost || r.amount_charged || '0')).toFixed(2)}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {!isSuperAdmin && (
      <>

      {/* Filters & Search */}
      <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-xs flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            placeholder="Search by description or reference ID..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-200 rounded-xl focus:outline-none focus:border-[#075E54]"
          />
        </div>

        <div className="flex items-center space-x-2 w-full sm:w-auto">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="text-xs border border-slate-200 rounded-xl py-1.5 px-3 focus:outline-none focus:border-[#075E54] bg-white"
          >
            <option value="">All Types (Credit / Debit)</option>
            <option value="CREDIT">Credits (Deposits & Recharges)</option>
            <option value="DEBIT">Debits (Message Usage)</option>
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="text-xs border border-slate-200 rounded-xl py-1.5 px-3 focus:outline-none focus:border-[#075E54] bg-white"
          >
            <option value="">All Categories</option>
            <option value="RECHARGE">Recharges</option>
            <option value="MARKETING">Marketing Messages</option>
            <option value="SERVICE">Service Conversations</option>
          </select>
        </div>
      </div>

      {/* Transactions Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        {loading ? (
          <TableSkeleton rows={6} cols={7} />
        ) : transactions.length === 0 ? (
          <EmptyState
            title="No transactions found."
            description="No matching transaction records found in the database. Transactions will automatically register as messages are sent or wallet funds added."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-100 text-slate-500 uppercase tracking-wider font-semibold">
                  <tr>
                    <th className="py-3 px-4">Transaction / Description</th>
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4">Reference ID</th>
                    <th className="py-3 px-4">Date & Time</th>
                    <th className="py-3 px-4 text-right">Amount</th>
                    <th className="py-3 px-4 text-right">Invoice / Bill</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {visibleTransactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50/60 transition-colors">
                    <td className="py-3.5 px-4 font-semibold text-slate-900">
                      <div>{tx.description}</div>
                      <span className="text-[10px] text-slate-400">ID: #{tx.id}</span>
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold ${
                          tx.transaction_type === 'CREDIT'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {tx.transaction_type}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 font-mono text-slate-600 text-[11px]">{tx.category}</td>
                    <td className="py-3.5 px-4 font-mono text-slate-400 text-[11px]">{tx.reference_id || '—'}</td>
                    <td className="py-3.5 px-4 text-slate-500">{new Date(tx.created_at).toLocaleString()}</td>
                    <td
                      className={`py-3.5 px-4 text-right font-bold text-sm ${
                        tx.transaction_type === 'CREDIT' ? 'text-emerald-600' : 'text-slate-900'
                      }`}
                    >
                      {tx.transaction_type === 'CREDIT' ? '+' : '-'}₹{parseFloat(tx.amount).toFixed(2)}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedTxForBill(tx)}
                        className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-[#075E54] hover:text-white text-slate-700 text-xs font-bold transition-all shadow-2xs"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>Download Bill</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <InfiniteScrollFooter
            hasMore={hasMore}
            loadingMore={loadingMore}
            sentinelRef={sentinelRef}
            shownCount={visibleTransactions.length}
            totalCount={transactions.length}
          />
          </>
        )}
      </div>

      {/* Bill / PDF Modal */}
      {selectedTxForBill && (() => {
        const txAmt = parseFloat(selectedTxForBill.amount || '0');
        const gstMatch = (selectedTxForBill.description || '').match(/GST\s+([\d.]+)%:\s*₹([\d.]+)\s*\(Total\s*₹([\d.]+)\)/i);
        const hasGst = Boolean(gstMatch);
        const gstPct = gstMatch ? gstMatch[1] : '0';
        const gstAmt = gstMatch ? parseFloat(gstMatch[2]) : 0;
        const totalAmt = gstMatch ? parseFloat(gstMatch[3]) : txAmt;

        return (
          <Modal
            isOpen={!!selectedTxForBill}
            onClose={() => setSelectedTxForBill(null)}
            title="Official Payment Receipt"
            maxWidth="max-w-xl"
          >
            <div className="space-y-5 p-1 text-xs" id="printable-invoice">
              {/* Branded Header */}
              <div className="flex items-center justify-between border-b border-slate-200 pb-4">
                <div className="flex items-center space-x-3">
                  <img
                    src="/assets/Logo-Icon.png"
                    alt="Bit Byte Technologies"
                    className="w-11 h-11 rounded-xl object-contain bg-emerald-50 p-1 border border-emerald-200"
                  />
                  <div>
                    <h3 className="font-black text-base text-slate-900 tracking-tight">Bit Byte Technologies</h3>
                    <p className="text-[11px] text-slate-500">WhatsApp Automations • Salem, Tamil Nadu</p>
                    <p className="text-[10px] text-emerald-700 font-semibold">senthil.bitbyte@gmail.com</p>
                  </div>
                </div>
                <div className="text-right">
                  <span
                    className={`inline-flex items-center px-2.5 py-0.5 rounded-full font-black text-[10px] uppercase ${
                      selectedTxForBill.transaction_type === 'CREDIT'
                        ? 'bg-emerald-100 text-[#075E54]'
                        : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {selectedTxForBill.transaction_type === 'CREDIT' ? 'CREDITED ✓' : 'DEBITED'}
                  </span>
                  <p className="text-[11px] text-slate-600 mt-1 font-mono font-bold">
                    INV-{selectedTxForBill.id.toString().padStart(6, '0')}
                  </p>
                </div>
              </div>

              {/* Billed To & Meta */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50 p-4 rounded-2xl border border-slate-200">
                <div className="min-w-0">
                  <p className="text-[10px] uppercase font-bold text-slate-400">Workspace / Billed To</p>
                  <p className="font-bold text-slate-900 mt-0.5 truncate">
                    {selectedTxForBill.client_name || user?.client_details?.name || user?.full_name}
                  </p>
                  <p className="text-[11px] text-slate-500 truncate">{user?.email}</p>
                </div>
                <div className="sm:text-right min-w-0">
                  <p className="text-[10px] uppercase font-bold text-slate-400">Date &amp; Reference</p>
                  <p className="font-bold text-slate-900 mt-0.5">
                    {new Date(selectedTxForBill.created_at).toLocaleString()}
                  </p>
                  <p className="text-[10px] text-slate-500 font-mono break-all mt-0.5">
                    Ref: {selectedTxForBill.reference_id || `TX-${selectedTxForBill.id}`}
                  </p>
                </div>
              </div>

              {/* Line Items Table */}
              <div className="border border-slate-200 rounded-2xl overflow-hidden">
                <table className="w-full text-left">
                  <thead className="bg-slate-100 text-[10px] uppercase font-bold text-slate-600">
                    <tr>
                      <th className="py-2.5 px-3.5">Description</th>
                      <th className="py-2.5 px-3.5">Category</th>
                      <th className="py-2.5 px-3.5 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    <tr>
                      <td className="py-3 px-3.5 font-semibold text-slate-900 break-words">
                        {selectedTxForBill.description}
                      </td>
                      <td className="py-3 px-3.5 text-slate-600 font-mono text-[11px] whitespace-nowrap">
                        {selectedTxForBill.category}
                      </td>
                      <td className="py-3 px-3.5 text-right font-black text-slate-900 whitespace-nowrap">
                        ₹{txAmt.toFixed(2)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* Accurate Total Summary */}
              <div className="bg-emerald-50/50 rounded-2xl p-4 border border-emerald-100 space-y-1.5">
                <div className="flex justify-between text-slate-600 text-xs">
                  <span>{selectedTxForBill.transaction_type === 'CREDIT' ? 'Wallet Credit Amount:' : 'Message Charge:'}</span>
                  <span className="font-semibold">₹{txAmt.toFixed(2)}</span>
                </div>
                {hasGst && (
                  <div className="flex justify-between text-slate-600 text-xs">
                    <span>GST ({gstPct}%):</span>
                    <span className="font-semibold">₹{gstAmt.toFixed(2)}</span>
                  </div>
                )}
                <div className="flex justify-between text-slate-900 font-black text-sm pt-2 border-t border-emerald-200">
                  <span>{selectedTxForBill.transaction_type === 'CREDIT' ? 'Total Amount:' : 'Total Deducted:'}</span>
                  <span className="text-[#075E54]">₹{totalAmt.toFixed(2)}</span>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="pt-2 flex items-center justify-end space-x-2">
                <button
                  type="button"
                  onClick={() => setSelectedTxForBill(null)}
                  className="px-4 py-2 border border-slate-200 rounded-xl text-slate-600 hover:bg-slate-50 font-bold cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={handlePrintBill}
                  className="px-4 py-2 bg-[#075E54] hover:bg-[#064E3B] text-white rounded-xl font-bold shadow-xs flex items-center space-x-1.5 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>Print / Save as PDF</span>
                </button>
              </div>
            </div>
          </Modal>
        );
      })()}
      </>
      )}
    </div>
  );
};
