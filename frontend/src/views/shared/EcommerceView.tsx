import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle, Phone, Send, ShoppingBag } from 'lucide-react';
import { Modal } from '../../components/Modal';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../services/api';
import type { Campaign, Contact, EffectiveRates, MessageTemplate, WhatsAppAccount } from '../../types';

type Inquiry = {
  id: number;
  customer_name: string;
  phone_number: string;
  product_name: string;
  product_code: string;
  product_price: string;
  offer_percentage: string;
  offer_price: string;
  currency: string;
  campaign_name: string;
  action: 'BOOK' | 'CALL';
  status: 'NEW' | 'CONTACTED' | 'CONFIRMED' | 'CLOSED';
  notes: string;
  created_at: string;
};

type Options = {
  accounts: WhatsAppAccount[];
  templates: MessageTemplate[];
  contacts: Pick<Contact, 'id' | 'name' | 'phone_number'>[];
  wallet: { balance: string; effective_rates: EffectiveRates };
};

type Page<T> = { results: T[]; total_pages: number };
type CardDraft = {
  product_name: string;
  product_code: string;
  price: string;
  offer_percentage: string;
  currency: string;
  image: File | null;
};

const emptyCard = (): CardDraft => ({
  product_name: '', product_code: '', price: '', offer_percentage: '0', currency: 'INR', image: null,
});
const inputClass = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 focus:border-emerald-500 focus:outline-none';
const buttonClass = 'inline-flex items-center justify-center gap-2 rounded-xl bg-[#075E54] px-4 py-2.5 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50';

function calculateOfferPrice(price: string, percentage: string): string | null {
  const toHundredths = (value: string) => {
    if (!/^\d+(\.\d{0,2})?$/.test(value)) return null;
    const [whole, fraction = ''] = value.split('.');
    return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  };
  const cents = toHundredths(price);
  const basisPoints = toHundredths(percentage);
  if (cents === null || basisPoints === null || cents > 999999999999n || basisPoints > 10000n) return null;
  const result = (cents * (10000n - basisPoints) + 5000n) / 10000n;
  return `${result / 100n}.${String(result % 100n).padStart(2, '0')}`;
}

function PriceDisplay({ currency, price, offerPercentage, offerPrice }: { currency: string; price: string; offerPercentage: string; offerPrice: string }) {
  if (Number(offerPercentage) === 0) return <>{currency} {price}</>;
  return <><s>{currency} {price}</s>{' '}<strong>{currency} {offerPrice}</strong>{' '}<span className="font-bold text-emerald-700">({Number(offerPercentage)}% OFF)</span></>;
}

function CardImagePreview({ image }: { image: File | null }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!image) {
      setUrl('');
      return;
    }
    const objectUrl = URL.createObjectURL(image);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [image]);
  return url
    ? <img src={url} alt="Product preview" className="h-28 w-full rounded-lg object-cover" />
    : <div className="flex h-28 items-center justify-center rounded-lg bg-emerald-50 text-xs text-emerald-700">Product image preview</div>;
}

async function fetchPages<T>(endpoint: string): Promise<T[]> {
  const first = await api.get<Page<T>>(`${endpoint}?page_size=100`);
  const rest = await Promise.all(
    Array.from({ length: Math.max(0, first.total_pages - 1) }, (_, index) =>
      api.get<Page<T>>(`${endpoint}?page_size=100&page=${index + 2}`)
    )
  );
  return [first, ...rest].flatMap((page) => page.results);
}

