import React, { useEffect, useState } from 'react';
import { Upload, Plus, Pencil, Trash2, X, CheckCircle, AlertCircle } from 'lucide-react';
import { getAccessToken } from '../../services/api';

type DataType = 'payroll' | 'attendance' | 'leaves';

export const PayrollAttendanceView: React.FC = () => {
  const [activeTab, setActiveTab] = useState<DataType>('payroll');
  const [records, setRecords] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<any | null>(null);
  const [form, setForm] = useState<Record<string, any>>({});
  const [saving, setSaving] = useState(false);

  const authHeaders = () => {
    const token = getAccessToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  };

  const fetchRecords = async (tab: DataType = activeTab) => {
    setLoading(true);
    try {
      const url = tab === 'leaves' ? '/api/chatbot/leave-requests/' : `/api/chatbot/hr-records/?data_type=${tab}`;
      const res = await fetch(url, {
        headers: authHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        setRecords(data.results || []);
      }
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  };

  const handleLeaveAction = async (id: number, action: 'APPROVE' | 'REJECT') => {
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
      await fetchRecords('leaves');
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message || 'Action failed' });
    }
  };

  useEffect(() => {
    fetchRecords(activeTab);
  }, [activeTab]);

  const handleExcelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    setMessage(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('data_type', activeTab);
      const res = await fetch('/api/chatbot/hr-upload/', {
        method: 'POST',
        headers: authHeaders(),
        body: formData,
      });
      const text = await res.text();
      let data: any = {};
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        throw new Error(`Server returned non-JSON response (${res.status}). Please check backend deploy.`);
      }
      if (!res.ok) throw new Error(data.error || `Upload failed (${res.status})`);
      setMessage({ type: 'success', text: data.message || `Imported ${data.imported_count} records.` });
      await fetchRecords(activeTab);
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message || 'Failed to upload Excel' });
    } finally {
      setUploading(false);
    }
  };

  const openAddModal = () => {
    setEditingRecord(null);
    setForm(
      activeTab === 'payroll'
        ? {
            employee_id: '',
            employee_name: '',
            phone_number: '',
            department: '',
            designation: '',
            month: 'Nov-2026',
            basic_salary: '0',
            hra: '0',
            allowances: '0',
            gross_salary: '0',
            pf_deduction: '0',
            esi_deduction: '0',
            tds: '0',
            loss_of_pay: '0',
            net_salary: '0',
            payment_status: 'Paid',
            payment_date: '',
          }
        : {
            employee_id: '',
            employee_name: '',
            phone_number: '',
            department: '',
            month: 'Nov-2026',
            total_working_days: 26,
            present_days: 24,
            absent_days: 1,
            leave_days: 1,
            late_marks: 0,
            overtime_hours: '0',
            attendance_percentage: '92.31',
          }
    );
    setModalOpen(true);
  };

  const openEditModal = (rec: any) => {
    setEditingRecord(rec);
    setForm({ ...rec });
    setModalOpen(true);
  };

  const handleSaveRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      const url = editingRecord
        ? `/api/chatbot/hr-records/${editingRecord.id}/?data_type=${activeTab}`
        : `/api/chatbot/hr-records/`;
      const method = editingRecord ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ ...form, data_type: activeTab }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save record');
      setModalOpen(false);
      setMessage({ type: 'success', text: editingRecord ? 'Record updated!' : 'Record added!' });
      await fetchRecords(activeTab);
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message || 'Save failed' });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRecord = async (id: number) => {
    if (!window.confirm('Delete this record?')) return;
    try {
      const res = await fetch(`/api/chatbot/hr-records/${id}/?data_type=${activeTab}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      if (res.ok) {
        setRecords((prev) => prev.filter((r) => r.id !== id));
      }
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
        <div>
          <h1 className="text-xl font-black text-slate-900">WhatsApp Payroll & Attendance</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Upload Payroll & Attendance Excel (.xlsx), or manually add/edit records for your WhatsApp Bot.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-white bg-[#075E54] hover:bg-[#064E3B] rounded-xl cursor-pointer transition-colors">
            <Upload className="w-3.5 h-3.5" />
            <span>{uploading ? 'Uploading...' : `Upload ${activeTab === 'payroll' ? 'Payroll' : 'Attendance'} Excel`}</span>
            <input type="file" accept=".xlsx,.xls" className="hidden" disabled={uploading} onChange={handleExcelUpload} />
          </label>

          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#075E54] bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl cursor-pointer transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Manually</span>
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('payroll')}
          className={`px-4 py-2 text-xs font-bold rounded-xl border transition-colors cursor-pointer ${
            activeTab === 'payroll'
              ? 'bg-[#075E54] text-white border-[#075E54]'
              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
          }`}
        >
          Payroll Records
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('attendance')}
          className={`px-4 py-2 text-xs font-bold rounded-xl border transition-colors cursor-pointer ${
            activeTab === 'attendance'
              ? 'bg-[#075E54] text-white border-[#075E54]'
              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
          }`}
        >
          Attendance Records
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('leaves')}
          className={`px-4 py-2 text-xs font-bold rounded-xl border transition-colors cursor-pointer ${
            activeTab === 'leaves'
              ? 'bg-[#075E54] text-white border-[#075E54]'
              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
          }`}
        >
          Leaves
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

      {/* Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[10px] font-bold">
              <th className="px-4 py-3">Emp ID</th>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Phone</th>
              {activeTab === 'leaves' ? (
                <>
                  <th className="px-4 py-3">Leave Type</th>
                  <th className="px-4 py-3">Dates</th>
                  <th className="px-4 py-3">Reason</th>
                  <th className="px-4 py-3">Status</th>
                </>
              ) : (
                <>
                  <th className="px-4 py-3">Month</th>
                  {activeTab === 'payroll' ? (
                    <>
                      <th className="px-4 py-3">Department</th>
                      <th className="px-4 py-3">Gross</th>
                      <th className="px-4 py-3">Net Salary</th>
                      <th className="px-4 py-3">Status</th>
                    </>
                  ) : (
                    <>
                      <th className="px-4 py-3">Department</th>
                      <th className="px-4 py-3">Present / Total</th>
                      <th className="px-4 py-3">Absent / Leave</th>
                      <th className="px-4 py-3">Attendance %</th>
                    </>
                  )}
                </>
              )}
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
                  Loading records...
                </td>
              </tr>
            ) : records.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
                  No {activeTab} records yet. Upload an Excel file or click "Add Manually".
                </td>
              </tr>
            ) : (
              records.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-mono font-bold text-slate-800">{r.employee_id}</td>
                  <td className="px-4 py-3 font-semibold text-slate-800">{r.employee_name}</td>
                  <td className="px-4 py-3 font-mono text-slate-600">{r.phone_number}</td>
                  {activeTab === 'leaves' ? (
                    <>
                      <td className="px-4 py-3 font-bold text-slate-700">{r.leave_type}</td>
                      <td className="px-4 py-3 text-slate-600">{r.from_date} → {r.to_date}</td>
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
                    </>
                  ) : (
                    <>
                      <td className="px-4 py-3 font-semibold text-slate-700">{r.month}</td>
                      {activeTab === 'payroll' ? (
                        <>
                          <td className="px-4 py-3 text-slate-600">{r.department}</td>
                          <td className="px-4 py-3 font-mono">₹{Number(r.gross_salary || 0).toLocaleString()}</td>
                          <td className="px-4 py-3 font-mono font-bold text-[#075E54]">
                            ₹{Number(r.net_salary || 0).toLocaleString()}
                          </td>
                          <td className="px-4 py-3">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700">
                              {r.payment_status}
                            </span>
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="px-4 py-3 text-slate-600">{r.department}</td>
                          <td className="px-4 py-3 font-semibold">
                            {r.present_days} / {r.total_working_days}
                          </td>
                          <td className="px-4 py-3 text-slate-600">
                            {r.absent_days}A / {r.leave_days}L
                          </td>
                          <td className="px-4 py-3 font-bold text-[#075E54]">{r.attendance_percentage}%</td>
                        </>
                      )}
                      <td className="px-4 py-3 text-right space-x-2">
                        <button
                          type="button"
                          onClick={() => openEditModal(r)}
                          className="inline-flex items-center p-1.5 text-slate-600 hover:text-[#075E54] hover:bg-emerald-50 rounded-lg cursor-pointer"
                          title="Edit"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteRecord(r.id)}
                          className="inline-flex items-center p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg cursor-pointer"
                          title="Delete"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-black text-slate-900">
                {editingRecord ? 'Edit' : 'Add'} {activeTab === 'payroll' ? 'Payroll' : 'Attendance'} Record
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveRecord} className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Employee ID *</label>
                <input
                  required
                  value={form.employee_id || ''}
                  onChange={(e) => setForm({ ...form, employee_id: e.target.value })}
                  placeholder="BBEMP001"
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Employee Name *</label>
                <input
                  required
                  value={form.employee_name || ''}
                  onChange={(e) => setForm({ ...form, employee_name: e.target.value })}
                  placeholder="Senthil"
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Phone Number *</label>
                <input
                  required
                  type="tel"
                  maxLength={15}
                  pattern="[0-9+\-\s]{10,15}"
                  value={form.phone_number || ''}
                  onChange={(e) => setForm({ ...form, phone_number: e.target.value })}
                  placeholder="+91 98765 43210"
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Month *</label>
                <input
                  required
                  value={form.month || ''}
                  onChange={(e) => setForm({ ...form, month: e.target.value })}
                  placeholder="Nov-2026"
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Department *</label>
                <input
                  required
                  value={form.department || ''}
                  onChange={(e) => setForm({ ...form, department: e.target.value })}
                  placeholder="Engineering"
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                />
              </div>

              {activeTab === 'payroll' ? (
                <>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Designation *</label>
                    <input
                      required
                      value={form.designation || ''}
                      onChange={(e) => setForm({ ...form, designation: e.target.value })}
                      placeholder="Software Engineer"
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Basic Salary *</label>
                    <input
                      required
                      type="number"
                      step="0.01"
                      value={form.basic_salary ?? ''}
                      onChange={(e) => setForm({ ...form, basic_salary: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">HRA *</label>
                    <input
                      required
                      type="number"
                      step="0.01"
                      value={form.hra ?? ''}
                      onChange={(e) => setForm({ ...form, hra: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Allowances *</label>
                    <input
                      required
                      type="number"
                      step="0.01"
                      value={form.allowances ?? ''}
                      onChange={(e) => setForm({ ...form, allowances: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Gross Salary *</label>
                    <input
                      required
                      type="number"
                      step="0.01"
                      value={form.gross_salary ?? ''}
                      onChange={(e) => setForm({ ...form, gross_salary: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">PF Deduction *</label>
                    <input
                      required
                      type="number"
                      step="0.01"
                      value={form.pf_deduction ?? ''}
                      onChange={(e) => setForm({ ...form, pf_deduction: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">TDS *</label>
                    <input
                      required
                      type="number"
                      step="0.01"
                      value={form.tds ?? ''}
                      onChange={(e) => setForm({ ...form, tds: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Loss Of Pay *</label>
                    <input
                      required
                      type="number"
                      step="0.01"
                      value={form.loss_of_pay ?? ''}
                      onChange={(e) => setForm({ ...form, loss_of_pay: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Net Salary *</label>
                    <input
                      required
                      type="number"
                      step="0.01"
                      value={form.net_salary ?? ''}
                      onChange={(e) => setForm({ ...form, net_salary: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Payment Status *</label>
                    <input
                      required
                      value={form.payment_status || 'Paid'}
                      onChange={(e) => setForm({ ...form, payment_status: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Payment Date *</label>
                    <input
                      required
                      value={form.payment_date || ''}
                      onChange={(e) => setForm({ ...form, payment_date: e.target.value })}
                      placeholder="05-Dec-2026"
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                    />
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Total Working Days *</label>
                    <input
                      required
                      type="number"
                      value={form.total_working_days ?? ''}
                      onChange={(e) => setForm({ ...form, total_working_days: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Present Days *</label>
                    <input
                      required
                      type="number"
                      value={form.present_days ?? ''}
                      onChange={(e) => setForm({ ...form, present_days: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Absent Days *</label>
                    <input
                      required
                      type="number"
                      value={form.absent_days ?? ''}
                      onChange={(e) => setForm({ ...form, absent_days: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Leave Days *</label>
                    <input
                      required
                      type="number"
                      value={form.leave_days ?? ''}
                      onChange={(e) => setForm({ ...form, leave_days: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Late Marks *</label>
                    <input
                      required
                      type="number"
                      value={form.late_marks ?? ''}
                      onChange={(e) => setForm({ ...form, late_marks: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Overtime Hours *</label>
                    <input
                      required
                      type="number"
                      step="0.1"
                      value={form.overtime_hours ?? ''}
                      onChange={(e) => setForm({ ...form, overtime_hours: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Attendance % *</label>
                    <input
                      required
                      type="number"
                      step="0.01"
                      value={form.attendance_percentage ?? ''}
                      onChange={(e) => setForm({ ...form, attendance_percentage: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                    />
                  </div>
                </>
              )}

              <div className="col-span-2 flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 border border-slate-200 rounded-xl text-slate-600 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 bg-[#075E54] text-white rounded-xl font-bold cursor-pointer disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save Record'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
