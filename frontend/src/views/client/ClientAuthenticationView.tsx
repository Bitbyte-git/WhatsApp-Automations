import React, { useState, useEffect } from 'react';
import {
  Key,
  ShieldCheck,
  Copy,
  Check,
  Code,
  Terminal,
  Plus,
  Trash2,
  FolderGit2,
  CheckCircle2,
} from 'lucide-react';
import { api } from '../../services/api';
import { Modal } from '../../components/Modal';

interface ClientApiKeyItem {
  id: number;
  project_name: string;
  key: string;
  template_name: string;
  is_active: boolean;
  last_used_at: string | null;
  created_at: string;
}

export const ClientAuthenticationView: React.FC = () => {
  const [activeCodeTab, setActiveCodeTab] = useState<'express' | 'js' | 'curl' | 'python' | 'php'>('express');
  const [copiedKeyId, setCopiedKeyId] = useState<number | string | null>(null);
  const [copiedEndpoint, setCopiedEndpoint] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  // Project API Keys state
  const [apiKeys, setApiKeys] = useState<ClientApiKeyItem[]>([]);
  const [selectedKey, setSelectedKey] = useState<ClientApiKeyItem | null>(null);
  const [loadingKeys, setLoadingKeys] = useState(true);

  // Modal State for Generating API Key
  const [modalOpen, setModalOpen] = useState(false);
  const [projectName, setProjectName] = useState('');
  const [generating, setGenerating] = useState(false);
  const [modalError, setModalError] = useState('');
  const [createdKeyData, setCreatedKeyData] = useState<ClientApiKeyItem | null>(null);

  const backendBase = (import.meta.env.DEV
    ? '/api'
    : import.meta.env.VITE_API_BASE_URL || 'https://whatsapp-automations-jy7s.onrender.com/api'
  ).replace(/\/$/, '');
  const apiEndpoint = `${backendBase}/otp/send/`;

  const loadApiKeys = async () => {
    setLoadingKeys(true);
    try {
      const res = await api.getClientApiKeys();
      const keysList = res.results || (Array.isArray(res) ? res : []);
      setApiKeys(keysList);
      if (keysList.length > 0 && !selectedKey) {
        setSelectedKey(keysList[0]);
      }
    } catch {
      setApiKeys([]);
    } finally {
      setLoadingKeys(false);
    }
  };

  useEffect(() => {
    loadApiKeys();
  }, []);

  const currentKeyString = selectedKey?.key || (apiKeys[0]?.key || '<YOUR_PROJECT_API_KEY>');
  const currentProjectName = selectedKey?.project_name || 'My Application';

  const handleGenerateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectName.trim()) {
      setModalError('Enter a valid Project / App Name.');
      return;
    }
    setGenerating(true);
    setModalError('');
    try {
      const created = await api.createClientApiKey({
        project_name: projectName.trim(),
      });
      setCreatedKeyData(created);
      await loadApiKeys();
      setSelectedKey(created);
    } catch (err: any) {
      setModalError(err.message || 'Failed to create Project API Key');
    } finally {
      setGenerating(false);
    }
  };

  const handleDeleteKey = async (id: number) => {
    if (!window.confirm('Are you sure you want to revoke this API Key? Any external apps using it will stop sending OTPs.')) {
      return;
    }
    try {
      await api.deleteClientApiKey(id);
      const remaining = apiKeys.filter((k) => k.id !== id);
      setApiKeys(remaining);
      if (selectedKey?.id === id) {
        setSelectedKey(remaining[0] || null);
      }
    } catch (err: any) {
      alert(err.message || 'Failed to delete API Key');
    }
  };

  const copyToClipboard = (text: string, type: 'key' | 'endpoint' | 'code', keyId?: number | string) => {
    navigator.clipboard.writeText(text);
    if (type === 'key') {
      setCopiedKeyId(keyId || 'modal');
      setTimeout(() => setCopiedKeyId(null), 2000);
    } else if (type === 'endpoint') {
      setCopiedEndpoint(true);
      setTimeout(() => setCopiedEndpoint(false), 2000);
    } else {
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    }
  };

  const getCodeSnippet = () => {
    const cleanPhone = '919876543210';
    const sampleOtp = '482910';

    switch (activeCodeTab) {
      case 'express':
        return `// Node.js + Express.js Integration (${currentProjectName})
const express = require('express');
const axios = require('axios');
const app = express();
app.use(express.json());

// API Configuration
const BITBYTE_OTP_ENDPOINT = '${apiEndpoint}';
const BITBYTE_API_KEY = '${currentKeyString}';

// POST /api/auth/send-whatsapp-otp
app.post('/api/auth/send-whatsapp-otp', async (req, res) => {
  const { phone } = req.body; // e.g. "${cleanPhone}"
  const otpCode = Math.floor(100000 + Math.random() * 900000).toString(); // 6-digit OTP

  try {
    const waResponse = await axios.post(
      BITBYTE_OTP_ENDPOINT,
      {
        phone: phone,
        otp: otpCode
      },
      {
        headers: {
          'Content-Type': 'application/json',
          'X-API-KEY': BITBYTE_API_KEY
        }
      }
    );

    // TODO: Store otpCode in your database/Redis for 10 minutes to verify
    // await db.saveOtp(phone, otpCode);

    return res.status(200).json({
      success: true,
      message: 'OTP delivered to your WhatsApp successfully!',
      wamid: waResponse.data.wamid
    });
  } catch (error) {
    console.error('WhatsApp OTP Error:', error.response?.data || error.message);
    return res.status(500).json({
      success: false,
      error: error.response?.data?.error || 'Failed to dispatch WhatsApp OTP'
    });
  }
});

app.listen(3000, () => console.log('${currentProjectName} server listening on port 3000'));`;

      case 'js':
        return `// JavaScript / Node.js (Fetch API)
const sendWhatsAppOTP = async (phoneNumber, otp) => {
  const response = await fetch('${apiEndpoint}', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-API-KEY': '${currentKeyString}'
    },
    body: JSON.stringify({
      phone: phoneNumber,
      otp: otp
    })
  });

  const data = await response.json();
  if (data.success) {
    console.log('OTP Delivered for ${currentProjectName}! WAMID:', data.wamid);
  } else {
    console.error('Failed:', data.error);
  }
};

// Usage Example:
sendWhatsAppOTP('${cleanPhone}', '${sampleOtp}');`;

      case 'curl':
        return `curl -X POST "${apiEndpoint}" \\
  -H "Content-Type: application/json" \\
  -H "X-API-KEY: ${currentKeyString}" \\
  -d '{
    "phone": "${cleanPhone}",
    "otp": "${sampleOtp}"
  }'`;

      case 'python':
        return `import requests

def send_whatsapp_otp(phone_number, otp_code):
    url = "${apiEndpoint}"
    headers = {
        "Content-Type": "application/json",
        "X-API-KEY": "${currentKeyString}"
    }
    payload = {
        "phone": phone_number,
        "otp": otp_code
    }
    response = requests.post(url, json=payload, headers=headers)
    return response.json()

# Usage Example:
res = send_whatsapp_otp("${cleanPhone}", "${sampleOtp}")
print(res)`;

      case 'php':
        return `<?php
// PHP cURL Integration (${currentProjectName})
$ch = curl_init("${apiEndpoint}");
$payload = json_encode([
    "phone" => "${cleanPhone}",
    "otp" => "${sampleOtp}"
]);

curl_setopt($ch, CURLOPT_POSTFIELDS, $payload);
curl_setopt($ch, CURLOPT_HTTPHEADER, [
    "Content-Type: application/json",
    "X-API-KEY: ${currentKeyString}"
]);
curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);

$result = curl_exec($ch);
curl_close($ch);
echo $result;
?>`;
    }
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-12">
      {/* Top Banner */}
      <div className="bg-gradient-to-r from-[#064E3B] via-[#075E54] to-[#128C7E] rounded-3xl p-6 sm:p-8 text-white shadow-lg relative overflow-hidden flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="relative z-10 max-w-xl">
          <div className="inline-flex items-center space-x-2 px-3 py-1 rounded-full bg-white/10 text-emerald-200 text-xs font-semibold mb-3 border border-white/10">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Developer API Hub</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
            WhatsApp Authentication (OTP) API
          </h1>
          <p className="text-emerald-100/90 text-xs sm:text-sm mt-1.5 leading-relaxed">
            Create Project API Keys to dispatch instant WhatsApp OTP verification codes with official one-tap Copy Code buttons directly to your users.
          </p>
        </div>

        <button
          onClick={() => {
            setModalError('');
            setProjectName('');
            setCreatedKeyData(null);
            setModalOpen(true);
          }}
          className="relative z-10 inline-flex items-center justify-center space-x-2 px-5 py-3 rounded-2xl bg-emerald-400 hover:bg-emerald-300 text-emerald-950 font-bold text-xs shadow-md transition-all active:scale-[0.98] shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Generate Project API Key</span>
        </button>
      </div>

      {/* Project API Keys Table */}
      <div className="bg-white rounded-3xl p-6 border border-gray-100 shadow-sm space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-gray-100">
          <div className="flex items-center space-x-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 flex items-center justify-center text-[#075E54]">
              <Key className="w-4.5 h-4.5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-gray-900">Your Project API Keys</h3>
              <p className="text-xs text-gray-400">Select a project to load its custom code snippets</p>
            </div>
          </div>
          <button
            onClick={() => {
              setModalError('');
              setProjectName('');
              setCreatedKeyData(null);
              setModalOpen(true);
            }}
            className="text-xs font-bold text-[#075E54] hover:text-[#064E3B] flex items-center space-x-1"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Project</span>
          </button>
        </div>

        {loadingKeys ? (
          <div className="py-8 text-center text-xs text-gray-400">Loading Project API Keys...</div>
        ) : apiKeys.length === 0 ? (
          <div className="py-8 text-center bg-gray-50 rounded-2xl border border-dashed border-gray-200 p-6">
            <FolderGit2 className="w-10 h-10 text-gray-300 mx-auto mb-2" />
            <h4 className="text-xs font-bold text-gray-700">No Project API Keys Yet</h4>
            <p className="text-[11px] text-gray-400 mt-1 max-w-sm mx-auto">
              Click &quot;Generate Project API Key&quot; above to create a key for your web or mobile applications.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-gray-100 text-gray-400 text-[11px] uppercase tracking-wider">
                  <th className="pb-3 font-semibold">Project Name</th>
                  <th className="pb-3 font-semibold">API Secret Key</th>
                  <th className="pb-3 font-semibold">Template</th>
                  <th className="pb-3 font-semibold">Status</th>
                  <th className="pb-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {apiKeys.map((k) => {
                  const isSelected = selectedKey?.id === k.id;
                  return (
                    <tr
                      key={k.id}
                      onClick={() => setSelectedKey(k)}
                      className={`hover:bg-emerald-50/50 cursor-pointer transition-colors ${
                        isSelected ? 'bg-emerald-50/70 font-semibold' : ''
                      }`}
                    >
                      <td className="py-3.5 pr-4">
                        <div className="flex items-center space-x-2">
                          <span className="font-bold text-gray-900">{k.project_name}</span>
                          {isSelected && (
                            <span className="px-1.5 py-0.5 rounded bg-[#075E54] text-white text-[9px] font-extrabold uppercase">
                              Active
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 pr-4 font-mono text-[11px] text-gray-600">
                        <span>{k.key.slice(0, 10)}••••••••••••{k.key.slice(-4)}</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            copyToClipboard(k.key, 'key', k.id);
                          }}
                          className="ml-2 p-1 text-gray-400 hover:text-emerald-600 transition-colors inline-flex items-center"
                          title="Copy Full Secret Key"
                        >
                          {copiedKeyId === k.id ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </td>
                      <td className="py-3.5 pr-4">
                        <span className="font-mono text-[11px] bg-gray-100 px-2 py-0.5 rounded text-gray-700">
                          {k.template_name || 'Standard OTP'}
                        </span>
                      </td>
                      <td className="py-3.5 pr-4">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 mr-1.5" />
                          ACTIVE
                        </span>
                      </td>
                      <td className="py-3.5 text-right space-x-2">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteKey(k.id);
                          }}
                          className="p-1.5 text-gray-400 hover:text-rose-600 transition-colors rounded-lg hover:bg-rose-50"
                          title="Revoke Key"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Developer Integration Hub - Full Width Clean Layout */}
      <div className="space-y-6">
        {/* Endpoint Box */}
        <div className="bg-white rounded-3xl p-6 border border-gray-100 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-2">
              <Code className="w-4 h-4 text-[#075E54]" />
              <h3 className="text-sm font-bold text-gray-900">API Endpoint URL</h3>
            </div>
            <span className="text-xs text-gray-400 font-mono">POST</span>
          </div>

          <div className="flex items-center space-x-2">
            <div className="flex-1 px-3.5 py-2.5 bg-gray-900 text-emerald-400 font-mono text-xs rounded-xl overflow-x-auto select-all">
              <span className="text-emerald-300 font-bold mr-2">POST</span>
              {apiEndpoint}
            </div>
            <button
              type="button"
              onClick={() => copyToClipboard(apiEndpoint, 'endpoint')}
              className="px-4 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl transition-colors shrink-0 flex items-center space-x-1.5 text-xs font-semibold"
            >
              {copiedEndpoint ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
              <span>{copiedEndpoint ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        </div>

        {/* Code Snippets Box with Tabs */}
        <div className="bg-white rounded-3xl p-6 border border-gray-100 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-gray-100">
            <div className="flex items-center space-x-2">
              <Terminal className="w-4.5 h-4.5 text-[#075E54]" />
              <div>
                <h4 className="text-sm font-bold text-gray-900">
                  Customized Integration Snippets ({currentProjectName})
                </h4>
                <p className="text-xs text-gray-400">
                  Ready-to-use backend code for your active project. Copy into your application.
                </p>
              </div>
            </div>

            {/* Language Tabs */}
            <div className="flex items-center space-x-1 bg-gray-100 p-1 rounded-xl shrink-0">
              {(['express', 'js', 'curl', 'python', 'php'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActiveCodeTab(tab)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                    activeCodeTab === tab
                      ? 'bg-[#075E54] text-white shadow-xs'
                      : 'text-gray-600 hover:text-gray-900'
                  }`}
                >
                  {tab === 'express' ? 'Express.js' : tab === 'js' ? 'Node Fetch' : tab === 'curl' ? 'cURL' : tab.toUpperCase()}
                </button>
              ))}
            </div>
          </div>

          {/* Code Block Container */}
          <div className="relative">
            <button
              type="button"
              onClick={() => copyToClipboard(getCodeSnippet(), 'code')}
              className="absolute top-3 right-3 px-2.5 py-1.5 rounded-lg bg-gray-800/80 hover:bg-gray-700 text-gray-200 text-[11px] font-semibold flex items-center space-x-1.5 transition-colors border border-gray-700 backdrop-blur-sm z-10"
            >
              {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedCode ? 'Copied Code' : 'Copy Snippet'}</span>
            </button>

            <pre className="p-4 sm:p-5 bg-gray-950 text-emerald-400 rounded-2xl font-mono text-xs overflow-x-auto leading-relaxed border border-gray-800 shadow-inner">
              <code>{getCodeSnippet()}</code>
            </pre>
          </div>
        </div>
      </div>

      {/* Modal: Generate Project API Key */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={createdKeyData ? 'Project API Key Generated!' : 'Generate New Project API Key'}
      >
        {createdKeyData ? (
          <div className="space-y-4 text-xs">
            <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 space-y-2">
              <div className="flex items-center text-emerald-800 font-bold">
                <CheckCircle2 className="w-4 h-4 mr-1.5 text-emerald-600" />
                <span>Project &quot;{createdKeyData.project_name}&quot; Created Successfully!</span>
              </div>
              <p className="text-[11px] text-emerald-700 leading-relaxed">
                Copy your secret API Key below. Keep this key secret in your backend server environment.
              </p>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                Your Secret API Key (X-API-KEY)
              </label>
              <div className="flex items-center space-x-2">
                <input
                  type="text"
                  readOnly
                  value={createdKeyData.key}
                  className="w-full px-3 py-2 bg-gray-900 text-emerald-400 font-mono text-xs rounded-xl select-all border border-gray-800"
                />
                <button
                  type="button"
                  onClick={() => copyToClipboard(createdKeyData.key, 'key', 'modal')}
                  className="px-4 py-2 bg-[#075E54] hover:bg-[#064E3B] text-white rounded-xl font-bold flex items-center space-x-1 shrink-0"
                >
                  {copiedKeyId === 'modal' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>{copiedKeyId === 'modal' ? 'Copied' : 'Copy Key'}</span>
                </button>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl font-bold"
              >
                Close & View Integration Snippets
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleGenerateKey} className="space-y-4 text-xs">
            {modalError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-100 text-rose-700 text-xs">
                {modalError}
              </div>
            )}

            <div>
              <label className="block text-[11px] font-bold text-gray-700 uppercase tracking-wider mb-1">
                Project / Application Name *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. SPSG Store, Vino Fitness, My Web App"
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none focus:border-emerald-500 text-xs font-semibold"
              />
              <p className="text-[10px] text-gray-400 mt-1">
                Enter your website, app, or business branch name for this API key.
              </p>
            </div>

            <div className="pt-3 border-t border-gray-100 flex items-center justify-end space-x-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-xl text-gray-600 hover:bg-gray-100 font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={generating}
                className="px-5 py-2 rounded-xl bg-[#075E54] hover:bg-[#064E3B] text-white font-bold disabled:opacity-50 flex items-center space-x-1.5"
              >
                {generating ? <span>Generating...</span> : <span>Generate Key</span>}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
