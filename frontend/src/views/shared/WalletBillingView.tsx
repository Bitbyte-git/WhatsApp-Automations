import React, { useState, useEffect } from 'react';
import { Wallet, Plus, AlertTriangle, Lock, Eye, EyeOff } from 'lucide-react';
import { api } from '../../services/api';
import { Wallet as WalletType, WalletTransaction, UsageRecord } from '../../types';
import { Modal } from '../../components/Modal';
import { EmptyState } from '../../components/EmptyState';
import { TableSkeleton, useInfiniteScroll, InfiniteScrollFooter } from '../../components/Skeleton';
import { useAuth } from '../../context/AuthContext';

export const WalletBillingView: React.FC = () => {
  const { user, activeTenantId } = useAuth();
  const isSuperAdmin = user?.role === 'SUPERADMIN';
  const [wallet, setWallet] = useState<WalletType | null>(null);
  const [allWallets, setAllWallets] = useState<WalletType[]>([]);
  const [profitSummary, setProfitSummary] = useState<{
    total_client_billed: string;
    total_meta_cost: string;
    total_profit: string;
  } | null>(null);
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const [usageRecords, setUsageRecords] = useState<UsageRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const { visibleCount, hasMore, loadingMore, sentinelRef } = useInfiniteScroll(transactions.length, 20, 20);
  const visibleTransactions = transactions.slice(0, visibleCount);
  const [modalOpen, setModalOpen] = useState(false);
  const [defaultRates, setDefaultRates] = useState({
    MARKETING: '1.00',
    UTILITY: '0.25',
    SERVICE: '0.50',
    AUTHENTICATION: '0.25',
  });
  const [savingRates, setSavingRates] = useState(false);
  const [rateSavedMsg, setRateSavedMsg] = useState('');

  // Admin Manual Credit Form State
  const [selectedClientId, setSelectedClientId] = useState<string>('');
  const [amount, setAmount] = useState('1000');
  const [gstPercentage, setGstPercentage] = useState('0');
  const [paymentMethod, setPaymentMethod] = useState('ADMIN_CREDIT');
  const [referenceId, setReferenceId] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [recharging, setRecharging] = useState(false);
  const [formError, setFormError] = useState('');

  const loadBillingData = async () => {
    setLoading(true);
    try {
      const tenantParam = activeTenantId ? `client_id=${activeTenantId}` : '';
      const [walletRes, txRes, usageRes] = await Promise.all([
        api.getWallet(tenantParam),
        api.getTransactions(tenantParam),
        api.getUsageRecords(tenantParam),
      ]);

      if (walletRes && !walletRes.overview) {
        setWallet(walletRes);
        setAllWallets([]);
        setProfitSummary(null);
        if (walletRes.effective_rates) {
          setDefaultRates({
            MARKETING: parseFloat(walletRes.effective_rates.MARKETING || '1.00').toFixed(2),
            UTILITY: parseFloat(walletRes.effective_rates.UTILITY || '0.25').toFixed(2),
            SERVICE: parseFloat(walletRes.effective_rates.SERVICE || '0.50').toFixed(2),
            AUTHENTICATION: parseFloat(walletRes.effective_rates.AUTHENTICATION || '0.25').toFixed(2),
          });
        }
      } else {
        const list = walletRes?.wallets || [];
        setAllWallets(list);
        const adminWallet = list.find((w: any) => String(w.client_name || '').toLowerCase().includes('bit byte')) || list[0] || null;
        setWallet(adminWallet);
        setProfitSummary(walletRes?.profit_summary || null);
        if (walletRes?.default_rates) {
          setDefaultRates({
            MARKETING: parseFloat(walletRes.default_rates.MARKETING || '1.00').toFixed(2),
            UTILITY: parseFloat(walletRes.default_rates.UTILITY || '0.25').toFixed(2),
            SERVICE: parseFloat(walletRes.default_rates.SERVICE || '0.50').toFixed(2),
            AUTHENTICATION: parseFloat(walletRes.default_rates.AUTHENTICATION || '0.25').toFixed(2),
          });
        }
        if (adminWallet && !selectedClientId) {
          setSelectedClientId(String(adminWallet.client));
        }
      }

      setTransactions(txRes.results || txRes || []);
      setUsageRecords(usageRes.results || usageRes || []);
    } catch {
      setWallet(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBillingData();
  }, [activeTenantId]);

  const handleDefaultRateChange = async (
    category: 'MARKETING' | 'UTILITY' | 'SERVICE' | 'AUTHENTICATION',
    val: string
  ) => {
    if (!isSuperAdmin) return;
    setDefaultRates((prev) => ({ ...prev, [category]: val }));
    setSavingRates(true);
    setRateSavedMsg('');
    const keyMap: Record<string, string> = {
      MARKETING: 'DEFAULT_MARKETING_RATE',
      UTILITY: 'DEFAULT_UTILITY_RATE',
      SERVICE: 'DEFAULT_SERVICE_RATE',
      AUTHENTICATION: 'DEFAULT_AUTHENTICATION_RATE',
    };
    try {
      await api.updatePlatformSetting({
        key: keyMap[category],
        value: val,
      });
      setRateSavedMsg(`Updated default ${category} rate to ₹${val}`);
      loadBillingData();
    } catch {
      setRateSavedMsg('Failed to update rate setting.');
    } finally {
      setSavingRates(false);
    }
  };

  const handleRecharge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin) return;
    if (!adminPassword.trim()) {
      setFormError('Please enter your Admin password to confirm credit transfer.');
      return;
    }
    setFormError('');
    setRecharging(true);

    try {
      const targetCid = activeTenantId || selectedClientId || (wallet?.client ? String(wallet.client) : '');
      const payload: any = {
        amount: parseFloat(amount),
        gst_percentage: parseFloat(gstPercentage || '0') || 0,
        payment_method: paymentMethod,
        reference_id: referenceId || undefined,
        admin_password: adminPassword,
      };

      if (targetCid) {
        payload.client_id = parseInt(targetCid, 10);
      }

      await api.rechargeWallet(payload);
      setModalOpen(false);
      setAdminPassword('');
      loadBillingData();
      window.dispatchEvent(new Event('bitbyte-wallet-updated'));
    } catch (err: any) {
      setFormError(err.message || 'Failed to add credits.');
    } finally {
      setRecharging(false);
    }
  };

  const balanceNum = parseFloat(wallet?.balance || '0');
  const isZeroCredit = balanceNum <= 0;
  const isLow = balanceNum > 0 && balanceNum < 500;
  const rates = wallet?.effective_rates || {
    MARKETING: '1.00',
    UTILITY: '0.25',
    AUTHENTICATION: '0.25',
    SERVICE: '0.50',
  };

  return (
    <div className="space-y-5 w-full pb-10">
      {/* Mint-Gradient Page Header */}
      <div className="relative overflow-hidden rounded-2xl border border-[#DCEFE4] bg-gradient-to-r from-[#E8F9EF] via-[#F5FBF7] to-white px-6 py-5 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold rounded-full bg-[#E8F9EF] text-[#075E54] border border-[#CBEAD7]">
            <Wallet className="w-3.5 h-3.5 text-[#16A765]" />
            <span>Billing &amp; Credits</span>
          </span>
          <h2 className="text-2xl font-extrabold text-[#17211D] tracking-tight mt-2">
            Wallet &amp; Plans
          </h2>
          <p className="text-xs text-[#718078] mt-1">
            {isSuperAdmin
              ? 'Manage client prepaid credits, selling rates, and Bit Byte Admin profit breakdown.'
              : 'Available prepaid credit balance, your WhatsApp messaging rates, and message usage ledger.'}
          </p>
        </div>
        {isSuperAdmin && (
          <button
            onClick={() => {
              setFormError('');
              setReferenceId('');
              setModalOpen(true);
            }}
            className="inline-flex items-center px-4 py-2.5 text-xs font-bold text-white bg-[#075E54] hover:bg-[#064E3B] rounded-xl shadow-sm transition-colors cursor-pointer self-start sm:self-auto"
          >
            <Plus className="w-4 h-4 mr-1.5 text-[#25D366]" />
            Add Credit to Client
          </button>
        )}
      </div>

      {/* Zero / Low Balance Alert Banner */}
      {!isSuperAdmin && isZeroCredit && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl flex items-start space-x-3 text-xs text-rose-900">
          <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
          <div className="flex-1">
            <h4 className="font-bold text-rose-950">Credit Balance Empty (₹0.00)</h4>
            <p className="mt-0.5 text-rose-800">
              Sending messages, creating templates, and updating Business Profile are paused. Contact{' '}
              <strong>Bit Byte Technologies Admin</strong> (+91 99444 95366 / senthil.bitbyte@gmail.com) to add credits.
            </p>
          </div>
        </div>
      )}

      {!isSuperAdmin && isLow && (
        <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl flex items-start space-x-3 text-xs text-amber-800">
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="flex-1">
            <h4 className="font-bold text-amber-900">Low Credit Balance Alert</h4>
            <p className="mt-0.5 text-amber-700">
              Your credit balance is below ₹500.00. Please contact Bit Byte Technologies Admin to add credits before running large broadcasts.
            </p>
          </div>
        </div>
      )}

      {/* Admin Profit Overview (SuperAdmin Only) */}
      {isSuperAdmin && profitSummary && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-xs">
            <p className="text-[11px] font-bold uppercase text-slate-400">Client Billed Revenue</p>
            <p className="text-2xl font-black text-slate-900 mt-1">
              ₹{parseFloat(profitSummary.total_client_billed || '0').toFixed(2)}
            </p>
          </div>
          <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-xs">
            <p className="text-[11px] font-bold uppercase text-slate-400">Real Meta Cost Paid</p>
            <p className="text-2xl font-black text-amber-700 mt-1">
              ₹{parseFloat(profitSummary.total_meta_cost || '0').toFixed(2)}
            </p>
          </div>
          <div className="bg-emerald-50 rounded-2xl p-4 border border-emerald-200 shadow-xs">
            <p className="text-[11px] font-bold uppercase text-emerald-700">Bit Byte Net Margin</p>
            <p className="text-2xl font-black text-[#075E54] mt-1">
              +₹{parseFloat(profitSummary.total_profit || '0').toFixed(2)}
            </p>
          </div>
        </div>
      )}

      {/* Wallet Balance Hero Card */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="md:col-span-1 bg-gradient-to-br from-[#075E54] via-[#0B6E5C] to-[#16A765] rounded-2xl p-6 text-white shadow-sm border border-[#16A765]/30 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-100">
                Available Credit Balance
              </span>
              <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center">
                <Wallet className="w-4 h-4 text-[#25D366]" />
              </div>
            </div>
            <h3 className="text-3xl font-black mt-3 tracking-tight">
              ₹{balanceNum.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </h3>
            <p className="text-[11px] text-emerald-100/90 mt-1">
              Currency: {wallet?.currency || 'INR'} • Auto-deducted per message
            </p>
          </div>

          <div className="pt-5 border-t border-white/15 mt-6 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-emerald-50 truncate">
              {wallet?.client_name || user?.client_details?.name || 'Bit Byte Workspace'}
            </span>
            {isSuperAdmin ? (
              <button
                onClick={() => setModalOpen(true)}
                className="px-3 py-1.5 bg-[#25D366] hover:bg-[#1faa53] text-[#064E3B] text-xs font-bold rounded-xl shadow-xs transition-colors shrink-0 cursor-pointer"
              >
                + Add Credit
              </button>
            ) : (
              <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-white/15 text-white shrink-0">
                Admin Top-Up
              </span>
            )}
          </div>
        </div>

        {/* Client Pricing Card / Admin Rate Dropdown Selector */}
        <div className="md:col-span-2 bg-white rounded-2xl p-6 border border-[#DCEFE4] shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
              <h3 className="text-sm font-extrabold text-[#17211D]">
                {isSuperAdmin ? 'Admin Client Rate Settings' : 'Your WhatsApp Messaging Rates (per message)'}
              </h3>
              {isSuperAdmin && rateSavedMsg && (
                <span className="text-[11px] font-bold text-[#075E54] bg-[#E8F9EF] px-2.5 py-0.5 rounded-lg border border-[#CBEAD7]">
                  {rateSavedMsg}
                </span>
              )}
            </div>
            <p className="text-xs text-[#718078] mb-4">
              {isSuperAdmin
                ? 'Select default client selling rate per message. Changes apply immediately to all clients using default pricing.'
                : 'Credits deducted from your balance per delivered WhatsApp Cloud API message.'}
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3.5 bg-[#F5FBF7] rounded-xl border border-[#DCEFE4]">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#075E54] uppercase">
                  <span className="w-2 h-2 rounded-full bg-[#16A765]" />
                  <span>Marketing</span>
                </span>
                {isSuperAdmin ? (
                  <select
                    disabled={savingRates}
                    value={defaultRates.MARKETING}
                    onChange={(e) => handleDefaultRateChange('MARKETING', e.target.value)}
                    className="w-full mt-1.5 px-2.5 py-1.5 bg-white border border-[#CBEAD7] rounded-lg text-sm font-bold text-[#17211D] focus:outline-none focus:border-[#16A765] cursor-pointer"
                  >
                    <option value="0.90">₹0.90</option>
                    <option value="1.00">₹1.00 (Default)</option>
                    <option value="1.15">₹1.15</option>
                  </select>
                ) : (
                  <p className="text-lg font-black text-[#17211D] mt-1.5">₹{parseFloat(rates.MARKETING).toFixed(2)}</p>
                )}
                <p className="text-[10px] text-[#718078] mt-1">Promotional campaigns</p>
              </div>
              <div className="p-3.5 bg-[#F5FBF7] rounded-xl border border-[#DCEFE4]">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-sky-700 uppercase">
                  <span className="w-2 h-2 rounded-full bg-sky-400" />
                  <span>Utility</span>
                </span>
                {isSuperAdmin ? (
                  <select
                    disabled={savingRates}
                    value={defaultRates.UTILITY}
                    onChange={(e) => handleDefaultRateChange('UTILITY', e.target.value)}
                    className="w-full mt-1.5 px-2.5 py-1.5 bg-white border border-sky-200 rounded-lg text-sm font-bold text-[#17211D] focus:outline-none focus:border-sky-600 cursor-pointer"
                  >
                    <option value="0.16">₹0.16</option>
                    <option value="0.25">₹0.25 (Default)</option>
                    <option value="0.30">₹0.30</option>
                  </select>
                ) : (
                  <p className="text-lg font-black text-[#17211D] mt-1.5">₹{parseFloat(rates.UTILITY).toFixed(2)}</p>
                )}
                <p className="text-[10px] text-[#718078] mt-1">Orders &amp; alerts</p>
              </div>
              <div className="p-3.5 bg-[#F5FBF7] rounded-xl border border-[#DCEFE4]">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-amber-700 uppercase">
                  <span className="w-2 h-2 rounded-full bg-amber-400" />
                  <span>Auth / OTP</span>
                </span>
                {isSuperAdmin ? (
                  <select
                    disabled={savingRates}
                    value={defaultRates.AUTHENTICATION}
                    onChange={(e) => handleDefaultRateChange('AUTHENTICATION', e.target.value)}
                    className="w-full mt-1.5 px-2.5 py-1.5 bg-white border border-amber-200 rounded-lg text-sm font-bold text-[#17211D] focus:outline-none focus:border-amber-600 cursor-pointer"
                  >
                    <option value="0.16">₹0.16</option>
                    <option value="0.25">₹0.25 (Default)</option>
                    <option value="0.30">₹0.30</option>
                  </select>
                ) : (
                  <p className="text-lg font-black text-[#17211D] mt-1.5">₹{parseFloat(rates.AUTHENTICATION).toFixed(2)}</p>
                )}
                <p className="text-[10px] text-[#718078] mt-1">OTP verification</p>
              </div>
              <div className="p-3.5 bg-[#F5FBF7] rounded-xl border border-[#DCEFE4]">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-purple-700 uppercase">
                  <span className="w-2 h-2 rounded-full bg-purple-400" />
                  <span>Service</span>
                </span>
                {isSuperAdmin ? (
                  <select
                    disabled={savingRates}
                    value={defaultRates.SERVICE}
                    onChange={(e) => handleDefaultRateChange('SERVICE', e.target.value)}
                    className="w-full mt-1.5 px-2.5 py-1.5 bg-white border border-purple-200 rounded-lg text-sm font-bold text-[#17211D] focus:outline-none focus:border-purple-600 cursor-pointer"
                  >
                    <option value="0.46">₹0.46</option>
                    <option value="0.50">₹0.50 (Default)</option>
                    <option value="0.60">₹0.60</option>
                  </select>
                ) : (
                  <p className="text-lg font-black text-[#17211D] mt-1.5">₹{parseFloat(rates.SERVICE).toFixed(2)}</p>
                )}
                <p className="text-[10px] text-[#718078] mt-1">Live chat &amp; support</p>
              </div>
            </div>
          </div>

          {!isSuperAdmin && (
            <div className="mt-4 p-3 rounded-xl bg-[#E8F9EF]/70 border border-[#CBEAD7] text-[11px] text-[#075E54] flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong>Need to add credits?</strong> Contact Bit Byte Technologies Admin after payment to top up your account instantly.
              </span>
              <span className="font-mono font-bold text-[#075E54]">+91 99444 95366 • senthil.bitbyte@gmail.com</span>
            </div>
          )}
        </div>
      </div>

      {/* Granular Usage Records Breakdown */}
      <div className="bg-white rounded-2xl p-6 border border-[#DCEFE4] shadow-xs">
        <h3 className="text-sm font-extrabold text-[#17211D] mb-1">
          {isSuperAdmin ? 'Admin Dual-Cost Usage Audit (Client vs Meta)' : 'Message Usage Audit'}
        </h3>
        <p className="text-xs text-[#718078] mb-4">
          {isSuperAdmin
            ? 'Tracks real Meta charges versus client selling price and Bit Byte profit per message.'
            : 'Per-message credit deductions across your Marketing, Utility, Auth, and Service activity.'}
        </p>

        {usageRecords.length === 0 ? (
          <p className="text-xs text-[#718078] py-6 text-center rounded-xl bg-[#F5FBF7] border border-dashed border-[#DCEFE4]">
            No message usage records recorded yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F5FBF7] border-b border-[#DCEFE4] text-[#17211D] font-bold">
                <tr>
                  <th className="py-3 px-4">Date</th>
                  {isSuperAdmin && <th className="py-3 px-4">Client</th>}
                  <th className="py-3 px-4">Category</th>
                  {isSuperAdmin && <th className="py-3 px-4">Meta Cost (Real)</th>}
                  {isSuperAdmin && <th className="py-3 px-4">Bit Byte Profit</th>}
                  <th className="py-3 px-4 text-right">Amount Charged</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8F9EF]">
                {usageRecords.slice(0, 15).map((r) => (
                  <tr key={r.id} className="hover:bg-[#F5FBF7] transition-colors">
                    <td className="py-2.5 px-4 text-[#718078]">{new Date(r.created_at).toLocaleString('en-IN')}</td>
                    {isSuperAdmin && <td className="py-2.5 px-4 font-semibold text-[#17211D]">{r.client_name || `#${r.client}`}</td>}
                    <td className="py-2.5 px-4 font-semibold text-[#17211D]">{r.category}</td>
                    {isSuperAdmin && <td className="py-2.5 px-4 text-amber-700 font-semibold">₹{parseFloat(String(r.meta_cost || 0)).toFixed(2)}</td>}
                    {isSuperAdmin && <td className="py-2.5 px-4 text-[#16A765] font-bold">+₹{parseFloat(String(r.platform_fee || 0)).toFixed(2)}</td>}
                    <td className="py-2.5 px-4 text-right font-extrabold text-[#17211D]">
                      ₹{parseFloat(String(r.total_cost)).toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Recent Transactions List */}
      <div className="bg-white rounded-2xl border border-[#DCEFE4] shadow-xs overflow-hidden">
        <div className="p-4 border-b border-[#DCEFE4] bg-[#F5FBF7]/60 flex items-center justify-between">
          <h3 className="text-sm font-extrabold text-[#17211D]">Transaction Ledger</h3>
          <span className="text-xs font-bold text-[#718078]">Total: {transactions.length}</span>
        </div>

        {loading ? (
          <TableSkeleton rows={5} cols={6} />
        ) : transactions.length === 0 ? (
          <EmptyState
            title="No transactions yet."
            description={
              isSuperAdmin
                ? 'Credit a client wallet above to record their opening balance and track message deductions.'
                : 'Your wallet history will display Admin credit top-ups and message charges here.'
            }
            actionLabel={isSuperAdmin ? 'Add Credit to Client' : undefined}
            onAction={isSuperAdmin ? () => setModalOpen(true) : undefined}
          />
        ) : (
          <>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F5FBF7] border-b border-[#DCEFE4] text-[#17211D] font-bold">
                <tr>
                  <th className="py-3 px-4">Transaction Details</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4">Reference ID</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8F9EF] text-[#17211D]">
                {visibleTransactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-[#F5FBF7] transition-colors">
                    <td className="py-3 px-4 font-semibold text-gray-900">
                      {tx.description}
                    </td>
                    <td className="py-3 px-4">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold ${
                        tx.transaction_type === 'CREDIT' ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-700'
                      }`}>
                        {tx.transaction_type}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-gray-600 font-mono text-[11px]">
                      {tx.category}
                    </td>
                    <td className="py-3 px-4 text-gray-400 font-mono text-[11px]">
                      {tx.reference_id || '—'}
                    </td>
                    <td className="py-3 px-4 text-gray-500">
                      {new Date(tx.created_at).toLocaleString()}
                    </td>
                    <td className={`py-3 px-4 text-right font-bold ${
                      tx.transaction_type === 'CREDIT' ? 'text-emerald-600' : 'text-gray-900'
                    }`}>
                      {tx.transaction_type === 'CREDIT' ? '+' : '-'}₹{parseFloat(tx.amount).toFixed(2)}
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

      {/* Admin-Only Credit Top-Up Modal */}
      {isSuperAdmin && (
        <Modal
          isOpen={modalOpen}
          onClose={() => setModalOpen(false)}
          title="Add Credits to Client Wallet (Admin Only)"
        >
          <form onSubmit={handleRecharge} className="space-y-4 text-xs">
            {formError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-100 text-rose-700">
                {formError}
              </div>
            )}

            {!activeTenantId && allWallets.length > 0 && (
              <div>
                <label className="block font-semibold text-gray-700 uppercase tracking-wider mb-1">Select Client *</label>
                <select
                  value={selectedClientId}
                  onChange={(e) => setSelectedClientId(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:border-emerald-500 bg-white font-semibold"
                >
                  {allWallets.map((w) => (
                    <option key={w.id} value={String(w.client)}>
                      {w.client_name} (Balance: ₹{parseFloat(String(w.balance || 0)).toFixed(2)})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block font-semibold text-gray-700 uppercase tracking-wider mb-1">Credit Amount (INR) *</label>
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-gray-400 font-bold">₹</span>
                <input
                  type="number"
                  min="1"
                  step="any"
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full pl-8 pr-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:border-emerald-500 font-bold text-gray-900"
                />
              </div>
            </div>

            <div className="flex space-x-2">
              {['500', '1000', '2500', '5000'].map((amt) => (
                <button
                  type="button"
                  key={amt}
                  onClick={() => setAmount(amt)}
                  className={`flex-1 py-1.5 border rounded-lg font-semibold transition-colors ${
                    amount === amt ? 'bg-emerald-50 border-emerald-500 text-[#075E54]' : 'border-gray-200 hover:bg-gray-50'
                  }`}
                >
                  +₹{amt}
                </button>
              ))}
            </div>

            <div>
              <label className="block font-semibold text-gray-700 uppercase tracking-wider mb-1">
                GST % (Optional)
              </label>
              <div className="flex items-center gap-2">
                <select
                  value={['0', '5', '12', '18'].includes(gstPercentage) ? gstPercentage : 'custom'}
                  onChange={(e) => {
                    if (e.target.value !== 'custom') setGstPercentage(e.target.value);
                  }}
                  className="flex-1 px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:border-emerald-500 bg-white font-semibold"
                >
                  <option value="0">0% (No GST)</option>
                  <option value="5">5% GST</option>
                  <option value="12">12% GST</option>
                  <option value="18">18% GST</option>
                  <option value="custom">Custom %</option>
                </select>
                <div className="relative w-24">
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    value={gstPercentage}
                    onChange={(e) => setGstPercentage(e.target.value)}
                    className="w-full pl-2.5 pr-6 py-2 border border-gray-200 rounded-xl focus:outline-none focus:border-emerald-500 font-bold text-right"
                  />
                  <span className="absolute right-2.5 top-2 text-gray-400 font-bold">%</span>
                </div>
              </div>
              {(parseFloat(gstPercentage || '0') || 0) > 0 && (
                <p className="text-[11px] text-emerald-800 font-semibold mt-1.5 bg-emerald-50 px-2.5 py-1.5 rounded-lg border border-emerald-200">
                  Credit: ₹{(parseFloat(amount || '0') || 0).toFixed(2)} + {gstPercentage}% GST: ₹
                  {(((parseFloat(amount || '0') || 0) * (parseFloat(gstPercentage || '0') || 0)) / 100).toFixed(2)} = Total: ₹
                  {((parseFloat(amount || '0') || 0) * (1 + (parseFloat(gstPercentage || '0') || 0) / 100)).toFixed(2)}
                </p>
              )}
            </div>

            <div>
              <label className="block font-semibold text-gray-700 uppercase tracking-wider mb-1">Payment Mode Received</label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:border-emerald-500 bg-white"
              >
                <option value="ADMIN_CREDIT">Direct Admin Top-Up</option>
                <option value="UPI">UPI / GPay / PhonePe</option>
                <option value="NEFT_RTGS">Bank Transfer (NEFT / IMPS)</option>
                <option value="CASH">Cash / Invoice Settled</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-gray-700 uppercase tracking-wider mb-1">Reference ID / Note (Optional)</label>
              <input
                type="text"
                placeholder="e.g. UTR-98234871923 or Monthly Plan"
                value={referenceId}
                onChange={(e) => setReferenceId(e.target.value)}
                className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:border-emerald-500 font-mono"
              />
            </div>

            <div>
              <label className="block font-semibold text-gray-700 uppercase tracking-wider mb-1">
                Admin Password (Security Check) *
              </label>
              <div className="relative">
                <Lock className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-2.5" />
                <input
                  type={showAdminPassword ? 'text' : 'password'}
                  required
                  placeholder="Enter your Admin password to confirm"
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  className="w-full pl-8 pr-9 py-2 border border-gray-200 rounded-xl focus:outline-none focus:border-emerald-500 font-semibold"
                />
                <button
                  type="button"
                  onClick={() => setShowAdminPassword(!showAdminPassword)}
                  className="absolute right-2.5 top-2 text-gray-400 hover:text-gray-600"
                >
                  {showAdminPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <div className="pt-3 flex justify-end space-x-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 border border-gray-200 rounded-xl text-gray-600 hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={recharging}
                className="px-4 py-2 bg-[#075E54] hover:bg-[#064E3B] text-white rounded-xl font-semibold shadow-sm disabled:opacity-50"
              >
                {recharging ? 'Crediting...' : `Add ₹${amount} Credits`}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};
