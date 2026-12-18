import React, { useEffect, useState } from 'react';
import { Lock, Unlock, ShieldCheck, Plus, Eye, EyeOff, Send, Upload } from 'lucide-react';
import { getAccessToken } from '../../services/api';

interface SecureRecord {
  id: number;
  encrypted_payload: string;
  decrypted: {
    name?: string;
    phone?: string;
    email?: string;
    secret_note?: string;
  };
  created_at: string;
}

export const SecureDataView: React.FC = () => {
  const [records, setRecords] = useState<SecureRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', email: '', secret_note: '' });
  const [revealedIds, setRevealedIds] = useState<Record<number, boolean>>({});
  const [sendingId, setSendingId] = useState<number | null>(null);
  const [pdfDecrypted, setPdfDecrypted] = useState<SecureRecord['decrypted'] | null>(null);
  const [decryptingPdf, setDecryptingPdf] = useState(false);
  const [publicKeyPem, setPublicKeyPem] = useState('');
  const [privateKeyPem, setPrivateKeyPem] = useState('');
  const [generatingKeys, setGeneratingKeys] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const authHeaders = () => {
    const token = getAccessToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  };

  const fetchRecords = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/core/secure-data/', { headers: authHeaders() });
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

  useEffect(() => {
    fetchRecords();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setBanner(null);
    try {
      const res = await fetch('/api/core/secure-data/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save');
      setForm({ name: '', phone: '', email: '', secret_note: '' });
      setBanner({ type: 'success', text: `Record #${data.id} encrypted & saved in DB!` });
      await fetchRecords();
    } catch (err: any) {
      setBanner({ type: 'error', text: err.message || 'Save failed' });
    } finally {
      setSaving(false);
    }
  };

  const toggleReveal = (id: number) => {
    setRevealedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleSendPdf = async (id: number) => {
    setSendingId(id);
    setBanner(null);
    try {
      const res = await fetch(`/api/core/secure-data/${id}/send-pdf/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify(publicKeyPem ? { public_key_pem: publicKeyPem } : {}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to send PDF');
      setBanner({ type: 'success', text: data.message || 'PDF sent via WhatsApp!' });
    } catch (err: any) {
      setBanner({ type: 'error', text: err.message || 'Send failed' });
    } finally {
      setSendingId(null);
    }
  };

  const handleDecryptPdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setDecryptingPdf(true);
    setPdfDecrypted(null);
    setBanner(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      if (privateKeyPem.trim()) fd.append('private_key_pem', privateKeyPem.trim());
      const res = await fetch('/api/core/secure-data/decrypt-pdf/', {
        method: 'POST',
        headers: authHeaders(),
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to decrypt PDF');
      setPdfDecrypted(data.decrypted);
    } catch (err: any) {
      setBanner({ type: 'error', text: err.message || 'Decrypt failed' });
    } finally {
      setDecryptingPdf(false);
      e.target.value = '';
    }
  };

  const handleGenerateKeys = async () => {
    setGeneratingKeys(true);
    setBanner(null);
    try {
      const res = await fetch('/api/core/secure-data/generate-keys/', {
        method: 'POST',
        headers: authHeaders(),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to generate keys');
      setPublicKeyPem(data.public_key_pem || '');
      setPrivateKeyPem(data.private_key_pem || '');
      setBanner({ type: 'success', text: 'RSA-2048 Public & Private Key Pair generated! Save your Private Key safely.' });
    } catch (err: any) {
      setBanner({ type: 'error', text: err.message || 'Key generation failed' });
    } finally {
      setGeneratingKeys(false);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto pb-12">
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
        <div>
          <div className="flex items-center space-x-2">
            <ShieldCheck className="w-5 h-5 text-[#075E54]" />
            <h1 className="text-lg font-black text-slate-900">Secure Data (Encrypted Store)</h1>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Admin-only standalone module. All fields are encrypted (Fernet / AES) before saving to PostgreSQL.
          </p>
        </div>
      </div>

      {/* Input Form */}
      <form onSubmit={handleSave} className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <h2 className="text-xs font-black uppercase text-slate-700">Add New Encrypted Record</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <input
            type="text"
            placeholder="Name"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className="px-3 py-2 border border-slate-200 rounded-xl"
          />
          <input
            type="text"
            placeholder="Phone Number"
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
            className="px-3 py-2 border border-slate-200 rounded-xl"
          />
          <input
            type="email"
            placeholder="Email"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            className="px-3 py-2 border border-slate-200 rounded-xl"
          />
          <input
            type="text"
            placeholder="Secret Note / Salary / ID"
            value={form.secret_note}
            onChange={(e) => setForm({ ...form, secret_note: e.target.value })}
            className="px-3 py-2 border border-slate-200 rounded-xl"
          />
        </div>
        {banner && (
          <div
            className={`px-4 py-2.5 rounded-xl text-xs font-bold border ${
              banner.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {banner.text}
          </div>
        )}
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-[#075E54] hover:bg-[#064E3B] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>{saving ? 'Encrypting...' : 'Encrypt & Save to DB'}</span>
        </button>
      </form>

      {/* RSA Public / Private Key Pair */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xs font-black uppercase text-slate-700">Zero-Trust RSA Public / Private Key</h2>
            <p className="text-[11px] text-slate-500">Generate a key pair: Public Key locks the PDF, Private Key unlocks it (never stored on server).</p>
          </div>
          <button
            type="button"
            disabled={generatingKeys}
            onClick={handleGenerateKeys}
            className="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
          >
            {generatingKeys ? 'Generating...' : 'Generate RSA Key Pair'}
          </button>
        </div>
        {(publicKeyPem || privateKeyPem) && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11px]">
            <div>
              <label className="block font-bold text-slate-600 mb-1">Public Key (Locks PDF)</label>
              <textarea
                rows={4}
                value={publicKeyPem}
                onChange={(e) => setPublicKeyPem(e.target.value)}
                className="w-full p-2 border border-slate-200 rounded-xl font-mono text-[10px]"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-600 mb-1">Private Key (Unlocks PDF — Keep Secret!)</label>
              <textarea
                rows={4}
                value={privateKeyPem}
                onChange={(e) => setPrivateKeyPem(e.target.value)}
                className="w-full p-2 border border-slate-200 rounded-xl font-mono text-[10px]"
              />
            </div>
          </div>
        )}
      </div>

      {/* Decrypt Downloaded PDF */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-3">
        <h2 className="text-xs font-black uppercase text-slate-700">Decrypt Downloaded WhatsApp PDF</h2>
        <label className="inline-flex items-center space-x-2 px-4 py-2 rounded-xl border border-dashed border-[#075E54] text-[#075E54] text-xs font-bold hover:bg-emerald-50 cursor-pointer">
          <Upload className="w-4 h-4" />
          <span>{decryptingPdf ? 'Decrypting...' : 'Upload Encrypted PDF to View Data'}</span>
          <input type="file" accept=".pdf" onChange={handleDecryptPdfUpload} className="hidden" />
        </label>
        {pdfDecrypted && (
          <div className="bg-emerald-50 border border-emerald-200 p-3 rounded-xl grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div><span className="text-slate-500">Name:</span> <b>{pdfDecrypted.name || '-'}</b></div>
            <div><span className="text-slate-500">Phone:</span> <b>{pdfDecrypted.phone || '-'}</b></div>
            <div><span className="text-slate-500">Email:</span> <b>{pdfDecrypted.email || '-'}</b></div>
            <div><span className="text-slate-500">Secret:</span> <b>{pdfDecrypted.secret_note || '-'}</b></div>
          </div>
        )}
      </div>

      {/* Records Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-100">
          <h2 className="text-sm font-bold text-slate-900">Stored Records ({records.length})</h2>
        </div>
        <div className="divide-y divide-slate-100">
          {loading ? (
            <div className="p-8 text-center text-xs text-slate-400">Loading...</div>
          ) : records.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">No encrypted records yet.</div>
          ) : (
            records.map((r) => {
              const isOpen = !!revealedIds[r.id];
              const handleDecryptPdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setDecryptingPdf(true);
    setPdfDecrypted(null);
    setBanner(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      if (privateKeyPem.trim()) fd.append('private_key_pem', privateKeyPem.trim());
      const res = await fetch('/api/core/secure-data/decrypt-pdf/', {
        method: 'POST',
        headers: authHeaders(),
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to decrypt PDF');
      setPdfDecrypted(data.decrypted);
    } catch (err: any) {
      setBanner({ type: 'error', text: err.message || 'Decrypt failed' });
    } finally {
      setDecryptingPdf(false);
      e.target.value = '';
    }
  };

  const handleGenerateKeys = async () => {
    setGeneratingKeys(true);
    setBanner(null);
    try {
      const res = await fetch('/api/core/secure-data/generate-keys/', {
        method: 'POST',
        headers: authHeaders(),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to generate keys');
      setPublicKeyPem(data.public_key_pem || '');
      setPrivateKeyPem(data.private_key_pem || '');
      setBanner({ type: 'success', text: 'RSA-2048 Public & Private Key Pair generated! Save your Private Key safely.' });
    } catch (err: any) {
      setBanner({ type: 'error', text: err.message || 'Key generation failed' });
    } finally {
      setGeneratingKeys(false);
    }
  };

  return (
                <div key={r.id} className="p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2">
                      {isOpen ? <Unlock className="w-4 h-4 text-emerald-600" /> : <Lock className="w-4 h-4 text-amber-600" />}
                      <span className="font-bold text-slate-800">Record #{r.id}</span>
                      <span className="text-slate-400">{new Date(r.created_at).toLocaleString()}</span>
                    </div>
                    <div className="flex items-center space-x-2">
                      <button
                        type="button"
                        disabled={sendingId === r.id}
                        onClick={() => handleSendPdf(r.id)}
                        className="inline-flex items-center space-x-1 px-3 py-1 rounded-lg bg-[#075E54] hover:bg-[#064E3B] text-white font-bold disabled:opacity-50 cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>{sendingId === r.id ? 'Sending...' : 'Send PDF'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleReveal(r.id)}
                        className="inline-flex items-center space-x-1 px-3 py-1 rounded-lg border border-slate-200 font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        {isOpen ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        <span>{isOpen ? 'Hide' : 'Decrypt'}</span>
                      </button>
                    </div>
                  </div>
                  <div className="bg-slate-50 p-2.5 rounded-xl font-mono text-[11px] text-slate-600 break-all">
                    <span className="font-bold text-slate-700">DB Encrypted: </span>
                    {r.encrypted_payload}
                  </div>
                  {isOpen && (
                    <div className="bg-emerald-50 border border-emerald-200 p-3 rounded-xl grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <div><span className="text-slate-500">Name:</span> <b>{r.decrypted.name || '-'}</b></div>
                      <div><span className="text-slate-500">Phone:</span> <b>{r.decrypted.phone || '-'}</b></div>
                      <div><span className="text-slate-500">Email:</span> <b>{r.decrypted.email || '-'}</b></div>
                      <div><span className="text-slate-500">Secret:</span> <b>{r.decrypted.secret_note || '-'}</b></div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
