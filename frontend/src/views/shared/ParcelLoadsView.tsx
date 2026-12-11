import React, { useEffect, useState } from 'react';
import { Plus, Pencil, Trash2, CheckCircle, AlertCircle, X, Phone, Users } from 'lucide-react';
import { getAccessToken } from '../../services/api';

export const ParcelLoadsView: React.FC = () => {
  const [loads, setLoads] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [showBookings, setShowBookings] = useState(false);
  const [bookings, setBookings] = useState<any[]>([]);
  const [bookingsLoading, setBookingsLoading] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);
  const [form, setForm] = useState<Record<string, any>>({});
  const [saving, setSaving] = useState(false);

  const authHeaders = () => {
    const token = getAccessToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  };

  const fetchLoads = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/chatbot/parcel-loads/', { headers: authHeaders() });
      if (res.ok) {
        const data = await res.json();
        setLoads(data.results || []);
      }
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLoads();
  }, []);

  const fetchBookings = async () => {
    setBookingsLoading(true);
    try {
      const res = await fetch('/api/chatbot/product-inquiries/', { headers: authHeaders() });
      if (res.ok) {
        const data = await res.json();
        setBookings(data.results || []);
      }
    } catch {
      /* ignore */
    } finally {
      setBookingsLoading(false);
    }
  };

  const toggleBookings = () => {
    const prefix = window.location.pathname.startsWith('/admin') ? '/admin' : '/client';
    window.history.pushState({}, '', `${prefix}/bookings`);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  const openAdd = () => {
    setEditing(null);
    setForm({ load_code: '', date: '', time_hr: '09', time_min: '00', time_ampm: 'AM', from_city: '', to_city: '', material: '', weight: '', contact_phone: '' });
    setModalOpen(true);
  };

  const openEdit = (ld: any) => {
    setEditing(ld);
    setForm({ ...ld, date: '', time_hr: '09', time_min: '00', time_ampm: 'AM', material: ld.material_details || '', weight: '' });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      const url = editing ? `/api/chatbot/parcel-loads/${editing.id}/` : '/api/chatbot/parcel-loads/';
      const method = editing ? 'PATCH' : 'POST';
      const dtStr = form.date ? `${form.date} ${form.time_hr || '09'}:${form.time_min || '00'} ${form.time_ampm || 'AM'}` : '';
      const matParts = [dtStr, form.material, form.weight].filter(Boolean).join(' · ');
      const payload = { ...form, material_details: matParts || form.material_details };
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save load');
      setModalOpen(false);
      setMessage({ type: 'success', text: editing ? 'Lorry load updated!' : 'New lorry load added & live on WhatsApp!' });
      await fetchLoads();
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message || 'Save failed' });
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmOrder = async (id: number) => {
    setMessage(null);
    try {
      const res = await fetch(`/api/chatbot/parcel-loads/${id}/`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ status: 'CONFIRMED' }),
      });
      if (res.ok) {
        setMessage({ type: 'success', text: 'Order Confirmed! Removed from WhatsApp available loads.' });
        await fetchLoads();
      }
    } catch {
      /* ignore */
    }
  };

  const handleDelete = async (id: number) => {
    if (!window.confirm('Delete this load?')) return;
    try {
      const res = await fetch(`/api/chatbot/parcel-loads/${id}/`, { method: 'DELETE', headers: authHeaders() });
      if (res.ok) setLoads((prev) => prev.filter((l) => l.id !== id));
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
        <div>
          <h1 className="text-xl font-black text-slate-900">Lorry Loads</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Add available routes — lorry owners type <strong>"Hi"</strong> on WhatsApp to view loads &amp; request bookings!
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleBookings}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-xl cursor-pointer transition-colors border bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
          >
            <Users className="w-3.5 h-3.5" />
            <span>Bookings</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const prefix = window.location.pathname.startsWith('/admin') ? '/admin' : '/client';
              window.history.pushState({}, '', `${prefix}/confirm-bookings`);
              window.dispatchEvent(new PopStateEvent('popstate'));
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-xl cursor-pointer transition-colors border bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
          >
            <CheckCircle className="w-3.5 h-3.5" />
            <span>Confirm Booking</span>
          </button>
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#075E54] hover:bg-[#064E3B] rounded-xl cursor-pointer transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Lorry Load</span>
          </button>
        </div>
      </div>

      {message && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
            message.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {message.type === 'success' ? <CheckCircle className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
          <span>{message.text}</span>
        </div>
      )}

      {showBookings ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[10px] font-bold">
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Phone Number</th>
                <th className="px-4 py-3">Load ID</th>
                <th className="px-4 py-3">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {bookingsLoading ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-slate-400">Loading bookings...</td>
                </tr>
              ) : bookings.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-slate-400">No bookings yet.</td>
                </tr>
              ) : (
                bookings.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-bold text-slate-900">{b.customer_name || 'Lorry Owner'}</td>
                    <td className="px-4 py-3">
                      <a href={`tel:${b.phone_number || b.customer_phone}`} className="inline-flex items-center gap-1.5 text-[#075E54] font-bold hover:underline">
                        <Phone className="w-3.5 h-3.5" />
                        {b.phone_number || b.customer_phone}
                      </a>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{b.product_code || 'PARCEL-ORDER'}</td>
                    <td className="px-4 py-3 text-slate-500">{b.created_at || '-'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : (
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[10px] font-bold">
              <th className="px-4 py-3">Load ID</th>
              <th className="px-4 py-3">Date</th>
              <th className="px-4 py-3">Time</th>
              <th className="px-4 py-3">From → To</th>
              <th className="px-4 py-3">Material</th>
              <th className="px-4 py-3">Weight</th>
              <th className="px-4 py-3">Contact</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={9} className="px-4 py-8 text-center text-slate-400">Loading loads...</td>
              </tr>
            ) : loads.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
                  No lorry loads yet. Click "Add Lorry Load" to publish a route.
                </td>
              </tr>
            ) : (
              loads.map((ld) => {
                const raw = String(ld.material_details || '').replace(/^\[|\]/g, '').replace(/\]/g, '');
                const parts = raw.split('·').map((s: string) => s.trim()).filter(Boolean);
                let dDate = '-';
                let dTime = '-';
                let dMat = '-';
                let dWeight = '-';
                if (parts.length >= 3 && /^\d{4}-\d{2}-\d{2}/.test(parts[0])) {
                  const dtTokens = parts[0].split(' ');
                  dDate = dtTokens[0] || '-';
                  dTime = dtTokens.slice(1).join(' ') || '-';
                  dMat = parts[1] || '-';
                  dWeight = parts.slice(2).join(' · ') || '-';
                } else if (parts.length === 2) {
                  dMat = parts[0];
                  dWeight = parts[1];
                } else if (parts.length === 1) {
                  dMat = parts[0];
                }
                return (
                <tr key={ld.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-mono font-bold text-slate-800">{ld.load_code}</td>
                  <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{dDate}</td>
                  <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{dTime}</td>
                  <td className="px-4 py-3 font-bold text-slate-800 whitespace-nowrap">
                    {ld.from_city} → {ld.to_city}
                  </td>
                  <td className="px-4 py-3 text-slate-600">{dMat}</td>
                  <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{dWeight}</td>
                  <td className="px-4 py-3 font-mono text-slate-700">{ld.contact_phone}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        ld.status === 'CONFIRMED' ? 'bg-slate-100 text-slate-600' : 'bg-emerald-50 text-emerald-700'
                      }`}
                    >
                      {ld.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right space-x-2">
                    <button
                      type="button"
                      onClick={() => openEdit(ld)}
                      className="inline-flex items-center p-1.5 text-slate-600 hover:text-[#075E54] hover:bg-emerald-50 rounded-lg cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(ld.id)}
                      className="inline-flex items-center p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-black text-slate-900">{editing ? 'Edit' : 'Add'} Lorry Load</h3>
              <button type="button" onClick={() => setModalOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Date *</label>
                  <input
                    required={!editing}
                    type="date"
                    value={form.date || ''}
                    onChange={(e) => setForm({ ...form, date: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Time (12h) *</label>
                  <div className="flex gap-1">
                    <select
                      value={form.time_hr || '09'}
                      onChange={(e) => setForm({ ...form, time_hr: e.target.value })}
                      className="w-full px-2 py-2 border border-slate-200 rounded-xl bg-white"
                    >
                      {['01','02','03','04','05','06','07','08','09','10','11','12'].map((h) => (
                        <option key={h} value={h}>{h}</option>
                      ))}
                    </select>
                    <select
                      value={form.time_min || '00'}
                      onChange={(e) => setForm({ ...form, time_min: e.target.value })}
                      className="w-full px-2 py-2 border border-slate-200 rounded-xl bg-white"
                    >
                      {['00','15','30','45'].map((m) => (
                        <option key={m} value={m}>{m}</option>
                      ))}
                    </select>
                    <select
                      value={form.time_ampm || 'AM'}
                      onChange={(e) => setForm({ ...form, time_ampm: e.target.value })}
                      className="w-full px-2 py-2 border border-slate-200 rounded-xl bg-white font-bold"
                    >
                      <option value="AM">AM</option>
                      <option value="PM">PM</option>
                    </select>
                  </div>
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">From City *</label>
                <input
                  required
                  value={form.from_city || ''}
                  onChange={(e) => setForm({ ...form, from_city: e.target.value })}
                  placeholder="Salem"
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">To City *</label>
                <input
                  required
                  value={form.to_city || ''}
                  onChange={(e) => setForm({ ...form, to_city: e.target.value })}
                  placeholder="Chennai"
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Material *</label>
                  <input
                    required
                    value={form.material || ''}
                    onChange={(e) => setForm({ ...form, material: e.target.value })}
                    placeholder="Textiles"
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Weight *</label>
                  <input
                    required={!editing}
                    value={form.weight || ''}
                    onChange={(e) => setForm({ ...form, weight: e.target.value })}
                    placeholder="5 Tons"
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Contact Number *</label>
                <input
                  required
                  type="tel"
                  value={form.contact_phone || ''}
                  onChange={(e) => setForm({ ...form, contact_phone: e.target.value })}
                  placeholder="+91 99437 43136"
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 border border-slate-200 rounded-xl text-slate-600 font-semibold cursor-pointer">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="px-4 py-2 bg-[#075E54] text-white rounded-xl font-bold cursor-pointer disabled:opacity-50">
                  {saving ? 'Saving...' : 'Save Load'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
