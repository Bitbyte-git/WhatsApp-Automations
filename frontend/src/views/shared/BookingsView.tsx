import React, { useEffect, useState } from 'react';
import { Phone, RefreshCw, CheckCircle, XCircle } from 'lucide-react';
import { getAccessToken } from '../../services/api';

export const BookingsView: React.FC<{ confirmedOnly?: boolean }> = ({ confirmedOnly = false }) => {
  const [bookings, setBookings] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const [confirmModal, setConfirmModal] = useState<{ id: number; status: 'CONFIRMED' | 'REJECTED'; loadCode?: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const authHeaders = () => {
    const token = getAccessToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  };

  const fetchBookings = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/chatbot/product-inquiries/', { headers: authHeaders() });
      if (res.ok) {
        const data = await res.json();
        setBookings(data.results || []);
      }
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchBookings();
  }, []);

  const handleAction = async (id: number, status: 'CONFIRMED' | 'REJECTED', loadCode?: string) => {
    setConfirmModal(null);
    setUpdatingId(id);
    setNotice(null);
    try {
      const res = await fetch(`/api/chatbot/product-inquiries/${id}/`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ status }),
      });
      if (res.ok) {
        const data = await res.json();
        setBookings((prev) => prev.map((b) => (b.id === id ? { ...b, status } : b)));
        setNotice(
          `Order ${status === 'CONFIRMED' ? 'Confirmed' : 'Rejected'} for ${loadCode || 'booking'}. ` +
          (data.whatsapp_notified ? 'WhatsApp notification sent.' : 'WhatsApp notification could not be sent.')
        );
      } else {
        setNotice('Could not update the booking. Please try again.');
      }
    } catch {
      setNotice('Could not update the booking. Please check your connection.');
    } finally {
      setUpdatingId(null);
    }
  };

  const visibleBookings = confirmedOnly
    ? bookings.filter((b) => String(b.status || '').toUpperCase() === 'CONFIRMED')
    : bookings.filter((b) => String(b.status || '').toUpperCase() !== 'CONFIRMED');

  const navigateTo = (tab: string) => {
    const prefix = window.location.pathname.startsWith('/admin') ? '/admin' : '/client';
    window.history.pushState({}, '', `${prefix}/${tab}`);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
        <div>
          <h1 className="text-xl font-black text-slate-900">
            {confirmedOnly ? 'Confirm Booking' : 'Bookings'}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {confirmedOnly
              ? 'Confirmed lorry owners list.'
              : 'Lorry owners who selected a Load ID on WhatsApp — call them & Confirm or Reject!'}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => navigateTo(confirmedOnly ? 'bookings' : 'confirm-bookings')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-xl cursor-pointer transition-colors border bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
          >
            <CheckCircle className="w-3.5 h-3.5" />
            <span>{confirmedOnly ? 'Bookings' : 'Confirm Booking'}</span>
          </button>
          <button
            type="button"
            onClick={() => navigateTo('parcel-loads')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#075E54] hover:bg-[#064E3B] rounded-xl cursor-pointer transition-colors"
          >
            <span>Lorry Loads</span>
          </button>
          <button
            type="button"
            onClick={fetchBookings}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl cursor-pointer transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="p-3.5 rounded-xl border bg-emerald-50 border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2">
          <CheckCircle className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[10px] font-bold">
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Phone Number</th>
              <th className="px-4 py-3">Load ID</th>
              <th className="px-4 py-3">Time</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-400">Loading bookings...</td>
              </tr>
            ) : visibleBookings.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                  {confirmedOnly ? 'No confirmed bookings yet.' : 'No bookings yet.'}
                </td>
              </tr>
            ) : (
              visibleBookings.map((b) => {
                const st = String(b.status || 'PENDING').toUpperCase();
                return (
                  <tr key={b.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-bold text-slate-900">{b.customer_name || 'Lorry Owner'}</td>
                    <td className="px-4 py-3">
                      <a
                        href={`tel:${b.phone_number || b.customer_phone}`}
                        className="inline-flex items-center gap-1.5 text-[#075E54] font-bold hover:underline"
                      >
                        <Phone className="w-3.5 h-3.5" />
                        {b.phone_number || b.customer_phone}
                      </a>
                    </td>
                    <td className="px-4 py-3 font-bold text-slate-700">{b.product_code || 'LORRY-LOAD'}</td>
                    <td className="px-4 py-3 text-slate-500">{b.created_at || '-'}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          st === 'CONFIRMED'
                            ? 'bg-emerald-100 text-emerald-800'
                            : st === 'REJECTED'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {st}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                      {st !== 'CONFIRMED' && (
                        <button
                          type="button"
                          disabled={updatingId === b.id}
                          onClick={() => setConfirmModal({ id: b.id, status: 'CONFIRMED', loadCode: b.product_code })}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold text-[11px] cursor-pointer disabled:opacity-50"
                        >
                          <CheckCircle className="w-3 h-3" />
                          <span>Confirm Order</span>
                        </button>
                      )}
                      {st !== 'REJECTED' && (
                        <button
                          type="button"
                          disabled={updatingId === b.id}
                          onClick={() => setConfirmModal({ id: b.id, status: 'REJECTED', loadCode: b.product_code })}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-bold text-[11px] cursor-pointer disabled:opacity-50"
                        >
                          <XCircle className="w-3 h-3" />
                          <span>Reject Order</span>
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {confirmModal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-xl space-y-4">
            <h3 className="text-sm font-black text-slate-900">
              {confirmModal.status === 'CONFIRMED' ? 'Confirm Order' : 'Reject Order'}
            </h3>
            <p className="text-xs text-slate-600">
              {confirmModal.status === 'CONFIRMED'
                ? `Confirm booking for ${confirmModal.loadCode || 'this load'} and send WhatsApp confirmation?`
                : `Reject booking for ${confirmModal.loadCode || 'this load'}?`}
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-semibold text-slate-600 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleAction(confirmModal.id, confirmModal.status, confirmModal.loadCode)}
                className={`px-4 py-2 rounded-xl text-xs font-bold text-white cursor-pointer ${
                  confirmModal.status === 'CONFIRMED' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-rose-600 hover:bg-rose-700'
                }`}
              >
                {confirmModal.status === 'CONFIRMED' ? 'Yes, Confirm' : 'Yes, Reject'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
