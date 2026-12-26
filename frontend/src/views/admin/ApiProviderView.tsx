import { useEffect, useState } from 'react';
import { Key, Copy, Check, Plus, Trash2, Code2, FileText, Send, Terminal } from 'lucide-react';
import { api } from '../../services/api';

interface ApiKeyItem {
  id: number;
  project_name: string;
  key: string;
  template_name?: string;
  client_name?: string;
  is_active: boolean;
  created_at: string;
}

export function ApiProviderView() {
  const [apiKeys, setApiKeys] = useState<ApiKeyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [projectName, setProjectName] = useState('');
  const [templateName, setTemplateName] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [selectedKey, setSelectedKey] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  const loadKeys = async () => {
    setLoading(true);
    try {
      const res = await api.getClientApiKeys();
      const list: ApiKeyItem[] = res?.results || (Array.isArray(res) ? res : []);
      setApiKeys(list);
      if (list.length > 0 && !selectedKey) {
        setSelectedKey(list[0].key);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load API keys');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadKeys();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectName.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const created = await api.createClientApiKey({
        project_name: projectName.trim(),
        template_name: templateName.trim() || undefined,
      });
      setProjectName('');
      setTemplateName('');
      if (created?.key) setSelectedKey(created.key);
      await loadKeys();
    } catch (err: any) {
      setError(err?.message || 'Failed to create API key');
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (id: number) => {
    if (!window.confirm('Revoke and delete this API key?')) return;
    try {
      await api.deleteClientApiKey(id);
      setApiKeys((prev) => prev.filter((k) => k.id !== id));
    } catch (err: any) {
      setError(err?.message || 'Failed to delete API key');
    }
  };

  const copyText = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const activeKey = selectedKey || apiKeys[0]?.key || 'bb_live_YOUR_API_KEY';
  const baseUrl = window.location.origin.includes('localhost')
    ? 'https://whatsapp-automations-jy7s.onrender.com'
    : window.location.origin;

  const billCurlSnippet = `curl -X POST "${baseUrl}/api/templates/send_template/" \\
  -H "Content-Type: application/json" \\
  -H "X-API-KEY: ${activeKey}" \\
  -d '{
    "phone_number": "919876543210",
    "template_name": "your_approved_utility_pdf_template",
    "document_url": "https://your-billing-app.com/invoices/INV-101.pdf",
    "variables": ["Customer Name", "INV-101", "₹5,000"]
  }'`;

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-[#075E54] to-[#0f766e] rounded-2xl p-6 text-white shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/15 text-[11px] font-bold uppercase tracking-wider mb-2">
            <Code2 className="w-3.5 h-3.5" />
            <span>External Billing & ERP API</span>
          </div>
          <h1 className="text-2xl font-black tracking-tight">API Provider</h1>
          <p className="text-xs text-emerald-100 mt-1">
            Generate API keys for Billing, Quotation PDF, and ERP software to send WhatsApp messages automatically without customer "Hi".
          </p>
        </div>
        <div className="bg-white/10 border border-white/20 rounded-xl px-4 py-2.5 text-xs">
          <div className="text-emerald-200 font-semibold">Total Active Keys</div>
          <div className="text-2xl font-black">{apiKeys.length}</div>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
          {error}
        </div>
      )}

      {/* Generate New API Key */}
      <form onSubmit={handleCreate} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <Plus className="w-4 h-4 text-[#075E54]" />
          <span>Generate New API Key</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="text"
            required
            value={projectName}
            onChange={(e) => setProjectName(e.target.value)}
            placeholder="Software / Project Name (e.g. BitByte Billing)"
            className="px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-[#075E54]/20 focus:border-[#075E54]"
          />
          <input
            type="text"
            value={templateName}
            onChange={(e) => setTemplateName(e.target.value)}
            placeholder="Default Template Name (optional)"
            className="px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-[#075E54]/20 focus:border-[#075E54]"
          />
          <button
            type="submit"
            disabled={creating}
            className="px-4 py-2.5 rounded-xl bg-[#075E54] hover:bg-[#064E3B] text-white text-xs font-bold transition-all flex items-center justify-center gap-2 disabled:opacity-50"
          >
            <Key className="w-4 h-4" />
            <span>{creating ? 'Generating...' : 'Generate API Key'}</span>
          </button>
        </div>
      </form>

      {/* Active API Keys Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900">Your API Keys</h2>
          <span className="text-[11px] text-slate-400">Click any key to preview in code snippet below</span>
        </div>
        {loading ? (
          <div className="p-6 text-center text-xs text-slate-400">Loading API keys...</div>
        ) : apiKeys.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            No API keys yet. Generate one above to connect your billing or ERP software.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500 font-bold">
                <tr>
                  <th className="py-3 px-4">Project</th>
                  <th className="py-3 px-4">API Key (X-API-KEY)</th>
                  <th className="py-3 px-4">Default Template</th>
                  <th className="py-3 px-4">Created</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {apiKeys.map((k) => (
                  <tr
                    key={k.id}
                    onClick={() => setSelectedKey(k.key)}
                    className={`cursor-pointer hover:bg-slate-50/80 transition-colors ${
                      selectedKey === k.key ? 'bg-emerald-50/40' : ''
                    }`}
                  >
                    <td className="py-3 px-4 font-bold text-slate-900">{k.project_name}</td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-700">
                      <span className="bg-slate-100 px-2 py-1 rounded-md">{k.key}</span>
                    </td>
                    <td className="py-3 px-4 text-slate-500">{k.template_name || '—'}</td>
                    <td className="py-3 px-4 text-slate-400">
                      {k.created_at ? new Date(k.created_at).toLocaleDateString() : '—'}
                    </td>
                    <td className="py-3 px-4 text-right space-x-2" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => copyText(k.key, `key-${k.id}`)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold"
                      >
                        {copiedId === `key-${k.id}` ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedId === `key-${k.id}` ? 'Copied' : 'Copy'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(k.id)}
                        className="inline-flex items-center p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                        title="Delete API Key"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Ready-to-Use Billing / Quotation PDF Snippet */}
      <div className="bg-slate-900 rounded-2xl p-5 text-slate-100 shadow-xs space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-bold text-emerald-400">
            <Terminal className="w-4 h-4" />
            <span>Billing / Quotation PDF Send — API Request (cURL)</span>
          </div>
          <button
            type="button"
            onClick={() => copyText(billCurlSnippet, 'curl-snippet')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-bold"
          >
            {copiedId === 'curl-snippet' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedId === 'curl-snippet' ? 'Copied!' : 'Copy Snippet'}</span>
          </button>
        </div>
        <pre className="text-[11px] font-mono text-slate-200 overflow-x-auto leading-relaxed bg-black/30 p-4 rounded-xl">
          {billCurlSnippet}
        </pre>
        <div className="flex flex-wrap gap-4 text-[11px] text-slate-400 pt-1">
          <span className="inline-flex items-center gap-1"><FileText className="w-3.5 h-3.5 text-emerald-400" /> Use an approved <strong>Utility</strong> template with Document header</span>
          <span className="inline-flex items-center gap-1"><Send className="w-3.5 h-3.5 text-emerald-400" /> Delivers directly without customer "Hi"</span>
        </div>
      </div>
    </div>
  );
}
