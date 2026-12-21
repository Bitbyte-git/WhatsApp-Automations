import React, { useState, useEffect, useMemo } from 'react';
import {
  ArrowLeft,
  Users,
  CheckCircle2,
  XCircle,
  Clock,
  Search,
  RefreshCw,
  Copy,
  Check,
  Send,
  ShieldAlert,
  Printer,
  FileText,
} from 'lucide-react';
import { api } from '../../services/api';
import { TableSkeleton, useInfiniteScroll, InfiniteScrollFooter } from '../../components/Skeleton';

export interface CampaignRecipientItem {
  id: number;
  campaign: number;
  contact: number;
  contact_name: string;
  contact_phone: string;
  status: 'PENDING' | 'SENT' | 'DELIVERED' | 'READ' | 'FAILED';
  wamid: string;
  error_message: string;
  processed_at: string | null;
}

interface CampaignDetailViewProps {
  campaignId: number;
  onBack: () => void;
}

// Client WhatsApp Messaging Rates (uses dynamic effective rates; failed messages never charged)
export const getMessageRealCost = (
  category: string,
  status: string,
  effectiveRates?: { MARKETING: number; UTILITY: number; AUTHENTICATION: number; SERVICE: number }
) => {
  if (status === 'FAILED') {
    return { rate: 0, text: '₹0.00', label: 'Failed (No Charge)', isFree: true };
  }
  const r = effectiveRates || { MARKETING: 1.0, UTILITY: 0.25, AUTHENTICATION: 0.25, SERVICE: 0.5 };
  const cat = (category || '').toUpperCase();
  if (cat === 'SERVICE') {
    return { rate: r.SERVICE, text: `₹${r.SERVICE.toFixed(2)}`, label: 'Service Rate', isFree: r.SERVICE === 0 };
  }
  if (cat === 'UTILITY') {
    return { rate: r.UTILITY, text: `₹${r.UTILITY.toFixed(2)}`, label: 'Utility Rate', isFree: r.UTILITY === 0 };
  }
  if (cat === 'AUTHENTICATION' || cat === 'AUTH' || cat === 'OTP') {
    return { rate: r.AUTHENTICATION, text: `₹${r.AUTHENTICATION.toFixed(2)}`, label: 'Auth / OTP Rate', isFree: r.AUTHENTICATION === 0 };
  }
  return { rate: r.MARKETING, text: `₹${r.MARKETING.toFixed(2)}`, label: 'Marketing Rate', isFree: r.MARKETING === 0 };
};

