import React, { useState, useEffect } from 'react';
import {
  Users,
  Plus,
  Search,
  Upload,
  Trash2,
  Edit2,
  FileText,
  Phone,
  Mail,
  Tag,
  CheckCircle2,
  UserX,
  Calendar,
} from 'lucide-react';
import { api } from '../../services/api';
import { Contact, Client } from '../../types';
import { Badge } from '../../components/Badge';
import { Modal } from '../../components/Modal';
import { EmptyState } from '../../components/EmptyState';
import { useAuth } from '../../context/AuthContext';
import { TableSkeleton, useInfiniteScroll, InfiniteScrollFooter } from '../../components/Skeleton';

export const ContactsView: React.FC = () => {
  const { user, activeTenantId } = useAuth();
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'OPTED_IN' | 'OPTED_OUT' | 'BLOCKED'>('ALL');
  const [search, setSearch] = useState('');
  const filteredContacts = contacts.filter((c) =>
    statusFilter === 'ALL' ? true : (c.status || '').toUpperCase() === statusFilter
  );
  const { visibleCount, hasMore, loadingMore, sentinelRef } = useInfiniteScroll(filteredContacts.length, 20, 20);
  const visibleContacts = filteredContacts.slice(0, visibleCount);
  const [modalOpen, setModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [editingContact, setEditingContact] = useState<Contact | null>(null);

  // Form State
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [tags, setTags] = useState('');
  const [notes, setNotes] = useState('');
  const [statusVal, setStatusVal] = useState<'OPTED_IN' | 'OPTED_OUT' | 'BLOCKED'>('OPTED_IN');
  const [formLoading, setFormLoading] = useState(false);
  const [formError, setFormError] = useState('');

  // Import State
  const [importJson, setImportJson] = useState(`[
  { "name": "Rajesh Kumar", "phone_number": "+919876543210", "email": "rajesh@example.com" },
  { "name": "Ananya Sharma", "phone_number": "+919876543211", "email": "ananya@example.com" }
]`);
  const [importLoading, setImportLoading] = useState(false);

  const loadContacts = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (activeTenantId) params.append('client_id', activeTenantId);
      if (search) params.append('search', search);
      const res = await api.getContacts(params.toString());
      setContacts(res.results || []);
    } catch {
      setContacts([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadContacts();
  }, [activeTenantId, search]);

  const handleOpenModal = (contact?: Contact) => {
    setFormError('');
    if (contact) {
      setEditingContact(contact);
      setName(contact.name || '');
      setPhone(contact.phone_number);
      setEmail(contact.email || '');
      setTags((contact.tags || []).join(', '));
      setNotes(contact.notes || '');
      setStatusVal(contact.status);
    } else {
      setEditingContact(null);
      setName('');
      setPhone('');
      setEmail('');
      setTags('');
      setNotes('');
      setStatusVal('OPTED_IN');
    }
    setModalOpen(true);
  };

  const handleSaveContact = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setFormLoading(true);

    try {
      const tagList = tags.split(',').map((t) => t.trim()).filter(Boolean);
      const payload: any = {
        name,
        phone_number: phone,
        email,
        tags: tagList,
        notes,
        status: statusVal,
      };

      if (user?.role === 'SUPERADMIN' && activeTenantId) {
        payload.client = parseInt(activeTenantId);
      }

      if (editingContact) {
        await api.patch(`/inbox/contacts/${editingContact.id}/`, payload);
      } else {
        await api.createContact(payload);
      }
      setModalOpen(false);
      loadContacts();
    } catch (err: any) {
      setFormError(err.message || 'Failed to save contact.');
    } finally {
      setFormLoading(false);
    }
  };

  const handleDelete = async (id: number) => {
    if (!confirm('Are you sure you want to delete this contact?')) return;
    try {
      await api.deleteContact(id);
      loadContacts();
    } catch (err: any) {
      alert(err.message || 'Failed to delete contact');
    }
  };

  const handleImport = async (e: React.FormEvent) => {
    e.preventDefault();
    setImportLoading(true);
    try {
      const parsed = JSON.parse(importJson);
      const payload: any = { contacts: parsed };
      if (user?.role === 'SUPERADMIN' && activeTenantId) {
        payload.client_id = parseInt(activeTenantId);
      }
      const res = await api.batchImportContacts(payload);
      alert(res.message);
      setImportModalOpen(false);
      loadContacts();
    } catch (err: any) {
      alert(err.message || 'Invalid JSON format or error importing contacts');
    } finally {
      setImportLoading(false);
    }
  };

  const optedInCount = contacts.filter((c) => c.status === 'OPTED_IN').length;
  const optedOutCount = contacts.filter((c) => c.status === 'OPTED_OUT' || c.status === 'BLOCKED').length;

  return (
    <div className="space-y-5 w-full pb-10">
      {/* Mint-Gradient Page Header */}
      <div className="relative overflow-hidden rounded-2xl border border-[#DCEFE4] bg-gradient-to-r from-[#E8F9EF] via-[#F5FBF7] to-white px-6 py-5 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold rounded-full bg-[#E8F9EF] text-[#075E54] border border-[#CBEAD7]">
            <Users className="w-3.5 h-3.5 text-[#16A765]" />
            <span>Audience Directory</span>
          </span>
          <h2 className="text-2xl font-extrabold text-[#17211D] tracking-tight mt-2">
            Contact Management
          </h2>
          <p className="text-xs text-[#718078] mt-1">
            Organize customer WhatsApp phone numbers and opt-in statuses for your workspace.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => setImportModalOpen(true)}
            className="inline-flex items-center px-3.5 py-2.5 text-xs font-bold text-[#17211D] bg-white border border-[#DCEFE4] hover:bg-[#F5FBF7] rounded-xl shadow-xs transition-colors cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5 mr-1.5 text-[#16A765]" />
            Import Contacts
          </button>
          <button
            onClick={() => handleOpenModal()}
            className="inline-flex items-center px-4 py-2.5 text-xs font-bold text-white bg-[#075E54] hover:bg-[#064E3B] rounded-xl shadow-sm transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4 mr-1.5 text-[#25D366]" />
            Add Contact
          </button>
        </div>
      </div>

      {/* 3 Real Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-[#DCEFE4] shadow-xs flex items-center justify-between">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-[#E8F9EF] text-[#16A765] flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[11px] font-bold text-[#718078]">Total Contacts</p>
              <p className="text-2xl font-black text-[#17211D] mt-0.5">{contacts.length}</p>
            </div>
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-[#DCEFE4] shadow-xs flex items-center justify-between">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-[#E8F9EF] text-[#16A765] flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[11px] font-bold text-[#718078]">Opted In</p>
              <p className="text-2xl font-black text-[#16A765] mt-0.5">{optedInCount}</p>
            </div>
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-[#DCEFE4] shadow-xs flex items-center justify-between">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
              <UserX className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[11px] font-bold text-[#718078]">Opted Out / Blocked</p>
              <p className="text-2xl font-black text-rose-600 mt-0.5">{optedOutCount}</p>
            </div>
          </div>
        </div>
      </div>

      {/* Search & Filter Toolbar */}
      <div className="bg-white rounded-2xl p-3.5 border border-[#DCEFE4] shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#718078] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search by name, phone number, or notes..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-3 py-2 text-xs font-medium text-[#17211D] bg-[#F5FBF7] border border-[#DCEFE4] rounded-xl focus:outline-none focus:border-[#16A765] focus:bg-white transition-colors"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {[
            { id: 'ALL', label: 'All' },
            { id: 'OPTED_IN', label: 'Opted In' },
            { id: 'OPTED_OUT', label: 'Opted Out' },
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
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl border border-[#DCEFE4] shadow-xs overflow-hidden">
        {loading ? (
          <TableSkeleton rows={6} cols={5} />
        ) : filteredContacts.length === 0 ? (
          <EmptyState
            title="No contacts found."
            description="Add customer phone numbers or import a contact list to start sending WhatsApp templates and campaigns."
            actionLabel="Add Contact"
            onAction={() => handleOpenModal()}
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F5FBF7] border-b border-[#DCEFE4] text-[#17211D] font-bold">
                  <tr>
                    <th className="py-3.5 px-5">Customer Name</th>
                    <th className="py-3.5 px-4">WhatsApp Phone Number</th>
                    <th className="py-3.5 px-4">Status</th>
                    <th className="py-3.5 px-4">Created Date</th>
                    <th className="py-3.5 px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8F9EF] text-[#17211D]">
                  {visibleContacts.map((contact) => (
                  <tr key={contact.id} className="hover:bg-[#F5FBF7] transition-colors">
                    <td className="py-3.5 px-5 font-bold text-[#17211D]">
                      <div className="flex items-center gap-3">
                        <span className="w-8 h-8 rounded-full bg-[#E8F9EF] text-[#075E54] border border-[#CBEAD7] flex items-center justify-center font-extrabold text-xs shrink-0 uppercase">
                          {(contact.name || contact.phone_number || 'C').charAt(0)}
                        </span>
                        <span>{contact.name || 'Unnamed Contact'}</span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 font-mono font-bold text-[#075E54]">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F5FBF7] border border-[#DCEFE4]">
                        <Phone className="w-3 h-3 text-[#16A765]" />
                        <span>{contact.phone_number}</span>
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      <Badge status={contact.status} />
                    </td>
                    <td className="py-3.5 px-4 text-[#718078]">
                      <span className="inline-flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-[#16A765]" />
                        <span>{new Date(contact.created_at).toLocaleDateString('en-IN')}</span>
                      </span>
                    </td>
                    <td className="py-3.5 px-5 text-right space-x-1">
                      <button
                        onClick={() => handleOpenModal(contact)}
                        className="p-1.5 text-[#718078] hover:text-[#075E54] hover:bg-[#E8F9EF] rounded-lg transition-colors cursor-pointer"
                        title="Edit Contact"
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => handleDelete(contact.id)}
                        className="p-1.5 text-[#718078] hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                        title="Delete Contact"
                      >
                        <Trash2 className="w-4 h-4" />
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
            shownCount={visibleContacts.length}
            totalCount={filteredContacts.length}
          />
          </>
        )}
      </div>

      {/* Add / Edit Contact Modal */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingContact ? 'Edit WhatsApp Contact' : 'Add WhatsApp Contact'}
      >
        <form onSubmit={handleSaveContact} className="space-y-4 text-xs">
          {formError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-100 text-rose-700">
              {formError}
            </div>
          )}

          <div>
            <label className="block font-semibold text-gray-700 uppercase tracking-wider mb-1">WhatsApp Phone Number *</label>
            <input
              type="text"
              required
              placeholder="+919876543210 (E.164 format)"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:border-emerald-500 font-mono"
            />
          </div>

          <div>
            <label className="block font-semibold text-gray-700 uppercase tracking-wider mb-1">Customer Full Name</label>
            <input
              type="text"
              placeholder="e.g. Ananya Sharma"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <label className="block font-semibold text-gray-700 uppercase tracking-wider mb-1">Email Address</label>
            <input
              type="email"
              placeholder="customer@domain.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <label className="block font-semibold text-gray-700 uppercase tracking-wider mb-1">Segmentation Tags (comma-separated)</label>
            <input
              type="text"
              placeholder="vip, lead, retail, premium"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <label className="block font-semibold text-gray-700 uppercase tracking-wider mb-1">Opt-in Status</label>
            <select
              value={statusVal}
              onChange={(e: any) => setStatusVal(e.target.value)}
              className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:outline-none focus:border-emerald-500 bg-white"
            >
              <option value="OPTED_IN">Opted-in (Eligible for Broadcasts)</option>
              <option value="OPTED_OUT">Opted-out (Unsubscribed)</option>
              <option value="BLOCKED">Blocked</option>
            </select>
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
              {formLoading ? 'Saving...' : editingContact ? 'Update Contact' : 'Save Contact'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Batch Import Modal */}
      <Modal
        isOpen={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        title="Batch Import Contacts (JSON / CSV List)"
      >
        <form onSubmit={handleImport} className="space-y-4 text-xs">
          <p className="text-gray-500">
            Paste a JSON array of contacts with <span className="font-mono">name</span>, <span className="font-mono">phone_number</span>, and optional <span className="font-mono">email</span>.
          </p>
          <textarea
            rows={8}
            value={importJson}
            onChange={(e) => setImportJson(e.target.value)}
            className="w-full px-3 py-2 border border-gray-200 rounded-xl font-mono text-[11px] focus:outline-none focus:border-emerald-500 bg-gray-50"
          />
          <div className="flex justify-end space-x-2 pt-2">
            <button
              type="button"
              onClick={() => setImportModalOpen(false)}
              className="px-4 py-2 border border-gray-200 rounded-xl text-gray-600 hover:bg-gray-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={importLoading}
              className="px-4 py-2 bg-[#25D366] hover:bg-[#1faa53] text-white rounded-xl font-semibold shadow-sm disabled:opacity-50"
            >
              {importLoading ? 'Importing...' : 'Start Batch Import'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
