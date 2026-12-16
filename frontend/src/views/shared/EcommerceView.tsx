import React, { useEffect, useState } from 'react';
import { CheckCircle, Phone, RefreshCw, ShoppingBag, PhoneCall, CheckCheck } from 'lucide-react';
import { getAccessToken } from '../../services/api';

interface EcommerceInquiryItem {
  id: number;
  customer_name: string;
  phone_number: string;
  action: 'BOOK' | 'CALL';
  status: string;
  product_name?: string;
  product_code?: string;
  created_at: string;
}

export const EcommerceView: React.FC = () => {
  const [inquiries, setInquiries] = useState<EcommerceInquiryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<'BOOK' | 'CALL' | 'CONFIRMED'>('BOOK');
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const authHeaders = () => {
    const token = getAccessToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  };

  const fetchInquiries = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/chatbot/ecommerce/inquiries/', { headers: authHeaders() });
      if (res.ok) {
        const data = await res.json();
        setInquiries(data.results || data || []);
      }
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchInquiries();
  }, []);

  const handleConfirm = async (item: EcommerceInquiryItem) => {
    setUpdatingId(item.id);
    setBanner(null);
    try {
      const res = await fetch(`/api/chatbot/ecommerce/inquiries/${item.id}/`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ status: 'CONFIRMED' }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || err.detail || 'Failed to confirm');
      }
      setBanner({
        type: 'success',
        text: `Confirmed ${item.product_code || item.product_name || 'request'} for ${item.customer_name || item.phone_number}.`,
      });
      await fetchInquiries();
    } catch (e: any) {
      setBanner({ type: 'error', text: e.message || 'Confirm failed' });
    } finally {
      setUpdatingId(null);
    }
  };

  const bookRows = inquiries.filter((i) => i.action === 'BOOK' && i.status !== 'CONFIRMED');
  const callRows = inquiries.filter((i) => i.action === 'CALL' && i.status !== 'CONFIRMED');
  const confirmedRows = inquiries.filter((i) => i.status === 'CONFIRMED');

  const currentRows =
    activeTab === 'BOOK' ? bookRows : activeTab === 'CALL' ? callRows : confirmedRows;

  return (
    <div className="space-y-5 max-w-6xl mx-auto pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
        <div>
          <h1 className="text-lg font-black text-slate-900">E-commerce Requests</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Customer Book Now & Request Call Back responses from your WhatsApp product carousels.
          </p>
        </div>
        <button
          type="button"
          onClick={fetchInquiries}
          className="inline-flex items-center space-x-1.5 px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* 3 Tab Buttons */}
      <div className="flex flex-wrap gap-2 bg-white p-2 rounded-2xl border border-slate-200 shadow-xs">
        <button
          type="button"
          onClick={() => setActiveTab('BOOK')}
          className={`flex items-center space-x-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            activeTab === 'BOOK' ? 'bg-[#075E54] text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <ShoppingBag className="w-4 h-4" />
          <span>Book Now ({bookRows.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('CALL')}
          className={`flex items-center space-x-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            activeTab === 'CALL' ? 'bg-[#075E54] text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <PhoneCall className="w-4 h-4" />
          <span>Request Call ({callRows.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('CONFIRMED')}
          className={`flex items-center space-x-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            activeTab === 'CONFIRMED' ? 'bg-[#075E54] text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <CheckCheck className="w-4 h-4" />
          <span>Confirmed ({confirmedRows.length})</span>
        </button>
      </div>

      {banner && (
        <div
          className={`px-4 py-3 rounded-xl text-xs font-bold border ${
            banner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {banner.text}
        </div>
      )}

      {/* Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500">
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Phone Number</th>
                <th className="px-4 py-3">Product Name</th>
                <th className="px-4 py-3">Product Code</th>
                <th className="px-4 py-3">Time</th>
                <th className="px-4 py-3">Status</th>
                {activeTab !== 'CONFIRMED' && <th className="px-4 py-3 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={activeTab !== 'CONFIRMED' ? 7 : 6} className="px-4 py-8 text-center text-slate-400">
                    Loading...
                  </td>
                </tr>
              ) : currentRows.length === 0 ? (
                <tr>
                  <td colSpan={activeTab !== 'CONFIRMED' ? 7 : 6} className="px-4 py-8 text-center text-slate-400">
                    No {activeTab === 'BOOK' ? 'Book Now' : activeTab === 'CALL' ? 'Request Call' : 'Confirmed'} entries yet.
                  </td>
                </tr>
              ) : (
                currentRows.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-bold text-slate-800">{item.customer_name || '-'}</td>
                    <td className="px-4 py-3 font-mono text-[#075E54] font-semibold">
                      <a href={`tel:${item.phone_number}`} className="inline-flex items-center space-x-1 hover:underline">
                        <Phone className="w-3 h-3" />
                        <span>{item.phone_number}</span>
                      </a>
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-800">{item.product_name || '-'}</td>
                    <td className="px-4 py-3 font-mono text-slate-600">{item.product_code || '-'}</td>
                    <td className="px-4 py-3 text-slate-500 whitespace-nowrap">
                      {item.created_at ? new Date(item.created_at).toLocaleString() : '-'}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          item.status === 'CONFIRMED'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-amber-50 text-amber-700'
                        }`}
                      >
                        {item.status || 'NEW'}
                      </span>
                    </td>
                    {activeTab !== 'CONFIRMED' && (
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          disabled={updatingId === item.id}
                          onClick={() => handleConfirm(item)}
                          className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg bg-[#075E54] hover:bg-[#064E3B] text-white text-[11px] font-bold disabled:opacity-50 cursor-pointer"
                        >
                          <CheckCircle className="w-3.5 h-3.5" />
                          <span>{updatingId === item.id ? 'Saving...' : 'Confirm'}</span>
                        </button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
