import React, { useEffect, useState } from 'react';
import { Phone, RefreshCw } from 'lucide-react';
import { getAccessToken } from '../../services/api';

export const BookingsView: React.FC = () => {
  const [bookings, setBookings] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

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

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
        <div>
          <h1 className="text-xl font-black text-slate-900">Bookings</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Lorry owners who selected a Load ID on WhatsApp — call them directly to confirm!
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const prefix = window.location.pathname.startsWith('/admin') ? '/admin' : '/client';
              window.history.pushState({}, '', `${prefix}/parcel-loads`);
              window.dispatchEvent(new PopStateEvent('popstate'));
            }}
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
            {loading ? (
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
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
