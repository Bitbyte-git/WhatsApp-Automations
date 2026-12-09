import React, { useEffect, useState } from 'react';
import { CheckCircle, AlertCircle, RefreshCw } from 'lucide-react';
import { getAccessToken } from '../../services/api';

export const LeavesView: React.FC = () => {
  const [leaves, setLeaves] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const authHeaders = () => {
    const token = getAccessToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  };

  const fetchLeaves = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/chatbot/leave-requests/', { headers: authHeaders() });
      if (res.ok) {
        const data = await res.json();
        setLeaves(data.results || []);
      }
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLeaves();
  }, []);

  const handleLeaveAction = async (id: number, action: 'APPROVE' | 'REJECT') => {
    setMessage(null);
    try {
      const res = await fetch(`/api/chatbot/leave-requests/${id}/action/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Action failed');
      setMessage({
        type: 'success',
        text: `Leave ${action === 'APPROVE' ? 'Approved' : 'Rejected'}!${data.whatsapp_notified ? ' WhatsApp notification sent.' : ''}`,
      });
      await fetchLeaves();
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message || 'Action failed' });
    }
  };

  const leaveTypeLabel = (t: string) => {
    if (t === 'MATERNITY') return 'Maternity Leave (90 Days)';
    if (t === 'PATERNITY') return 'Paternity Leave (10 Working Days, excl. Sat/Sun)';
    if (t === 'SICK') return 'Sick Leave';
    if (t === 'LOP') return 'Loss of Pay (LOP)';
    return 'Casual Leave';
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
        <div>
          <h1 className="text-xl font-black text-slate-900">Employee Leave Requests</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Review Casual, Sick, LOP, Maternity (90 Days), and Paternity (10 Working Days) leave requests from WhatsApp.
          </p>
        </div>
        <button
          type="button"
          onClick={fetchLeaves}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#075E54] bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl cursor-pointer transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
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

      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[10px] font-bold">
              <th className="px-4 py-3">Emp ID</th>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Phone</th>
              <th className="px-4 py-3">Leave Type</th>
              <th className="px-4 py-3">Dates</th>
              <th className="px-4 py-3">Reason</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                  Loading leave requests...
                </td>
              </tr>
            ) : leaves.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                  No leave requests yet. Employees can apply via WhatsApp → BB Employees → Apply Leave.
                </td>
              </tr>
            ) : (
              leaves.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-mono font-bold text-slate-800">{r.employee_id}</td>
                  <td className="px-4 py-3 font-semibold text-slate-800">{r.employee_name}</td>
                  <td className="px-4 py-3 font-mono text-slate-600">{r.phone_number}</td>
                  <td className="px-4 py-3 font-bold text-slate-700">{leaveTypeLabel(r.leave_type)}</td>
                  <td className="px-4 py-3 text-slate-600">
                    {r.from_date} → {r.to_date}
                  </td>
                  <td className="px-4 py-3 text-slate-600 max-w-xs truncate">{r.reason}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        r.status === 'APPROVED'
                          ? 'bg-emerald-50 text-emerald-700'
                          : r.status === 'REJECTED'
                          ? 'bg-rose-50 text-rose-700'
                          : 'bg-amber-50 text-amber-700'
                      }`}
                    >
                      {r.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right space-x-2">
                    {r.status === 'PENDING' && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleLeaveAction(r.id, 'APPROVE')}
                          className="px-2.5 py-1 bg-[#075E54] text-white rounded-lg text-[11px] font-bold cursor-pointer"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => handleLeaveAction(r.id, 'REJECT')}
                          className="px-2.5 py-1 bg-rose-500 text-white rounded-lg text-[11px] font-bold cursor-pointer"
                        >
                          Reject
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
