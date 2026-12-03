import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck, FileText, Trash2, ArrowLeft, Mail, Phone, Globe } from 'lucide-react';

export type LegalSection = 'privacy' | 'terms' | 'deletion';

interface LegalViewProps {
  section: LegalSection;
}

const SECTION_META: Record<
  LegalSection,
  {
    title: string;
    subtitle: string;
    updated: string;
  }
> = {
  privacy: {
    title: 'Privacy Policy',
    subtitle: 'How Bit Byte Technologies collects, uses, and protects your data across WhatsApp Automations.',
    updated: 'December 2, 2026',
  },
  terms: {
    title: 'Terms of Service',
    subtitle: 'Terms governing use of Bit Byte Technologies WhatsApp Automations and Official Meta Cloud API tools.',
    updated: 'December 2, 2026',
  },
  deletion: {
    title: 'User Data Deletion Instructions',
    subtitle: 'How users and business workspaces can permanently delete their account and Meta platform data.',
    updated: 'December 2, 2026',
  },
};

export const LegalView: React.FC<LegalViewProps> = ({ section }) => {
  const meta = SECTION_META[section];

  return (
    <div className="min-h-screen bg-[#F5F7F8] text-slate-800 flex flex-col">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-4xl mx-auto px-6 py-4 flex items-center justify-between gap-4 flex-wrap">
          <Link to="/" className="flex items-center gap-3 text-slate-900 hover:opacity-85 transition-opacity">
            <img
              src="/assets/Logo-Icon.png"
              alt="Bit Byte Technologies"
              className="w-9 h-9 rounded-xl object-contain bg-emerald-50 p-1 border border-emerald-100"
            />
            <div>
              <p className="text-sm font-black tracking-tight text-slate-900">Bit Byte Technologies</p>
              <p className="text-[11px] font-semibold text-emerald-700">WhatsApp Automations Platform</p>
            </div>
          </Link>

          <div className="flex items-center gap-2 text-xs font-bold">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Home</span>
            </Link>
            <Link
              to="/login"
              className="px-3.5 py-2 rounded-xl bg-[#075E54] text-white hover:bg-[#064E3B] transition-colors"
            >
              Sign In
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-6 py-10 space-y-6">
        <nav className="flex flex-wrap gap-2" aria-label="Legal sections">
          <Link
            to="/privacy-policy"
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold border transition-all ${
              section === 'privacy'
                ? 'bg-[#075E54] text-white border-[#075E54] shadow-xs'
                : 'bg-white text-slate-600 border-slate-200 hover:border-emerald-300'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Privacy Policy</span>
          </Link>
          <Link
            to="/terms"
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold border transition-all ${
              section === 'terms'
                ? 'bg-[#075E54] text-white border-[#075E54] shadow-xs'
                : 'bg-white text-slate-600 border-slate-200 hover:border-emerald-300'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Terms of Service</span>
          </Link>
          <Link
            to="/data-deletion"
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold border transition-all ${
              section === 'deletion'
                ? 'bg-[#075E54] text-white border-[#075E54] shadow-xs'
                : 'bg-white text-slate-600 border-slate-200 hover:border-emerald-300'
            }`}
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>User Data Deletion</span>
          </Link>
        </nav>

        <article className="bg-white rounded-3xl border border-slate-200 shadow-xs p-7 sm:p-10 space-y-6 leading-relaxed text-sm text-slate-700">
          <div className="border-b border-slate-100 pb-5">
            <h1 className="text-2xl sm:text-3xl font-black text-slate-900">{meta.title}</h1>
            <p className="text-slate-500 mt-1.5">{meta.subtitle}</p>
            <p className="text-xs font-semibold text-slate-400 mt-2">Last Updated: {meta.updated}</p>
          </div>

          {section === 'privacy' && (
            <div className="space-y-5">
              <section className="space-y-2">
                <h2 className="text-base font-extrabold text-slate-900">1. Who We Are</h2>
                <p>
                  Bit Byte Technologies operates the Bit Byte WhatsApp Automations platform. We help businesses connect their official WhatsApp Business Accounts (WABA) through Meta Cloud API and manage customer support chats, approved message templates, and automated notifications.
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="text-base font-extrabold text-slate-900">2. Information &amp; Meta Platform Data We Process</h2>
                <ul className="list-disc pl-5 space-y-1.5">
                  <li><strong>Account Details:</strong> Business name, contact email, workspace phone number, and login credentials provided during onboarding.</li>
                  <li><strong>Meta Permissions Data:</strong> When a business authorizes access using Meta Embedded Signup or Cloud API (<code>whatsapp_business_management</code>, <code>whatsapp_business_messaging</code>, <code>public_profile</code>), we process WABA IDs, phone number metadata, approved message templates, delivery webhook events, and message content strictly for that workspace.</li>
                  <li><strong>Tenant Isolation:</strong> Each client workspace is logically isolated. We never sell, rent, or share client contact lists or WhatsApp conversation data with unauthorized third parties.</li>
                </ul>
              </section>

              <section className="space-y-2">
                <h2 className="text-base font-extrabold text-slate-900">3. How We Use &amp; Protect Data</h2>
                <p>
                  Data is used solely to transmit messages requested by the workspace, display live inbox conversations and delivery analytics, manage WhatsApp message templates, and verify webhook authenticity via HMAC SHA-256 signatures over HTTPS.
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="text-base font-extrabold text-slate-900">4. Data Retention &amp; Deletion</h2>
                <p>
                  Businesses may disconnect their WhatsApp Business Account or request complete removal of workspace and Meta platform data at any time. See our{' '}
                  <Link to="/data-deletion" className="text-[#075E54] font-bold underline">
                    User Data Deletion Instructions
                  </Link>{' '}
                  for step-by-step instructions.
                </p>
              </section>
            </div>
          )}

          {section === 'terms' && (
            <div className="space-y-5">
              <section className="space-y-2">
                <h2 className="text-base font-extrabold text-slate-900">1. Acceptance of Terms</h2>
                <p>
                  By accessing or using Bit Byte WhatsApp Automations, you agree to comply with these Terms of Service and all applicable Meta WhatsApp Business Messaging Policies and Commerce Policies.
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="text-base font-extrabold text-slate-900">2. Permitted Business Messaging</h2>
                <ul className="list-disc pl-5 space-y-1.5">
                  <li>Workspaces must send WhatsApp messages only to recipients who have explicitly opted in to receive business communications.</li>
                  <li>Outbound template campaigns must use Meta-approved templates and comply with WhatsApp anti-spam and quality guidelines.</li>
                  <li>Accounts engaging in unsolicited bulk spam, deceptive content, or prohibited categories may be suspended immediately.</li>
                </ul>
              </section>

              <section className="space-y-2">
                <h2 className="text-base font-extrabold text-slate-900">3. Service Availability &amp; Billing</h2>
                <p>
                  Messaging delivery relies on official Meta Cloud API infrastructure and applicable Meta conversation charges. Workspaces are responsible for safeguarding access tokens, credentials, and linked business phone numbers.
                </p>
              </section>
            </div>
          )}

          {section === 'deletion' && (
            <div className="space-y-5">
              <section className="space-y-2">
                <h2 className="text-base font-extrabold text-slate-900">Option 1: Revoke Meta App Access Directly from Facebook</h2>
                <ol className="list-decimal pl-5 space-y-1.5">
                  <li>Open your Facebook Account → <strong>Settings &amp; Privacy</strong> → <strong>Settings</strong>.</li>
                  <li>Go to <strong>Security and Login</strong> → <strong>Business Integrations</strong> (or <strong>Apps and Websites</strong>).</li>
                  <li>Select <strong>Bit Byte Technologies</strong> and click <strong>Remove</strong> to revoke OAuth tokens and WABA permissions immediately.</li>
                </ol>
              </section>

              <section className="space-y-2">
                <h2 className="text-base font-extrabold text-slate-900">Option 2: Request Complete Workspace &amp; Database Deletion</h2>
                <p>
                  To permanently delete your Bit Byte WhatsApp Automations account, stored access tokens, connected WhatsApp number records, contacts, templates cache, and message logs:
                </p>
                <ol className="list-decimal pl-5 space-y-1.5">
                  <li>
                    Email{' '}
                    <a href="mailto:senthil.bitbyte@gmail.com" className="text-[#075E54] font-bold underline">
                      senthil.bitbyte@gmail.com
                    </a>{' '}
                    with the subject <strong>&ldquo;Data Deletion Request&rdquo;</strong>.
                  </li>
                  <li>Include your registered workspace email and WhatsApp Business phone number or WABA ID.</li>
                  <li>All associated tokens, contacts, and logs are permanently purged within <strong>48 hours</strong>, followed by confirmation via email.</li>
                </ol>
              </section>
            </div>
          )}

          <div className="mt-6 pt-5 border-t border-slate-100 bg-slate-50/70 rounded-2xl p-5 text-xs text-slate-600 space-y-1.5">
            <p className="font-extrabold text-slate-900 text-sm">Bit Byte Technologies — Contact Information</p>
            <p>1550-1/4 Raja Complex, Omalur Main Road, Jagir Ammapalayam, Salem, Tamil Nadu 636002, India</p>
            <div className="flex flex-wrap gap-4 pt-1">
              <span className="inline-flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-emerald-700" /> senthil.bitbyte@gmail.com
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Phone className="w-3.5 h-3.5 text-emerald-700" /> +91 99437 43136
              </span>
              <a
                href="https://whatsappaiagent.in/"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-emerald-700 font-semibold hover:underline"
              >
                <Globe className="w-3.5 h-3.5" /> whatsappaiagent.in
              </a>
            </div>
          </div>
        </article>
      </main>
    </div>
  );
};