export const EcommerceView: React.FC = () => {
  const { activeTenantId } = useAuth();
  const [section, setSection] = useState<'campaign' | 'requests'>('campaign');
  const [inquiries, setInquiries] = useState<Inquiry[]>([]);
  const [options, setOptions] = useState<Options | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const [campaignName, setCampaignName] = useState('');
  const [accountId, setAccountId] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [cards, setCards] = useState<CardDraft[]>([]);
  const [selectedContacts, setSelectedContacts] = useState<number[]>([]);
  const [contactSearch, setContactSearch] = useState('');
  const [requestSearch, setRequestSearch] = useState('');
  const [requestStatus, setRequestStatus] = useState('');
  const [bodyVariables, setBodyVariables] = useState<Record<string, string>>({});
  const [confirmOpen, setConfirmOpen] = useState(false);
  const requestVersion = useRef(0);

  const loadData = async () => {
    const version = ++requestVersion.current;
    setLoading(true);
    try {
      const [inquiryData, optionData] = await Promise.all([
        fetchPages<Inquiry>('/chatbot/ecommerce/inquiries/'),
        api.get<Options>('/chatbot/ecommerce/options/'),
      ]);
      if (version !== requestVersion.current) return;
      setInquiries(inquiryData);
      setOptions(optionData);
    } catch (error) {
      if (version === requestVersion.current) {
        setNotice({ type: 'error', text: error instanceof Error ? error.message : 'Could not load E-commerce data.' });
      }
    } finally {
      if (version === requestVersion.current) setLoading(false);
    }
  };

  useEffect(() => {
    setInquiries([]);
    setOptions(null);
    setAccountId('');
    setTemplateId('');
    setCards([]);
    setSelectedContacts([]);
    setBodyVariables({});
    setCampaignName('');
    setNotice(null);
    void loadData();
    return () => { requestVersion.current += 1; };
  }, [activeTenantId]);

  const updateInquiry = async (id: number, status: Inquiry['status']) => {
    setNotice(null);
    try {
      const updated = await api.patch<Inquiry>(`/chatbot/ecommerce/inquiries/${id}/`, { status });
      setInquiries((items) => items.map((item) => item.id === id ? updated : item));
    } catch (error) {
      setNotice({ type: 'error', text: error instanceof Error ? error.message : 'Could not update request.' });
    }
  };

  const selectedTemplate = options?.templates.find((template) => String(template.id) === templateId);
  const cardCount = selectedTemplate?.carousel_cards?.length || 0;
  const variableNumbers = Array.from(new Set(
    Array.from(selectedTemplate?.body_text.matchAll(/\{\{(\d+)\}\}/g) || [], (match) => Number(match[1]))
  )).sort((a, b) => a - b);
  const visibleContacts = options?.contacts.filter((contact) =>
    `${contact.name || ''} ${contact.phone_number}`.toLowerCase().includes(contactSearch.toLowerCase())
  ) || [];
  const visibleInquiries = inquiries.filter((inquiry) =>
    (!requestStatus || inquiry.status === requestStatus) &&
    `${inquiry.customer_name} ${inquiry.phone_number} ${inquiry.product_name} ${inquiry.product_code}`.toLowerCase().includes(requestSearch.toLowerCase())
  );
  const rate = Number(options?.wallet.effective_rates.MARKETING || 0);
  const estimatedCost = (rate * selectedContacts.length).toFixed(2);
  const cardsValid = cards.length === cardCount && cards.every((card) =>
    card.product_name.trim() && card.product_code.trim() && card.price !== '' &&
    calculateOfferPrice(card.price, card.offer_percentage) !== null &&
    /^[A-Z]{3}$/.test(card.currency.trim().toUpperCase()) && card.image !== null
  );
  const canSend = Boolean(
    campaignName.trim() && accountId && selectedTemplate && cardCount >= 2 &&
    cardsValid && selectedContacts.length &&
    variableNumbers.every((number) => bodyVariables[String(number)]?.trim())
  );

  const updateCard = (index: number, values: Partial<CardDraft>) => {
    setCards((current) => current.map((card, cardIndex) => cardIndex === index ? { ...card, ...values } : card));
  };

  const sendCampaign = async () => {
    if (!canSend) return;
    setConfirmOpen(false);
    setBusy(true);
    setNotice(null);
    let campaignId: number | null = null;
    try {
      const data = new FormData();
      const { cards: _cards, ...campaignDetails } = {
        name: campaignName.trim(),
        account_id: Number(accountId),
        template_id: Number(templateId),
        cards: cards.map(({ image: _image, ...card }) => card),
        contact_ids: selectedContacts,
        body_variables: variableNumbers.map((number) => bodyVariables[String(number)].trim()),
      };
      data.append('campaign_data', JSON.stringify(campaignDetails));
      cards.forEach((card, index) => {
        if (card.image) data.append(`image_${index}`, card.image);
      });
      const campaign = await api.post<Campaign>('/chatbot/ecommerce/campaigns/', data);
      campaignId = campaign.id;
      const result = await api.post<{ message: string; warning?: string; campaign: Campaign }>(`/campaigns/${campaign.id}/launch/`);
      setNotice({
        type: result.campaign.failed_count > 0 || result.warning ? 'error' : 'success',
        text: result.warning ? `${result.message} ${result.warning}` : result.message,
      });
      setCampaignName('');
      setSelectedContacts([]);
      setCards(Array.from({ length: cardCount }, () => emptyCard()));
      await loadData();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not send campaign.';
      setNotice({
        type: 'error',
        text: campaignId
          ? `Campaign #${campaignId} was created, but its launch could not be completed: ${message} Check campaign status before trying again.`
          : message,
      });
    } finally {
      setBusy(false);
    }
  };

  const tabs = [
    { id: 'campaign' as const, label: 'Create Carousel', icon: Send },
    { id: 'requests' as const, label: 'Product Requests', icon: Phone },
  ];

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-emerald-100 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-emerald-50 p-3 text-[#075E54]"><ShoppingBag className="h-5 w-5" /></div>
          <div><h1 className="text-xl font-black text-slate-900">E-commerce</h1><p className="text-sm text-slate-500">Send approved WhatsApp product carousels and manage customer requests.</p></div>
        </div>
        <div className="mt-5 flex flex-wrap gap-2">
          {tabs.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" onClick={() => setSection(id)}
              className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold ${section === id ? 'bg-[#075E54] text-white' : 'bg-slate-100 text-slate-600 hover:bg-emerald-50'}`}>
              <Icon className="h-4 w-4" />{label}
            </button>
          ))}
        </div>
      </div>

      {notice && (
        <div role="status" className={`flex items-start gap-2 rounded-xl border p-3 text-sm ${notice.type === 'error' ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>
          {notice.type === 'error' ? <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> : <CheckCircle className="mt-0.5 h-4 w-4 shrink-0" />}
          <span>{notice.text}</span>
        </div>
      )}
      {loading && <p className="text-sm text-slate-500">Loading E-commerce data...</p>}

      {!loading && options && section === 'campaign' && (
        <div className="grid gap-5 xl:grid-cols-[1fr_340px]">
          <div className="space-y-4 rounded-2xl border border-slate-100 bg-white p-5 shadow-sm">
            <h2 className="text-base font-bold text-slate-900">Send with an approved carousel template</h2>
            <p className="text-xs text-slate-500">Select the approved template, then enter product details for this campaign only. WhatsApp requires the exact card count used when the template was created.</p>
            <p className="rounded-lg bg-emerald-50 p-2 text-[11px] text-slate-600">WhatsApp uses {'{{1}}'} for product name and {'{{2}}'} for price, currency, and offer. Product code is saved for your requests only; it is not part of this template message.</p>
            <label className="block text-xs font-bold text-slate-600">Campaign name<input className={`${inputClass} mt-1`} maxLength={255} value={campaignName} onChange={(e) => setCampaignName(e.target.value)} /></label>
            <label className="block text-xs font-bold text-slate-600">Connected WhatsApp account<select className={`${inputClass} mt-1`} value={accountId} onChange={(e) => { setAccountId(e.target.value); setTemplateId(''); setCards([]); setBodyVariables({}); }}><option value="">Select account</option>{options.accounts.map((account) => <option key={account.id} value={account.id} disabled={account.connection_status !== 'CONNECTED'}>{account.business_name} — {account.phone_number} · {account.connection_status}</option>)}</select></label>
            {options.accounts.length === 0 && <p className="text-xs text-amber-700">No WhatsApp account is configured for this workspace. Connect an account before sending.</p>}
            {options.accounts.length > 0 && !options.accounts.some((account) => account.connection_status === 'CONNECTED') && <p className="text-xs text-amber-700">The workspace has no connected WhatsApp account. Reconnect one before sending.</p>}
            <label className="block text-xs font-bold text-slate-600">Approved Marketing carousel template<select className={`${inputClass} mt-1`} value={templateId} onChange={(e) => {
              const nextTemplateId = e.target.value;
              const nextTemplate = options.templates.find((template) => String(template.id) === nextTemplateId);
              setTemplateId(nextTemplateId);
              setCards(Array.from({ length: nextTemplate?.carousel_cards?.length || 0 }, () => emptyCard()));
              setBodyVariables({});
            }}><option value="">Select template</option>{options.templates.filter((template) => String(template.whatsapp_account) === accountId).map((template) => <option key={template.id} value={template.id}>{template.name} · {template.carousel_cards?.length} cards</option>)}</select></label>
            {accountId && !options.templates.some((template) => String(template.whatsapp_account) === accountId) && <p className="text-xs text-amber-700">No compatible approved carousel template found. Create or sync an approved template first.</p>}

            {selectedTemplate && <>
              {variableNumbers.map((number) => <label key={number} className="block text-xs font-bold text-slate-600">Message variable {'{{'}{number}{'}}'}<input className={`${inputClass} mt-1`} value={bodyVariables[String(number)] || ''} onChange={(e) => setBodyVariables({ ...bodyVariables, [String(number)]: e.target.value })} /></label>)}
              <div className="space-y-4">
                <h3 className="text-sm font-bold text-slate-800">Enter details for all {cardCount} template cards</h3>
                {cards.map((card, index) => {
                  const cardTemplate = selectedTemplate.carousel_cards?.[index];
                  const offerPrice = calculateOfferPrice(card.price, card.offer_percentage);
                  return (
                    <fieldset key={`${templateId}-${index}`} className="grid gap-3 rounded-xl border border-slate-200 p-4 sm:grid-cols-2">
                      <legend className="px-1 text-sm font-bold text-slate-800">Card {index + 1} of {cardCount}</legend>
                      <label className="text-xs font-bold text-slate-600">Product name<input className={`${inputClass} mt-1`} maxLength={120} value={card.product_name} onChange={(e) => updateCard(index, { product_name: e.target.value })} /></label>
                      <label className="text-xs font-bold text-slate-600">Internal product code (not sent)<input className={`${inputClass} mt-1`} maxLength={64} value={card.product_code} onChange={(e) => updateCard(index, { product_code: e.target.value })} /></label>
                      <label className="text-xs font-bold text-slate-600">Price<input className={`${inputClass} mt-1`} type="number" min="0" max="9999999999.99" step="0.01" value={card.price} onChange={(e) => updateCard(index, { price: e.target.value })} /></label>
                      <div className="grid grid-cols-[1fr_100px] gap-2">
                        <label className="text-xs font-bold text-slate-600">Offer percent<input className={`${inputClass} mt-1`} type="number" min="0" max="100" step="0.01" value={card.offer_percentage} onChange={(e) => updateCard(index, { offer_percentage: e.target.value })} /></label>
                        <label className="text-xs font-bold text-slate-600">Currency<input className={`${inputClass} mt-1`} maxLength={3} value={card.currency} onChange={(e) => updateCard(index, { currency: e.target.value.toUpperCase() })} /></label>
                      </div>
                      <label className="text-xs font-bold text-slate-600">Card image<input className="mt-2 block w-full text-sm font-normal text-slate-600" type="file" accept="image/jpeg,image/png" onChange={(e) => updateCard(index, { image: e.target.files?.[0] || null })} /><span className="mt-1 block font-normal">JPEG/PNG, up to 5 MB.</span></label>
                      <div className="space-y-2"><CardImagePreview image={card.image} /><p className="text-xs font-normal text-slate-500">Buttons: {cardTemplate?.buttons?.[0]?.text || cardTemplate?.btn1 || 'Book Now'} · {cardTemplate?.buttons?.[1]?.text || cardTemplate?.btn2 || 'Request Call Back'}</p></div>
                      {offerPrice !== null && <p className="text-sm text-slate-700 sm:col-span-2">Price preview: <PriceDisplay currency={card.currency} price={card.price} offerPercentage={card.offer_percentage} offerPrice={offerPrice} /></p>}
                    </fieldset>
                  );
                })}
              </div>

              <div><h3 className="text-sm font-bold text-slate-800">Opted-in contacts ({selectedContacts.length} selected)</h3><input className={`${inputClass} mt-2`} placeholder="Search name or phone" value={contactSearch} onChange={(e) => setContactSearch(e.target.value)} /><div className="mt-2 max-h-44 space-y-1 overflow-auto rounded-xl border border-slate-200 p-2">
                {!visibleContacts.length && <p className="p-2 text-xs text-slate-500">No opted-in contacts found.</p>}
                {visibleContacts.map((contact) => <label key={contact.id} className="flex items-center gap-2 rounded-lg p-2 text-sm hover:bg-slate-50"><input type="checkbox" checked={selectedContacts.includes(contact.id)} onChange={() => setSelectedContacts((current) => current.includes(contact.id) ? current.filter((id) => id !== contact.id) : [...current, contact.id])} /><span>{contact.name || 'Customer'} <span className="text-slate-500">· {contact.phone_number}</span></span></label>)}
              </div></div>
            </>}
            <p className="text-xs text-slate-500">Wallet: ₹{options.wallet.balance} · Estimated marketing charges: ₹{estimatedCost}. Admin exemptions may apply.</p>
            <button type="button" className={buttonClass} disabled={!canSend || busy} onClick={() => setConfirmOpen(true)}><Send className="h-4 w-4" />Review and send</button>
          </div>
          <div className="h-fit rounded-2xl border border-slate-100 bg-white p-5 shadow-sm">
            <h2 className="text-base font-bold text-slate-900">Carousel preview</h2>
            <p className="mt-2 text-sm text-slate-600">{selectedTemplate?.body_text.replace(/\{\{(\d+)\}\}/g, (placeholder, number: string) => bodyVariables[number] || placeholder) || 'Select an approved template.'}</p>
            <div className="mt-4 flex gap-3 overflow-x-auto pb-2">{cards.map((card, index) => {
              const cardTemplate = selectedTemplate?.carousel_cards?.[index];
              const bodyParts = (cardTemplate?.body || '*{{1}}* is available now for {{2}}. Tap a button below to book or request a callback.')
                .split('{{1}}').join(card.product_name || '{{1}}').split('{{2}}');
              const offerPrice = calculateOfferPrice(card.price, card.offer_percentage);
              return <div key={index} className="w-48 shrink-0 overflow-hidden rounded-xl border border-slate-200"><CardImagePreview image={card.image} /><div className="p-3 text-sm"><p>{bodyParts.map((part, partIndex) => <React.Fragment key={partIndex}>{partIndex > 0 && offerPrice !== null ? <PriceDisplay currency={card.currency} price={card.price} offerPercentage={card.offer_percentage} offerPrice={offerPrice} /> : null}{part}</React.Fragment>)}</p><p className="mt-3 border-t border-slate-100 pt-2 text-center text-xs font-bold text-emerald-700">{cardTemplate?.buttons?.[0]?.text || cardTemplate?.btn1 || 'Book Now'}</p><p className="pt-2 text-center text-xs font-bold text-emerald-700">{cardTemplate?.buttons?.[1]?.text || cardTemplate?.btn2 || 'Request Call Back'}</p></div></div>;
            })}</div>
            <p className="mt-2 text-xs text-slate-400">Preview is illustrative; WhatsApp rendering depends on the approved template.</p>
          </div>
        </div>
      )}

      {!loading && options && section === 'requests' && (
        <div className="overflow-x-auto rounded-2xl border border-slate-100 bg-white p-5 shadow-sm">
          <h2 className="mb-1 text-base font-bold text-slate-900">Product requests</h2>
          <p className="mb-4 text-xs text-slate-500">A button click is a request, not an automatically confirmed order.</p>
          <div className="mb-4 flex flex-wrap gap-2"><input className={`${inputClass} max-w-xs`} placeholder="Search customer or product" value={requestSearch} onChange={(e) => setRequestSearch(e.target.value)} /><select className={`${inputClass} max-w-40`} value={requestStatus} onChange={(e) => setRequestStatus(e.target.value)}><option value="">All statuses</option><option value="NEW">New</option><option value="CONTACTED">Contacted</option><option value="CONFIRMED">Confirmed</option><option value="CLOSED">Closed</option></select></div>
          {!visibleInquiries.length ? <p className="text-sm text-slate-500">No matching product requests.</p> : <table className="w-full min-w-[700px] text-left text-sm"><thead className="text-xs uppercase text-slate-500"><tr><th className="p-2">Customer</th><th className="p-2">Product</th><th className="p-2">Action</th><th className="p-2">Received</th><th className="p-2">Status</th></tr></thead><tbody>{visibleInquiries.map((inquiry) => <tr key={inquiry.id} className="border-t border-slate-100"><td className="p-2"><strong>{inquiry.customer_name || 'Customer'}</strong><a className="block text-xs text-emerald-700" href={`tel:${inquiry.phone_number}`}>{inquiry.phone_number}</a></td><td className="p-2">{inquiry.product_name}<span className="block text-xs text-slate-500">{inquiry.product_code} · <PriceDisplay currency={inquiry.currency} price={inquiry.product_price} offerPercentage={inquiry.offer_percentage} offerPrice={inquiry.offer_price} /></span></td><td className="p-2">{inquiry.action === 'BOOK' ? 'Book Now' : 'Request Call Back'}</td><td className="p-2 text-slate-500">{new Date(inquiry.created_at).toLocaleString()}</td><td className="p-2"><select className={inputClass} value={inquiry.status} onChange={(e) => void updateInquiry(inquiry.id, e.target.value as Inquiry['status'])}><option value="NEW">New</option><option value="CONTACTED">Contacted</option><option value="CONFIRMED">Confirmed</option><option value="CLOSED">Closed</option></select></td></tr>)}</tbody></table>}
        </div>
      )}

      <Modal isOpen={confirmOpen} onClose={() => setConfirmOpen(false)} title="Confirm carousel campaign">
        <p className="text-sm text-slate-700">Send <strong>{campaignName}</strong> with all <strong>{cardCount}</strong> template cards to <strong>{selectedContacts.length}</strong> opted-in contacts?</p>
        <p className="mt-2 text-xs text-slate-500">Estimated marketing charges: ₹{estimatedCost}. Actual billing follows your account settings.</p>
        <div className="mt-5 flex justify-end gap-3"><button type="button" className="rounded-xl px-4 py-2 text-sm font-bold text-slate-600" onClick={() => setConfirmOpen(false)}>Cancel</button><button type="button" className={buttonClass} disabled={busy} onClick={() => void sendCampaign()}>Send campaign</button></div>
      </Modal>
    </div>
  );
};
