import React, { useState, useEffect } from 'react';
import {
  Plus,
  Search,
  Filter,
  CheckCircle,
  CheckCircle2,
  XCircle,
  Edit2,
  Smartphone,
  User,
  Users,
  Wallet,
  Lock,
  Eye,
  EyeOff,
  Trash2,
  AlertTriangle,
} from 'lucide-react';
import { api } from '../../services/api';
import { Client } from '../../types';
import { Badge } from '../../components/Badge';
import { Modal } from '../../components/Modal';
import { EmptyState } from '../../components/EmptyState';
import { TableSkeleton, useInfiniteScroll, InfiniteScrollFooter } from '../../components/Skeleton';

export const ClientsView: React.FC = () => {
  const [clients, setClients] = useState<Client[]>([]);
  const [loading, setLoading] = useState(true);
  const { visibleCount, hasMore, loadingMore, sentinelRef } = useInfiniteScroll(clients.length, 20, 20);
  const visibleClients = clients.slice(0, visibleCount);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<Client | null>(null);
  const [deletingClient, setDeletingClient] = useState<Client | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Form State (matches self-registration flow for direct client onboarding)
  const [name, setName] = useState('');
  const [fullName, setFullName] = useState('');
  const [companyEmail, setCompanyEmail] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [address, setAddress] = useState('');
  const [website, setWebsite] = useState('');
  const [notes, setNotes] = useState('');
  const [marketingRate, setMarketingRate] = useState('');
  const [utilityRate, setUtilityRate] = useState('');
  const [serviceRate, setServiceRate] = useState('');
  const [authRate, setAuthRate] = useState('');
  const [formLoading, setFormLoading] = useState(false);
  const [formError, setFormError] = useState('');

  // Quick Wallet Top-Up State
  const [rechargeClient, setRechargeClient] = useState<Client | null>(null);
  const [rechargeAmount, setRechargeAmount] = useState('500');
  const [rechargeGst, setRechargeGst] = useState('0');
  const [rechargeRef, setRechargeRef] = useState('');
  const [rechargePassword, setRechargePassword] = useState('');
  const [showRechargePassword, setShowRechargePassword] = useState(false);
  const [recharging, setRecharging] = useState(false);
  const [rechargeError, setRechargeError] = useState('');

  const loadClients = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search) params.append('search', search);
      if (statusFilter) params.append('status', statusFilter);
      const res = await api.getClients(params.toString());
      setClients(res.results || []);
    } catch {
      setClients([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadClients();
  }, [search, statusFilter]);

  useEffect(() => {
    if (sessionStorage.getItem('bitbyte_open_create_client') === '1') {
      sessionStorage.removeItem('bitbyte_open_create_client');
      handleOpenModal();
    }
  }, []);

  const handleConfirmDeleteClient = async () => {
    if (!deletingClient) return;
    setDeleteError('');
    setDeleteLoading(true);
    try {
      await api.deleteClient(deletingClient.id);
      const deletedName = deletingClient.name;
      setDeletingClient(null);
      setSuccessMsg(`Client "${deletedName}" permanently deleted from database.`);
      setTimeout(() => setSuccessMsg(''), 5000);
      loadClients();
      window.dispatchEvent(new Event('bitbyte-clients-updated'));
    } catch (err: any) {
      setDeleteError(err.message || 'Failed to delete client.');
    } finally {
      setDeleteLoading(false);
    }
  };

  const handleQuickRecharge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rechargeClient) return;
    const amt = parseFloat(rechargeAmount);
    if (!amt || amt <= 0) {
      setRechargeError('Enter a valid amount greater than 0.');
      return;
    }
    if (!rechargePassword.trim()) {
      setRechargeError('Please enter your Admin password to confirm credit transfer.');
      return;
    }
    setRechargeError('');
    setRecharging(true);
    try {
      await api.rechargeWallet({
        client_id: rechargeClient.id,
        amount: amt,
        gst_percentage: parseFloat(rechargeGst || '0') || 0,
        payment_method: 'ADMIN_CREDIT',
        reference_id: rechargeRef.trim() || undefined,
        admin_password: rechargePassword,
      });
      setSuccessMsg(`Added ₹${amt.toFixed(2)} to "${rechargeClient.name}" wallet.`);
      setRechargeClient(null);
      setRechargePassword('');
      loadClients();
      window.dispatchEvent(new Event('bitbyte-wallet-updated'));
    } catch (err: any) {
      setRechargeError(err.message || 'Failed to recharge client wallet.');
    } finally {
      setRecharging(false);
    }
  };

  const handleOpenModal = (client?: Client) => {
    setFormError('');
    setShowPassword(false);
    setShowConfirmPassword(false);
    if (client) {
      setEditingClient(client);
      setName(client.name);
      setFullName('');
      setCompanyEmail(client.company_email);
      setPhoneNumber(client.phone_number || '');
      setPassword('');
      setConfirmPassword('');
      setAddress(client.address || '');
      setWebsite(client.website || '');
      setNotes(client.notes || '');
      setMarketingRate(client.marketing_rate ? parseFloat(String(client.marketing_rate)).toFixed(2) : '');
      setUtilityRate(client.utility_rate ? parseFloat(String(client.utility_rate)).toFixed(2) : '');
      setServiceRate(client.service_rate ? parseFloat(String(client.service_rate)).toFixed(2) : '');
      setAuthRate(client.authentication_rate ? parseFloat(String(client.authentication_rate)).toFixed(2) : '');
    } else {
      setEditingClient(null);
      setName('');
      setFullName('');
      setCompanyEmail('');
      setPhoneNumber('');
      setPassword('');
      setConfirmPassword('');
      setAddress('');
      setWebsite('');
      setNotes('');
      setMarketingRate('');
      setUtilityRate('');
      setServiceRate('');
      setAuthRate('');
    }
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (!editingClient) {
      if (password.length < 6) {
        setFormError('Password must be at least 6 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setFormError('Passwords do not match. Please ensure both passwords match.');
        return;
      }
    }

    setFormLoading(true);

    try {
      const payload: Record<string, any> = {
        name: name.trim(),
        company_email: companyEmail.trim().toLowerCase(),
        phone_number: phoneNumber.trim(),
        address: address.trim(),
        website: website.trim(),
        notes: notes.trim(),
        marketing_rate: marketingRate.trim() ? parseFloat(marketingRate) : null,
        utility_rate: utilityRate.trim() ? parseFloat(utilityRate) : null,
        service_rate: serviceRate.trim() ? parseFloat(serviceRate) : null,
        authentication_rate: authRate.trim() ? parseFloat(authRate) : null,
      };

      if (editingClient) {
        await api.updateClient(editingClient.id, payload);
        setSuccessMsg(`Client "${payload.name}" updated successfully.`);
      } else {
        payload.full_name = fullName.trim() || name.trim();
        payload.password = password;
        await api.createClient(payload);
        setSuccessMsg(`Client "${payload.name}" created with login access (${payload.company_email}).`);
      }
      setModalOpen(false);
      loadClients();
      window.dispatchEvent(new Event('bitbyte-clients-updated'));
    } catch (err: any) {
      setFormError(err.message || 'Failed to save client details.');
    } finally {
      setFormLoading(false);
    }
  };

  const handleToggleStatus = async (id: number) => {
    try {
      await api.toggleClientStatus(id);
      loadClients();
    } catch (err: any) {
      alert(err.message || 'Failed to update client status');
    }
  };

  return (
    <div className="space-y-6">
      {/* View Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-gray-900 tracking-tight">Client Management</h2>
          <p className="text-xs text-gray-500 mt-0.5">
            Manage multi-tenant business organizations, isolate tenant resources, and monitor accounts.
          </p>
        </div>
        <button
          onClick={() => handleOpenModal()}
          className="inline-flex items-center px-4 py-2 text-xs font-semibold text-white bg-[#075E54] hover:bg-[#064E3B] rounded-xl shadow-sm transition-colors"
        >
          <Plus className="w-4 h-4 mr-1.5" />
          Add New Client
        </button>
      </div>

      {successMsg && (
        <div className="flex items-center justify-between p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{successMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessMsg('')}
            className="text-emerald-700 hover:text-emerald-900 px-1.5"
          >
            ✕
          </button>
        </div>
      )}

      {/* Filters & Search */}
      <div className="bg-white rounded-2xl p-4 border border-gray-100 shadow-card flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
          <input
            type="text"
            placeholder="Search by client name, email, or phone..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 text-xs border border-gray-200 rounded-xl focus:outline-none focus:border-emerald-500"
          />
        </div>
        <div className="flex items-center space-x-2 w-full sm:w-auto">
          <Filter className="w-4 h-4 text-gray-400" />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="text-xs border border-gray-200 rounded-xl py-1.5 px-3 focus:outline-none focus:border-emerald-500 bg-white"
          >
            <option value="">All Statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
            <option value="SUSPENDED">Suspended</option>
          </select>
        </div>
      </div>

      {/* Clients Table */}
      <div className="bg-white rounded-2xl border border-[#DCEFE4] shadow-xs overflow-hidden">
        {loading ? (
          <TableSkeleton rows={6} cols={7} />
        ) : clients.length === 0 ? (
          <EmptyState
            title="No clients found."
            description="You have not onboarded any client businesses yet. Add your first tenant to start managing WhatsApp accounts."
            actionLabel="Add Client"
            onAction={() => handleOpenModal()}
          />
        ) : (
          <>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F5FBF7] border-b border-[#DCEFE4] text-[#17211D] uppercase tracking-wider font-bold text-[11px]">
                <tr>
                  <th className="py-3.5 px-5">Business / Client Name</th>
                  <th className="py-3.5 px-5">Contact Info</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-4 text-center">Accounts</th>
                  <th className="py-3.5 px-4">Wallet Balance</th>
                  <th className="py-3.5 px-4">Registered</th>
                  <th className="py-3.5 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8F9EF] text-[#17211D]">
                {visibleClients.map((c) => (
                  <tr key={c.id} className="hover:bg-[#F5FBF7] transition-colors">
                    <td className="py-4 px-5">
                      <div className="font-bold text-[13px] text-[#17211D] leading-snug">{c.name}</div>
                      <div className="flex flex-wrap items-center gap-2 mt-1.5">
                        <span className="text-[10px] text-[#718078] font-mono bg-[#F5FBF7] border border-[#DCEFE4] px-1.5 py-0.5 rounded whitespace-nowrap">
                          ID #{c.id}
                        </span>
                        {c.effective_rates && (
                          <span className="text-[10px] text-[#075E54] font-semibold bg-[#E8F9EF] border border-[#CBEAD7] px-2 py-0.5 rounded whitespace-nowrap">
                            M: ₹{c.effective_rates.MARKETING} · U: ₹{c.effective_rates.UTILITY} · S: ₹{c.effective_rates.SERVICE}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-4 px-5">
                      <div className="font-medium text-[#17211D] whitespace-nowrap">{c.company_email}</div>
                      {c.phone_number && (
                        <div className="text-[11px] text-[#718078] font-mono mt-0.5 whitespace-nowrap">
                          {c.phone_number}
                        </div>
                      )}
                    </td>
                    <td className="py-4 px-4 whitespace-nowrap">
                      <Badge status={c.status} />
                    </td>
                    <td className="py-4 px-4 text-center whitespace-nowrap">
                      <div className="inline-flex items-center justify-center gap-1.5 font-bold text-[#17211D] bg-[#F5FBF7] border border-[#DCEFE4] px-2.5 py-1 rounded-lg">
                        <Smartphone className="w-3.5 h-3.5 text-[#16A765]" />
                        <span>{c.accounts_count ?? 0}</span>
                      </div>
                    </td>
                    <td className="py-4 px-4 font-extrabold text-[#17211D] whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <span>₹{parseFloat(String(c.wallet_balance || 0)).toFixed(2)}</span>
                        <button
                          type="button"
                          onClick={() => {
                            setRechargeClient(c);
                            setRechargeAmount('500');
                            setRechargeGst('0');
                            setRechargeRef('');
                            setRechargePassword('');
                            setShowRechargePassword(false);
                            setRechargeError('');
                          }}
                          className="inline-flex items-center gap-0.5 px-2 py-0.5 text-[10px] font-bold text-[#075E54] bg-[#E8F9EF] hover:bg-[#d7f4e4] border border-[#CBEAD7] rounded-md transition-colors cursor-pointer"
                          title="Quick wallet top-up"
                        >
                          <Wallet className="w-2.5 h-2.5" />
                          <span>+₹</span>
                        </button>
                      </div>
                    </td>
                    <td className="py-4 px-4 text-[#718078] whitespace-nowrap">
                      {new Date(c.created_at).toLocaleDateString('en-IN')}
                    </td>
                    <td className="py-4 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => handleOpenModal(c)}
                          className="p-1.5 text-[#718078] hover:text-[#075E54] hover:bg-[#E8F9EF] rounded-lg transition-colors cursor-pointer"
                          title="Edit Client"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleToggleStatus(c.id)}
                          className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                            c.status === 'ACTIVE'
                              ? 'text-[#718078] hover:text-amber-600 hover:bg-amber-50'
                              : 'text-[#718078] hover:text-[#16A765] hover:bg-[#E8F9EF]'
                          }`}
                          title={c.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                        >
                          {c.status === 'ACTIVE' ? <XCircle className="w-4 h-4" /> : <CheckCircle className="w-4 h-4" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteError('');
                            setDeletingClient(c);
                          }}
                          className="p-1.5 text-[#718078] hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                          title="Delete Client Permanently"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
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
            shownCount={visibleClients.length}
            totalCount={clients.length}
          />
          </>
        )}
      </div>

      {/* Add / Edit Client Modal */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingClient ? `Edit Client: ${editingClient.name}` : 'Create & Register New Client'}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSave} className="space-y-3 text-xs">
          {formError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-100 text-rose-700 font-medium">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-gray-700 uppercase tracking-wider mb-1">
                Business / Company Name *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Acme Retail Stores"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:border-emerald-500"
              />
            </div>

            {!editingClient && (
              <div>
                <label className="block font-semibold text-gray-700 uppercase tracking-wider mb-1">
                  Client Full Name *
                </label>
                <div className="relative">
                  <User className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    required
                    placeholder="e.g. John Doe"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full pl-8 pr-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-gray-700 uppercase tracking-wider mb-1">
                {editingClient ? 'Company Email *' : 'Login / Company Email *'}
              </label>
              <input
                type="email"
                required
                placeholder="admin@company.com"
                value={companyEmail}
                onChange={(e) => setCompanyEmail(e.target.value)}
                className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block font-semibold text-gray-700 uppercase tracking-wider mb-1">
                {editingClient ? 'Business Phone Number' : 'Phone Number *'}
              </label>
              <input
                type="tel"
                required={!editingClient}
                placeholder="+91 98765 43210"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          {!editingClient && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-emerald-50/50 border border-emerald-100">
              <div>
                <label className="block font-semibold text-gray-700 uppercase tracking-wider mb-1">
                  Login Password *
                </label>
                <div className="relative">
                  <Lock className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-2.5" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    placeholder="Min 6 characters"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full pl-8 pr-8 py-2 bg-white border border-gray-200 rounded-xl focus:outline-none focus:border-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-2.5 top-2 text-gray-400 hover:text-gray-600"
                  >
                    {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-gray-700 uppercase tracking-wider mb-1">
                  Confirm Password *
                </label>
                <div className="relative">
                  <Lock className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-2.5" />
                  <input
                    type={showConfirmPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    placeholder="Repeat password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full pl-8 pr-8 py-2 bg-white border border-gray-200 rounded-xl focus:outline-none focus:border-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    className="absolute right-2.5 top-2 text-gray-400 hover:text-gray-600"
                  >
                    {showConfirmPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-gray-700 uppercase tracking-wider mb-1">Office Address (Optional)</label>
              <input
                type="text"
                placeholder="City / office address..."
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block font-semibold text-gray-700 uppercase tracking-wider mb-1">Website URL (Optional)</label>
              <input
                type="url"
                placeholder="https://company.com"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          {/* Per-Client Message Selling Rates (Dropdown Selection) */}
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
            <div>
              <p className="font-bold text-gray-800 uppercase tracking-wider text-[11px]">
                Client Message Rates ₹ (Dropdown)
              </p>
              <p className="text-[10px] text-gray-500">
                Choose a specific rate for this client or keep Admin Default (Marketing ₹1.00, Utility ₹0.25, Service ₹0.50).
              </p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-1">Marketing ₹</label>
                <select
                  value={marketingRate}
                  onChange={(e) => setMarketingRate(e.target.value)}
                  className="w-full px-2 py-1.5 bg-white border border-gray-200 rounded-lg text-xs font-bold cursor-pointer"
                >
                  <option value="">Admin Default</option>
                  <option value="0.90">₹0.90</option>
                  <option value="1.00">₹1.00</option>
                  <option value="1.15">₹1.15</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-1">Utility ₹</label>
                <select
                  value={utilityRate}
                  onChange={(e) => setUtilityRate(e.target.value)}
                  className="w-full px-2 py-1.5 bg-white border border-gray-200 rounded-lg text-xs font-bold cursor-pointer"
                >
                  <option value="">Admin Default</option>
                  <option value="0.16">₹0.16</option>
                  <option value="0.25">₹0.25</option>
                  <option value="0.30">₹0.30</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-1">Service ₹</label>
                <select
                  value={serviceRate}
                  onChange={(e) => setServiceRate(e.target.value)}
                  className="w-full px-2 py-1.5 bg-white border border-gray-200 rounded-lg text-xs font-bold cursor-pointer"
                >
                  <option value="">Admin Default</option>
                  <option value="0.46">₹0.46</option>
                  <option value="0.50">₹0.50</option>
                  <option value="0.60">₹0.60</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-1">Auth / OTP ₹</label>
                <select
                  value={authRate}
                  onChange={(e) => setAuthRate(e.target.value)}
                  className="w-full px-2 py-1.5 bg-white border border-gray-200 rounded-lg text-xs font-bold cursor-pointer"
                >
                  <option value="">Admin Default</option>
                  <option value="0.16">₹0.16</option>
                  <option value="0.25">₹0.25</option>
                  <option value="0.30">₹0.30</option>
                </select>
              </div>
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
              disabled={formLoading}
              className="px-4 py-2 bg-[#075E54] hover:bg-[#064E3B] text-white rounded-xl font-semibold shadow-sm disabled:opacity-50"
            >
              {formLoading ? 'Saving...' : editingClient ? 'Update Client' : 'Create Client'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Quick Wallet Top-Up Modal */}
      <Modal
        isOpen={Boolean(rechargeClient)}
        onClose={() => setRechargeClient(null)}
        title={`Quick Wallet Recharge: ${rechargeClient?.name || ''}`}
      >
        <form onSubmit={handleQuickRecharge} className="space-y-4 text-xs">
          {rechargeError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-100 text-rose-700 font-medium">
              {rechargeError}
            </div>
          )}
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-100 flex items-center justify-between">
            <span className="text-emerald-900 font-semibold">Current Wallet Balance</span>
            <span className="font-black text-emerald-800 text-sm">
              ₹{parseFloat(String(rechargeClient?.wallet_balance || 0)).toFixed(2)}
            </span>
          </div>
          <div>
            <label className="block font-semibold text-gray-700 uppercase tracking-wider mb-1">
              Amount to Add (INR ₹) *
            </label>
            <input
              type="number"
              min={1}
              step="any"
              required
              value={rechargeAmount}
              onChange={(e) => setRechargeAmount(e.target.value)}
              className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:border-emerald-500 font-bold"
            />
            <div className="flex items-center gap-2 mt-2">
              {['250', '500', '1000', '2500'].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setRechargeAmount(preset)}
                  className="px-2.5 py-1 rounded-lg bg-gray-50 hover:bg-emerald-50 border border-gray-200 text-[11px] font-semibold text-gray-700"
                >
                  +₹{preset}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="block font-semibold text-gray-700 uppercase tracking-wider mb-1">
              GST % (Optional)
            </label>
            <div className="flex items-center gap-2">
              <select
                value={['0', '5', '12', '18'].includes(rechargeGst) ? rechargeGst : 'custom'}
                onChange={(e) => {
                  if (e.target.value !== 'custom') setRechargeGst(e.target.value);
                }}
                className="flex-1 px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:border-emerald-500 bg-white font-semibold"
              >
                <option value="0">0% (No GST)</option>
                <option value="5">5% GST</option>
                <option value="12">12% GST</option>
                <option value="18">18% GST</option>
                <option value="custom">Custom %</option>
              </select>
              <div className="relative w-20">
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.5"
                  value={rechargeGst}
                  onChange={(e) => setRechargeGst(e.target.value)}
                  className="w-full pl-2 pr-5 py-2 border border-gray-200 rounded-xl focus:outline-none focus:border-emerald-500 font-bold text-right"
                />
                <span className="absolute right-2 top-2 text-gray-400 font-bold">%</span>
              </div>
            </div>
            {(parseFloat(rechargeGst || '0') || 0) > 0 && (
              <p className="text-[11px] text-emerald-800 font-semibold mt-1.5 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200">
                Credit ₹{(parseFloat(rechargeAmount || '0') || 0).toFixed(2)} + {rechargeGst}% GST = ₹
                {((parseFloat(rechargeAmount || '0') || 0) * (1 + (parseFloat(rechargeGst || '0') || 0) / 100)).toFixed(2)}
              </p>
            )}
          </div>
          <div>
            <label className="block font-semibold text-gray-700 uppercase tracking-wider mb-1">
              Reference / Note (Optional)
            </label>
            <input
              type="text"
              placeholder="e.g. UPI Ref #123456 or Admin Credit"
              value={rechargeRef}
              onChange={(e) => setRechargeRef(e.target.value)}
              className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:border-emerald-500"
            />
          </div>
          <div>
            <label className="block font-semibold text-gray-700 uppercase tracking-wider mb-1">
              Admin Password (Security Check) *
            </label>
            <div className="relative">
              <Lock className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-2.5" />
              <input
                type={showRechargePassword ? 'text' : 'password'}
                required
                placeholder="Enter your Admin password to confirm"
                value={rechargePassword}
                onChange={(e) => setRechargePassword(e.target.value)}
                className="w-full pl-8 pr-9 py-2 border border-gray-200 rounded-xl focus:outline-none focus:border-emerald-500 font-semibold"
              />
              <button
                type="button"
                onClick={() => setShowRechargePassword(!showRechargePassword)}
                className="absolute right-2.5 top-2 text-gray-400 hover:text-gray-600"
              >
                {showRechargePassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
          <div className="pt-2 flex justify-end space-x-2">
            <button
              type="button"
              onClick={() => setRechargeClient(null)}
              className="px-4 py-2 border border-gray-200 rounded-xl text-gray-600 hover:bg-gray-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={recharging}
              className="px-4 py-2 bg-[#075E54] hover:bg-[#064E3B] text-white rounded-xl font-semibold shadow-sm disabled:opacity-50"
            >
              {recharging ? 'Adding...' : `Add ₹${rechargeAmount || 0}`}
            </button>
          </div>
        </form>
      </Modal>

      {/* Confirm Delete Client Modal */}
      <Modal
        isOpen={Boolean(deletingClient)}
        onClose={() => !deleteLoading && setDeletingClient(null)}
        title="Delete Client Permanently"
      >
        <div className="space-y-4 text-xs">
          <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 flex items-start space-x-3 text-rose-900">
            <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-sm text-rose-950">
                Delete {deletingClient?.name}?
              </p>
              <p className="mt-1 text-rose-800">
                This will permanently remove <strong>{deletingClient?.name}</strong>, their login accounts, wallet, contacts, and campaign records from the database. This action cannot be undone.
              </p>
            </div>
          </div>

          {deleteError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold">
              {deleteError}
            </div>
          )}

          <div className="flex justify-end space-x-2 pt-1">
            <button
              type="button"
              disabled={deleteLoading}
              onClick={() => setDeletingClient(null)}
              className="px-4 py-2 border border-gray-200 rounded-xl text-gray-700 hover:bg-gray-50 font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={deleteLoading}
              onClick={handleConfirmDeleteClient}
              className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold disabled:opacity-50 cursor-pointer"
            >
              {deleteLoading ? 'Deleting...' : 'Delete Client'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