export const CampaignDetailView: React.FC<CampaignDetailViewProps> = ({ campaignId, onBack }) => {
  const [loading, setLoading] = useState(true);
  const [campaignData, setCampaignData] = useState<any>(null);
  const [recipients, setRecipients] = useState<CampaignRecipientItem[]>([]);
  const [effectiveRates, setEffectiveRates] = useState({
    MARKETING: 1.0,
    UTILITY: 0.25,
    AUTHENTICATION: 0.25,
    SERVICE: 0.5,
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [copiedPhone, setCopiedPhone] = useState<string | null>(null);

  const fetchRecipients = async () => {
    setLoading(true);
    try {
      const [res, wallRes] = await Promise.all([
        api.getCampaignRecipients(campaignId),
        api.getWallet().catch(() => null),
      ]);
      const er = wallRes?.meta_cost_rates || res?.effective_rates || wallRes?.effective_rates || wallRes?.default_rates;
      if (er) {
        setEffectiveRates({
          MARKETING: parseFloat(er.MARKETING || '1.00'),
          UTILITY: parseFloat(er.UTILITY || '0.25'),
          AUTHENTICATION: parseFloat(er.AUTHENTICATION || '0.25'),
          SERVICE: parseFloat(er.SERVICE || '0.50'),
        });
      }
      if (res) {
        setCampaignData({
          id: res.campaign_id,
          name: res.campaign_name,
          status: res.status,
          total_recipients: res.total_recipients,
          sent_count: res.sent_count,
          delivered_count: res.delivered_count,
          failed_count: res.failed_count,
          template_name: res.template_name,
          template_category: res.template_category || 'MARKETING',
          created_at: res.created_at,
        });
        setRecipients(res.recipients || []);
      }
    } catch (err) {
      console.error('Failed to load campaign recipients:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRecipients();
  }, [campaignId]);

  // Filter recipients based on search query & status
  const filteredRecipients = useMemo(() => {
    return recipients.filter((r) => {
      const q = searchQuery.trim().toLowerCase();
      const matchesSearch =
        !q ||
        (r.contact_phone && r.contact_phone.toLowerCase().includes(q)) ||
        (r.contact_name && r.contact_name.toLowerCase().includes(q)) ||
        (r.wamid && r.wamid.toLowerCase().includes(q)) ||
        (r.error_message && r.error_message.toLowerCase().includes(q));

      const matchesStatus =
        statusFilter === 'ALL' ||
        (statusFilter === 'DELIVERED' && (r.status === 'DELIVERED' || r.status === 'READ')) ||
        r.status === statusFilter;

      return matchesSearch && matchesStatus;
    });
  }, [recipients, searchQuery, statusFilter]);

  // Batch rendering with Infinite Scroll for 100 to 2,000+ recipients
  const { visibleCount, hasMore, loadingMore, sentinelRef } = useInfiniteScroll(
    filteredRecipients.length,
    25,
    25
  );
  const visibleRecipients = filteredRecipients.slice(0, visibleCount);

  // Copy phone number helper
  const handleCopy = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedPhone(text);
    setTimeout(() => setCopiedPhone(null), 2000);
  };

  const category = campaignData?.template_category || 'MARKETING';
  const deliveredCount =
    campaignData?.delivered_count ||
    recipients.filter((r) => r.status === 'DELIVERED' || r.status === 'READ').length ||
    (campaignData?.failed_count === 0 ? campaignData?.sent_count : 0) ||
    0;
  const failedCount = recipients.length > 0 ? recipients.filter((r) => r.status === 'FAILED').length : (campaignData?.failed_count || 0);
  const totalCount = campaignData?.total_recipients || recipients.length || 0;

  // Real Total Charges calculation using active client rate
  const totalMetaCharges = recipients
    .reduce((sum, r) => sum + getMessageRealCost(category, r.status, effectiveRates).rate, 0)
    .toFixed(2);

  // Export to Perfectly Aligned PDF Report
  const exportToExcel = () => {
    if (filteredRecipients.length === 0) return;
    const campaignName = (campaignData?.name || `Campaign_${campaignId}`).replace(/[^a-zA-Z0-9_-]+/g, '_');
    const headers = ['#', 'Customer Phone', 'Contact Name', 'Delivery Status', 'Meta Tracking (WAMID)', 'Deducted Amount (INR)', 'Processed Date', 'Delivery Note / Error'];
    const escapeCsv = (val: string) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const rows = filteredRecipients.map((r, i) => {
      const costInfo = getMessageRealCost(category, r.status, effectiveRates);
      const isDelivered = r.status === 'DELIVERED' || r.status === 'READ';
      return [
        i + 1,
        `+${(r.contact_phone || '').replace(/^\+/, '')}`,
        r.contact_name || 'Direct Recipient',
        r.status,
        r.wamid || '—',
        costInfo.rate.toFixed(2),
        r.processed_at ? new Date(r.processed_at).toLocaleString() : 'N/A',
        r.error_message || (isDelivered ? 'Delivered to WhatsApp' : '—'),
      ].map(escapeCsv).join(',');
    });
    const csvContent = '\uFEFF' + [headers.map(escapeCsv).join(','), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${campaignName}_${statusFilter}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const exportToPDF = () => {
    if (filteredRecipients.length === 0) return;

    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      alert('Please allow popups to generate the PDF report.');
      return;
    }

    const campaignName = campaignData?.name || `Campaign #${campaignId}`;

    const errorCounts: Record<string, { count: number; desc: string }> = {};
    filteredRecipients
      .filter((r) => r.status === 'FAILED')
      .forEach((r) => {
        const msg = r.error_message || 'Unknown delivery error';
        if (msg.includes('131049')) {
          errorCounts['Meta Error 131049'] = {
            count: (errorCounts['Meta Error 131049']?.count || 0) + 1,
            desc: 'Meta anti-spam / ecosystem health limit on Marketing messages.',
          };
        } else if (msg.includes('131026')) {
          errorCounts['Meta Error 131026'] = {
            count: (errorCounts['Meta Error 131026']?.count || 0) + 1,
            desc: 'Phone number not registered or inactive on WhatsApp.',
          };
        } else if (msg.includes('130472')) {
          errorCounts['Meta Error 130472'] = {
            count: (errorCounts['Meta Error 130472']?.count || 0) + 1,
            desc: "User's number is part of a Meta experiment group.",
          };
        } else {
          const codeMatch = msg.match(/Meta Error\s+(\d+)/i);
          const key = codeMatch ? `Meta Error ${codeMatch[1]}` : 'Other Error';
          errorCounts[key] = {
            count: (errorCounts[key]?.count || 0) + 1,
            desc: msg.slice(0, 90),
          };
        }
      });

    const errorSummaryHtml = Object.keys(errorCounts).length > 0
      ? `<div style="margin-bottom: 12px; padding: 8px 12px; background: #fff1f2; border: 1px solid #fecdd3; border-radius: 6px; font-size: 10px;">
          <div style="font-weight: 800; color: #be123c; margin-bottom: 4px; text-transform: uppercase;">Failed Delivery Breakdown</div>
          ${Object.entries(errorCounts)
            .map(([code, info]) => `<div style="margin: 2px 0; color: #334155;"><strong>${code} (${info.count}):</strong> ${info.desc}</div>`)
            .join('')}
        </div>`
      : '';

    const rowsHtml = filteredRecipients
      .map((r, i) => {
        const costInfo = getMessageRealCost(category, r.status, effectiveRates);
        const isDelivered = r.status === 'DELIVERED' || r.status === 'READ';
        const isFailed = r.status === 'FAILED';
        const badgeColor = isDelivered ? '#047857' : isFailed ? '#be123c' : '#0369a1';
        const badgeBg = isDelivered ? '#ecfdf5' : isFailed ? '#fff1f2' : '#f0f9ff';
        const badgeBorder = isDelivered ? '#a7f3d0' : isFailed ? '#fecdd3' : '#bae6fd';

        return `
          <tr>
            <td style="text-align: center; color: #64748b; font-size: 10px;">${i + 1}</td>
            <td style="font-family: monospace; font-weight: 700; color: #0f172a;">+${(r.contact_phone || '').replace(/^\+/, '')}</td>
            <td style="color: #334155;">${r.contact_name || 'Direct Recipient'}</td>
            <td>
              <span style="display: inline-block; padding: 2px 7px; border-radius: 9999px; font-size: 9px; font-weight: 800; background-color: ${badgeBg}; color: ${badgeColor}; border: 1px solid ${badgeBorder}; text-transform: uppercase;">
                ${r.status}
              </span>
            </td>
            <td style="font-family: monospace; font-size: 9px; color: #64748b; max-width: 140px; word-break: break-all;">
              ${r.wamid || '—'}
            </td>
            <td style="text-align: right; font-family: monospace; font-weight: 800; color: ${costInfo.isFree ? '#059669' : '#0f172a'}; font-size: 11px;">
              ${costInfo.text}
              <div style="font-size: 8px; font-weight: normal; color: #94a3b8;">${costInfo.label}</div>
            </td>
            <td style="font-size: 10px; color: #64748b; white-space: nowrap;">
              ${r.processed_at ? new Date(r.processed_at).toLocaleString() : 'N/A'}
            </td>
            <td style="font-size: 9px; color: ${isFailed ? '#e11d48' : '#64748b'};">
              ${r.error_message || (isDelivered ? 'Delivered' : '—')}
            </td>
          </tr>
        `;
      })
      .join('');

    const htmlContent = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <title>${campaignName} - Official WhatsApp Delivery & Meta Cost Statement</title>
        <style>
          @page {
            size: A4 portrait;
            margin: 10mm 12mm;
          }
          * {
            box-sizing: border-box;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          body {
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
            color: #0f172a;
            margin: 0;
            padding: 0;
            font-size: 11px;
            line-height: 1.4;
          }
          .watermark {
            position: fixed;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%) rotate(-25deg);
            width: 340px;
            height: auto;
            opacity: 0.10;
            pointer-events: none;
            z-index: 0;
          }
          .header-table {
            width: 100%;
            border-bottom: 2.5px solid #075E54;
            padding-bottom: 12px;
            margin-bottom: 14px;
          }
          .title {
            font-size: 17px;
            font-weight: 900;
            color: #075E54;
            margin: 0;
            letter-spacing: -0.3px;
          }
          .subtitle {
            font-size: 10px;
            color: #64748b;
            margin: 2px 0 0 0;
          }
          .meta-box {
            text-align: right;
            font-size: 10px;
            color: #475569;
          }
          .summary-grid {
            display: grid;
            grid-template-columns: repeat(4, 1fr);
            gap: 8px;
            margin-bottom: 14px;
          }
          .summary-card {
            background-color: #f8fafc;
            border: 1px solid #e2e8f0;
            border-radius: 8px;
            padding: 8px 10px;
          }
          .summary-label {
            font-size: 9px;
            font-weight: 800;
            text-transform: uppercase;
            color: #64748b;
            letter-spacing: 0.4px;
          }
          .summary-value {
            font-size: 17px;
            font-weight: 900;
            color: #0f172a;
            margin-top: 2px;
          }
          .val-green { color: #047857; }
          .val-red { color: #e11d48; }
          .val-cost { color: #075E54; }

          table.data-table {
            width: 100%;
            border-collapse: collapse;
            font-size: 10px;
          }
          table.data-table th {
            background-color: #f1f5f9;
            color: #475569;
            text-align: left;
            padding: 7px 8px;
            font-weight: 800;
            text-transform: uppercase;
            font-size: 8.5px;
            letter-spacing: 0.4px;
            border-top: 1px solid #cbd5e1;
            border-bottom: 1.5px solid #cbd5e1;
          }
          table.data-table td {
            padding: 6.5px 8px;
            border-bottom: 1px solid #f1f5f9;
            vertical-align: middle;
          }
          table.data-table tr:nth-child(even) {
            background-color: #fafbfc;
          }
          .footer-note {
            margin-top: 16px;
            border-top: 1px solid #e2e8f0;
            padding-top: 8px;
            font-size: 9.5px;
            color: #94a3b8;
            display: flex;
            justify-content: space-between;
          }
        </style>
      </head>
      <body>
        <img src="${window.location.origin}/assets/BB-logo.png" class="watermark" alt="" />
        <table class="header-table">
          <tr>
            <td style="border: none; padding: 0;">
              <div class="title">BitByte Technologies — WhatsApp Audit Report</div>
              <div class="subtitle">Official Meta Cloud API Recipient & Billing Statement • Campaign: <strong>${campaignName}</strong></div>
            </td>
            <td style="border: none; padding: 0; text-align: right;" class="meta-box">
              <img src="${window.location.origin}/assets/BB-logo.png" alt="BitByte" style="height: 36px; width: auto; margin-bottom: 4px; display: inline-block;" />
              <div>Category: <strong style="color: #075E54;">${category}</strong></div>
              <div>Generated: <strong>${new Date().toLocaleString()}</strong></div>
              <div>Master Gateway: <strong>+91 99444 95366</strong></div>
            </td>
          </tr>
        </table>

        <div class="summary-grid">
          <div class="summary-card">
            <div class="summary-label">Target Contacts</div>
            <div class="summary-value">${totalCount}</div>
          </div>
          <div class="summary-card">
            <div class="summary-label">Delivered</div>
            <div class="summary-value val-green">${deliveredCount}</div>
          </div>
          <div class="summary-card">
            <div class="summary-label">Failed (Undelivered)</div>
            <div class="summary-value val-red">${failedCount}</div>
          </div>
          <div class="summary-card">
            <div class="summary-label">Total Real Meta Charges</div>
            <div class="summary-value val-cost">₹${totalMetaCharges}</div>
          </div>
        </div>

        ${errorSummaryHtml}
        <table class="data-table">
          <thead>
            <tr>
              <th style="width: 25px; text-align: center;">#</th>
              <th>Customer Phone</th>
              <th>Contact Name</th>
              <th>Status</th>
              <th>Meta Tracking (WAMID)</th>
              <th style="text-align: right;">Meta Rate (₹)</th>
              <th>Date & Time</th>
              <th>Delivery Note</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>

        <div class="footer-note">
          <div>BitByte Technologies WhatsApp SaaS Gateway • Meta Official Business Solution</div>
          <div>Meta India Pricing: Marketing ₹0.86 | Utility ₹0.12 | Auth/OTP ₹0.12 | Failed: ₹0.00 (No Charge)</div>
        </div>

        <script>
          window.onload = function() {
            window.focus();
            window.print();
          };
        </script>
      </body>
      </html>
    `;

    printWindow.document.open();
    printWindow.document.write(htmlContent);
    printWindow.document.close();
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Top Navigation Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
        <div className="flex items-center space-x-3">
          <button
            type="button"
            onClick={onBack}
            className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors flex items-center justify-center shrink-0"
            title="Back to Broadcast Logs"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <div className="flex items-center space-x-2">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                Broadcast Detailed Logs
              </span>
              <span className="text-xs text-slate-300">•</span>
              <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-emerald-50 text-emerald-800 border border-emerald-200">
                {category}
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight mt-0.5">
              {campaignData?.name || `Campaign #${campaignId}`}
            </h1>
          </div>
        </div>

        <div className="flex items-center space-x-2.5 self-start sm:self-auto">
          <button
            type="button"
            onClick={fetchRecipients}
            disabled={loading}
            className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition-all flex items-center space-x-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          {/* Download Report (PDF) Button */}
          <button
            type="button"
            onClick={exportToPDF}
            disabled={filteredRecipients.length === 0}
            className="px-4 py-2 rounded-xl bg-[#075E54] hover:bg-[#064E3B] text-white text-xs font-bold transition-all shadow-xs flex items-center space-x-1.5 disabled:opacity-50"
          >
            <Printer className="w-4 h-4" />
            <span>Download Report</span>
          </button>

          {/* Download Excel Button */}
          <button
            type="button"
            onClick={exportToExcel}
            disabled={filteredRecipients.length === 0}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-all shadow-xs flex items-center space-x-1.5 disabled:opacity-50"
          >
            <span>Download Excel</span>
          </button>
        </div>
      </div>

      {/* Summary Stat Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Total Recipients */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Total Target Contacts
            </p>
            <p className="text-2xl font-black text-slate-900 mt-1">{totalCount}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center">
            <Users className="w-5 h-5" />
          </div>
        </div>

        {/* Delivered */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Delivered
            </p>
            <p className="text-2xl font-black text-emerald-600 mt-1">{deliveredCount}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>

        {/* Failed */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Failed Deliveries
            </p>
            <p className="text-2xl font-black text-rose-600 mt-1">{failedCount}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
            <XCircle className="w-5 h-5" />
          </div>
        </div>

        {/* Total Account Deductions */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Total Deducted from Account
            </p>
            <p className="text-2xl font-black text-[#075E54] mt-1">
              ₹{totalMetaCharges}
            </p>
            <p className="text-[10px] text-slate-400 mt-0.5 font-medium">
              Actual Deducted Amount
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-[#075E54] flex items-center justify-center text-xs font-black">
            ₹
          </div>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          {/* Search Box */}
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by phone number, name or WAMID..."
              className="w-full pl-9 pr-3 py-2 text-xs font-semibold border border-slate-200 rounded-xl focus:outline-none focus:border-[#075E54]"
            />
          </div>

          {/* Status Filters */}
          <div className="flex items-center space-x-1.5 overflow-x-auto pb-1 sm:pb-0">
            {['ALL', 'DELIVERED', 'SENT', 'FAILED', 'PENDING'].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all shrink-0 ${
                  statusFilter === st
                    ? 'bg-[#075E54] text-white shadow-2xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        {/* Table Content */}
        {loading ? (
          <TableSkeleton rows={8} cols={7} />
        ) : filteredRecipients.length === 0 ? (
          <div className="py-16 text-center text-xs text-slate-500 space-y-2">
            <Users className="w-10 h-10 text-slate-300 mx-auto" />
            <p className="font-bold text-slate-700">No recipient logs match your filter</p>
            <p className="text-[11px] text-slate-400">
              {recipients.length === 0
                ? 'This campaign was dispatched before detailed recipient tracking was enabled.'
                : 'Try clearing your search query or changing status filters.'}
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-100 text-slate-500 uppercase tracking-wider font-semibold">
                  <tr>
                    <th className="py-3 px-4 w-12 text-center">#</th>
                    <th className="py-3 px-4">Customer Phone</th>
                    <th className="py-3 px-4">Contact Name</th>
                    <th className="py-3 px-4">Delivery Status</th>
                    <th className="py-3 px-4">Meta Tracking (WAMID)</th>
                    <th className="py-3 px-4 text-right">Deducted from Account (₹)</th>
                    <th className="py-3 px-4">Processed Date</th>
                    <th className="py-3 px-4">Delivery Note / Error</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {visibleRecipients.map((r, index) => {
                    const isDelivered = r.status === 'DELIVERED' || r.status === 'READ';
                    const isFailed = r.status === 'FAILED';
                    const isSent = r.status === 'SENT';
                    const costInfo = getMessageRealCost(category, r.status, effectiveRates);

                    return (
                      <tr key={r.id || index} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3.5 px-4 font-mono text-[11px] text-slate-400 text-center">
                          {index + 1}
                        </td>

                        {/* Customer Phone */}
                        <td className="py-3.5 px-4">
                          <div className="flex items-center space-x-2">
                            <span className="font-mono font-bold text-slate-900 text-xs">
                              {r.contact_phone ? `+${r.contact_phone.replace(/^\+/, '')}` : 'N/A'}
                            </span>
                            {r.contact_phone && (
                              <button
                                type="button"
                                onClick={() => handleCopy(r.contact_phone)}
                                className="p-1 text-slate-400 hover:text-emerald-700 transition-colors rounded"
                                title="Copy Number"
                              >
                                {copiedPhone === r.contact_phone ? (
                                  <Check className="w-3 h-3 text-emerald-600" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                              </button>
                            )}
                          </div>
                        </td>

                        {/* Contact Name */}
                        <td className="py-3.5 px-4 font-semibold text-slate-800">
                          {r.contact_name || 'Direct Recipient'}
                        </td>

                        {/* Status */}
                        <td className="py-3.5 px-4">
                          {isDelivered && (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              <CheckCircle2 className="w-3 h-3 mr-1 text-emerald-600" />
                              DELIVERED
                            </span>
                          )}
                          {isSent && (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-sky-50 text-sky-700 border border-sky-200">
                              <Send className="w-3 h-3 mr-1 text-sky-600" />
                              SENT (DISPATCHED)
                            </span>
                          )}
                          {isFailed && (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                              <XCircle className="w-3 h-3 mr-1 text-rose-600" />
                              FAILED
                            </span>
                          )}
                          {!isDelivered && !isSent && !isFailed && (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600">
                              <Clock className="w-3 h-3 mr-1" />
                              {r.status || 'PENDING'}
                            </span>
                          )}
                        </td>

                        {/* Meta Tracking WAMID */}
                        <td className="py-3.5 px-4 font-mono text-[11px] text-slate-500 max-w-[180px] truncate" title={r.wamid}>
                          {r.wamid ? (
                            <div className="flex items-center space-x-1">
                              <span className="truncate">{r.wamid}</span>
                              <button
                                type="button"
                                onClick={() => handleCopy(r.wamid)}
                                className="shrink-0 p-0.5 text-slate-400 hover:text-slate-700"
                              >
                                {copiedPhone === r.wamid ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                              </button>
                            </div>
                          ) : (
                            <span className="text-slate-300">N/A</span>
                          )}
                        </td>

                        {/* Actual Deducted Amount for this message */}
                        <td className="py-3.5 px-4 text-right">
                          <div className="flex flex-col items-end">
                            <span
                              className={`font-mono font-bold text-xs ${
                                costInfo.isFree ? 'text-emerald-700' : 'text-slate-900'
                              }`}
                            >
                              {costInfo.text}
                            </span>
                            <span className="text-[10px] text-slate-400">
                              {r.status === 'FAILED' ? 'Not Deducted (₹0.00)' : 'Deducted from Account'}
                            </span>
                          </div>
                        </td>

                        {/* Processed Date */}
                        <td className="py-3.5 px-4 text-slate-500 text-[11px]">
                          {r.processed_at ? new Date(r.processed_at).toLocaleString() : 'N/A'}
                        </td>

                        {/* Error Note */}
                        <td className="py-3.5 px-4 text-[11px]">
                          {r.error_message ? (
                            <div className="text-rose-600 flex items-start space-x-1">
                              <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                              <span className="leading-tight">{r.error_message}</span>
                            </div>
                          ) : isDelivered ? (
                            <span className="text-emerald-700 font-medium">Delivered to WhatsApp</span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Infinite Scroll Footer */}
            <InfiniteScrollFooter
              hasMore={hasMore}
              loadingMore={loadingMore}
              sentinelRef={sentinelRef}
              shownCount={visibleRecipients.length}
              totalCount={filteredRecipients.length}
            />
          </>
        )}
      </div>
    </div>
  );
};
