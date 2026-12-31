import React, { useState, useEffect, useRef } from 'react';
import {
  Send,
  Plus,
  CheckCircle,
  AlertCircle,
  XCircle,
  Users,
  Smartphone,
  Sparkles,
  PhoneCall,
  ExternalLink,
  Wallet,
  Check,
  Image as ImageIcon,
  Upload,
  Trash2,
  Eye,
  FileSpreadsheet,
  Download,
  ShieldCheck,
  CheckCheck,
  X,
  Layers,
  FileText,
  Loader2,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { api } from '../../services/api';
import { Campaign, Contact, MessageTemplate, WhatsAppAccount } from '../../types';
import { Badge } from '../../components/Badge';
import { Modal } from '../../components/Modal';
import { useAuth } from '../../context/AuthContext';
import { TableSkeleton } from '../../components/Skeleton';
import { CampaignDetailView } from './CampaignDetailView';

const parseRecipientNumbers = (rawText: string): string[] => {
  if (!rawText || !rawText.trim()) return [];
  return rawText
    .split(/[\n,;]+/)
    .map((item) => {
      const digits = item.replace(/[^0-9]/g, '');
      if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
      if (digits.length > 10 && digits.startsWith('91')) return digits.slice(-10);
      if (digits.length >= 10) return digits.slice(-10);
      return '';
    })
    .filter((num) => num.length === 10);
};

const extractExcelRecipientNumbers = async (file: File): Promise<string[]> => {
  const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  const extracted = new Set<string>();
  workbook.SheetNames.forEach((sheetName) => {
    const sheet = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json<any[]>(sheet, { header: 1 });
    rows.forEach((row) => {
      if (!Array.isArray(row)) return;
      row.forEach((cell) => {
        if (cell === null || cell === undefined) return;
        const digits = String(cell).replace(/[^0-9]/g, '');
        if (digits.length === 10 && /^[6-9]/.test(digits)) extracted.add(digits);
        else if (digits.length === 12 && digits.startsWith('91')) extracted.add(digits.slice(2));
        else if (digits.length >= 10 && digits.length <= 13) extracted.add(digits);
      });
    });
  });
  return Array.from(extracted);
};

const normalizeContactNumber = (phone: string): string => parseRecipientNumbers(phone)[0] || '';

type CarouselCardDraft = {
  product_name: string;
  product_code: string;
  price: string;
  offer_percentage: string;
  currency: string;
  image: File | null;
};

type CarouselOptions = {
  accounts: WhatsAppAccount[];
  templates: MessageTemplate[];
  contacts: Pick<Contact, 'id' | 'name' | 'phone_number'>[];
  wallet: { balance: string; effective_rates: Record<string, string> };
};

const emptyCarouselCard = (): CarouselCardDraft => ({
  product_name: '',
  product_code: '',
  price: '',
  offer_percentage: '0',
  currency: 'INR',
  image: null,
});

const calculateCarouselOffer = (price: string, percentage: string): string | null => {
  if (!/^\d+(\.\d{0,2})?$/.test(price) || !/^\d+(\.\d{0,2})?$/.test(percentage)) return null;
  const [whole, fraction = ''] = price.split('.');
  const [percentWhole, percentFraction = ''] = percentage.split('.');
  const cents = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  const basisPoints = BigInt(percentWhole) * 100n + BigInt(percentFraction.padEnd(2, '0'));
  if (cents > 999999999999n || basisPoints > 10000n) return null;
  const result = (cents * (10000n - basisPoints) + 5000n) / 10000n;
  return `${result / 100n}.${String(result % 100n).padStart(2, '0')}`;
};

const sanitizeCarouselParam = (value: string): string =>
  value.replace(/[\r\n\t]+/g, ' | ').replace(/ {2,}/g, ' ').trim().slice(0, 1024) || '-';

const formatCarouselPriceParam = (card: CarouselCardDraft): string => {
  const offerPrice = calculateCarouselOffer(card.price, card.offer_percentage);
  if (offerPrice === null) return 'Offer price';
  const [whole, fraction = ''] = card.price.split('.');
  const price = `${whole}.${fraction.padEnd(2, '0')}`;
  const currency = card.currency.trim().toUpperCase();
  if (Number(card.offer_percentage) === 0) return `${currency} ${price}`;
  return `~${currency} ${price}~ ${currency} ${offerPrice} (${Number(card.offer_percentage)}% OFF)`;
};

const CarouselImagePreview: React.FC<{ image: File | null }> = ({ image }) => {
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
};

interface CampaignsViewProps {
  initialCategory?: 'MARKETING' | 'UTILITY' | 'SERVICE';
  onNavigate?: (tab: string) => void;
}

export const CampaignsView: React.FC<CampaignsViewProps> = ({ initialCategory = 'MARKETING', onNavigate }) => {
  const { user, activeTenantId } = useAuth();
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [selectedCampaignId, setSelectedCampaignId] = useState<number | null>(null);
  const [walletBalance, setWalletBalance] = useState<string>('0.00');
  const [ratesLoaded, setRatesLoaded] = useState(false);
  const [effectiveRates, setEffectiveRates] = useState({
    MARKETING: '1.00',
    UTILITY: '0.25',
    SERVICE: '0.50',
    AUTHENTICATION: '0.25',
  });
  const [dispatchPopup, setDispatchPopup] = useState<{
    isOpen: boolean;
    isSuccess: boolean | 'loading';
    title: string;
    message: string;
    category: string;
    errorTip?: string;
  } | null>(null);

  // Real Form State (Zero hardcoded data)
  const [campaignTitle, setCampaignTitle] = useState('');
  const [headerText, setHeaderText] = useState('');
  const [message, setMessage] = useState('');
  const [buttons, setButtons] = useState<string[]>([]);
  const [newButtonText, setNewButtonText] = useState('');

  // Service Type
  const [serviceType, setServiceType] = useState<'MARKETING' | 'UTILITY' | 'SERVICE'>(initialCategory);

  // Meta Official Templates State
  const [templates, setTemplates] = useState<MessageTemplate[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<number | string>('');
  const [templateVariables, setTemplateVariables] = useState<Record<string, string>>({});
  const [carouselOptions, setCarouselOptions] = useState<CarouselOptions | null>(null);
  const [carouselOptionsLoading, setCarouselOptionsLoading] = useState(false);
  const [carouselOptionsError, setCarouselOptionsError] = useState('');
  const [carouselCards, setCarouselCards] = useState<CarouselCardDraft[]>([]);
  const [carouselContactIds, setCarouselContactIds] = useState<number[]>([]);
  const [carouselContactSearch, setCarouselContactSearch] = useState('');
  const [carouselAudienceMode, setCarouselAudienceMode] = useState<'CONTACTS' | 'EXCEL' | 'MANUAL'>('CONTACTS');
  const [carouselRecipientNumbers, setCarouselRecipientNumbers] = useState('');
  const [carouselConsentConfirmed, setCarouselConsentConfirmed] = useState(false);
  const [carouselExcelSummary, setCarouselExcelSummary] = useState('');
  const [carouselExcelError, setCarouselExcelError] = useState('');
  const carouselExcelInputRef = useRef<HTMLInputElement>(null);
  const [headerMediaUrl, setHeaderMediaUrl] = useState<string>('');
  const [documentFileName, setDocumentFileName] = useState<string>('Document.pdf');

  useEffect(() => {
    setServiceType(initialCategory);
  }, [initialCategory]);

  // Target Mode: 'ALL' | 'CUSTOM_COUNT' | 'SPECIFIC_NUMBERS'
  const [deliveryMode, setDeliveryMode] = useState<'ALL' | 'CUSTOM_COUNT' | 'SPECIFIC_NUMBERS'>('SPECIFIC_NUMBERS');
  const [customSendCount, setCustomSendCount] = useState<number>(100);
  const [directNumbers, setDirectNumbers] = useState('');
  const [customAudienceText, setCustomAudienceText] = useState('');
  const [connectingContacts, setConnectingContacts] = useState(false);

  // Status Alerts
  const [alertSuccess, setAlertSuccess] = useState('');
  const [alertError, setAlertError] = useState('');

  // Marketing Images
  const [marketingImages, setMarketingImages] = useState<any[]>([]);
  const [selectedImageId, setSelectedImageId] = useState<number | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [imageUploadError, setImageUploadError] = useState('');
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: number; name: string; url: string } | null>(null);
  const [deletingImage, setDeletingImage] = useState(false);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const excelInputRef = useRef<HTMLInputElement>(null);
  const [excelSummary, setExcelSummary] = useState<string>('');

  const loadData = async (preserveEmptyImages = false) => {
    setLoading(true);
    try {
      const tenantParam = activeTenantId ? `client_id=${activeTenantId}` : '';
      const [campRes, contRes, wallRes, imgRes, tmplRes] = await Promise.all([
        api.getCampaigns(tenantParam),
        api.getContacts(tenantParam),
        api.getWallet(tenantParam),
        api.getMarketingImages().catch(() => ({ results: [] })),
        api.getTemplates(tenantParam).catch(() => ({ results: [] })),
      ]);
      setCampaigns(campRes?.results || (Array.isArray(campRes) ? campRes : []));
      setContacts(contRes?.results || (Array.isArray(contRes) ? contRes : []));
      if (wallRes?.balance !== undefined) {
        setWalletBalance(String(wallRes.balance));
      }
      if (wallRes?.effective_rates) {
        setEffectiveRates(wallRes.effective_rates);
      } else if (wallRes?.meta_cost_rates) {
        setEffectiveRates(wallRes.meta_cost_rates);
      } else if (wallRes?.default_rates) {
        setEffectiveRates(wallRes.default_rates);
      }
      setRatesLoaded(true);
      if (!preserveEmptyImages) {
        setMarketingImages(imgRes?.results || []);
      }
      const tmplList: MessageTemplate[] = tmplRes?.results || (Array.isArray(tmplRes) ? tmplRes : []);
      setTemplates(tmplList);
    } catch {
      // fallback
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // Auto-sync template statuses from Meta in background so newly approved templates appear immediately
    api.syncTemplatesFromMeta({}).then(() => {
      const tenantParam = activeTenantId ? `client_id=${activeTenantId}` : '';
      return api.getTemplates(tenantParam);
    }).then((tmplRes: any) => {
      const list = Array.isArray(tmplRes?.data) ? tmplRes.data : (tmplRes?.results || []);
      if (Array.isArray(list)) setTemplates(list);
    }).catch(() => {});
  }, [activeTenantId]);

  // Filter templates strictly to Meta-APPROVED templates for the current service category
  const filteredTemplates = templates.filter(
    (t) => t.category === serviceType && t.status === 'APPROVED'
  );

  const selectedTemplate = templates.find((t) => String(t.id) === String(selectedTemplateId));
  const variableMatches = selectedTemplate?.body_text ? selectedTemplate.body_text.match(/\{\{(\d+)\}\}/g) || [] : [];
  const uniqueVars = Array.from(new Set(variableMatches.map((v) => v.replace(/[\{\}]/g, ''))));
  const carouselCardCount = selectedTemplate?.carousel_cards?.length || 0;
  const isCarouselTemplate = serviceType === 'MARKETING' && carouselCardCount > 0;
  const selectedCarouselAccount = carouselOptions?.accounts.find(
    (account) => String(account.id) === String(selectedTemplate?.whatsapp_account)
  );
  const carouselTemplateReady = Boolean(
    selectedCarouselAccount?.connection_status === 'CONNECTED' &&
    carouselOptions?.templates.some((template) => template.id === selectedTemplate?.id)
  );
  const carouselCardsValid = carouselCards.length === carouselCardCount && carouselCards.every((card) => {
    const offerPrice = calculateCarouselOffer(card.price, card.offer_percentage);
    return Boolean(
      card.product_name.trim() &&
      card.product_code.trim() &&
      card.price !== '' &&
      offerPrice !== null &&
      /^[A-Z]{3}$/.test(card.currency.trim().toUpperCase()) &&
      card.image &&
      ['image/jpeg', 'image/png'].includes(card.image.type) &&
      card.image.size <= 5 * 1024 * 1024
    );
  });
  const carouselMissingVars = uniqueVars.some((variable) => !templateVariables[variable]?.trim());
  const carouselContactIdsByPhone = new Map<string, number>();
  carouselOptions?.contacts.forEach((contact) => {
    const number = normalizeContactNumber(contact.phone_number);
    if (number) carouselContactIdsByPhone.set(number, contact.id);
  });
  const enteredCarouselNumbers = Array.from(new Set(parseRecipientNumbers(carouselRecipientNumbers)));
  const unmatchedCarouselNumbers = enteredCarouselNumbers.filter((number) => !carouselContactIdsByPhone.has(number));
  const resolvedCarouselContactIds = carouselAudienceMode === 'CONTACTS'
    ? carouselContactIds
    : enteredCarouselNumbers
      .map((number) => carouselContactIdsByPhone.get(number))
      .filter((id): id is number => id !== undefined);
  const carouselRecipientCount = carouselAudienceMode === 'CONTACTS'
    ? carouselContactIds.length
    : enteredCarouselNumbers.length;
  const canSendCarousel = Boolean(
    isCarouselTemplate &&
    carouselTemplateReady &&
    carouselCardsValid &&
    carouselRecipientCount > 0 &&
    (carouselAudienceMode === 'CONTACTS' || carouselConsentConfirmed) &&
    !carouselMissingVars
  );
  const carouselSendBlocker = carouselOptionsLoading
    ? 'Loading WhatsApp sending options...'
    : !carouselTemplateReady
      ? carouselOptionsError || 'Connect the WhatsApp account linked to this approved carousel template.'
      : !carouselCardsValid
        ? `Complete all ${carouselCardCount} product cards with valid details and JPEG/PNG images up to 5 MB.`
        : carouselRecipientCount === 0
          ? 'Select at least one contact or enter a valid phone number.'
          : carouselAudienceMode !== 'CONTACTS' && !carouselConsentConfirmed
            ? 'Confirm that the entered numbers opted in to WhatsApp marketing messages.'
            : carouselMissingVars
              ? 'Fill in all required template message variables.'
              : '';
  const visibleCarouselContacts = carouselOptions?.contacts.filter((contact) =>
    `${contact.name || ''} ${contact.phone_number}`.toLowerCase().includes(carouselContactSearch.toLowerCase())
  ) || [];

  // Auto-sync selected template on category change
  useEffect(() => {
    if (serviceType === 'SERVICE') {
      setSelectedTemplateId('');
      return;
    }
    const matching = templates.filter((t) => t.category === serviceType);
    const approved = matching.find((t) => t.status === 'APPROVED') || matching[0];
    if (approved) {
      setSelectedTemplateId(approved.id);
    } else {
      setSelectedTemplateId('');
    }
  }, [serviceType, templates]);

  useEffect(() => {
    setCarouselCards(Array.from({ length: carouselCardCount }, () => emptyCarouselCard()));
    setCarouselContactIds([]);
    setCarouselContactSearch('');
    setCarouselAudienceMode('CONTACTS');
    setCarouselRecipientNumbers('');
    setCarouselConsentConfirmed(false);
    setCarouselExcelSummary('');
    setCarouselExcelError('');
    setCarouselOptions(null);
    setCarouselOptionsError('');
    if (!isCarouselTemplate) return;

    let cancelled = false;
    setCarouselOptionsLoading(true);
    api.get<CarouselOptions>('/chatbot/ecommerce/options/')
      .then((data) => {
        if (!cancelled) setCarouselOptions(data);
      })
      .catch((error) => {
        if (!cancelled) {
          setCarouselOptionsError(error instanceof Error ? error.message : 'Could not load carousel sending options.');
        }
      })
      .finally(() => {
        if (!cancelled) setCarouselOptionsLoading(false);
      });

    return () => { cancelled = true; };
  }, [activeTenantId, selectedTemplate?.id, isCarouselTemplate, carouselCardCount]);

  const handleAddButton = () => {
    if (newButtonText.trim() && buttons.length < 3) {
      setButtons([...buttons, newButtonText.trim()]);
      setNewButtonText('');
    }
  };

  const handleRemoveButton = (index: number) => {
    setButtons(buttons.filter((_, i) => i !== index));
  };

  const handleConnectContacts = async () => {
    setConnectingContacts(true);
    setAlertSuccess('');
    setAlertError('');
    try {
      const res = await api.syncWhatsAppDevice();
      if (res?.success) {
        setAlertSuccess(`Contacts synced! ${res.total_contacts || 0} real contacts ready.`);
        loadData();
      } else {
        setAlertError(res?.error || 'Failed to sync contacts.');
      }
    } catch (err: any) {
      setAlertError(err.message || 'Error connecting contacts.');
    } finally {
      setConnectingContacts(false);
    }
  };

  const handleExcelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAlertError('');
    setExcelSummary('');
    try {
      const list = await extractExcelRecipientNumbers(file);
      if (list.length === 0) {
        setAlertError('No valid 10-digit WhatsApp phone numbers found in the uploaded file. Please check your columns.');
        return;
      }

      setDeliveryMode('SPECIFIC_NUMBERS');
      setDirectNumbers(list.join(', '));
      setExcelSummary(`${list.length} unique numbers loaded from "${file.name}"`);
    } catch {
      setAlertError('Could not parse file. Please upload a valid .xlsx, .xls, or .csv file.');
    } finally {
      if (excelInputRef.current) excelInputRef.current.value = '';
    }
  };

  const handleCarouselExcelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCarouselExcelError('');
    setCarouselExcelSummary('');
    try {
      const list = await extractExcelRecipientNumbers(file);
      const normalized = Array.from(new Set(parseRecipientNumbers(list.join(', '))));
      if (!normalized.length) {
        setCarouselExcelError('No valid WhatsApp numbers found in the spreadsheet. Check the phone number column.');
        return;
      }
      setCarouselConsentConfirmed(false);
      setCarouselRecipientNumbers(normalized.join(', '));
      setCarouselExcelSummary(`${normalized.length} numbers loaded from "${file.name}"`);
    } catch {
      setCarouselExcelError('Could not read the file. Upload a valid .xlsx, .xls, or .csv file.');
    } finally {
      if (carouselExcelInputRef.current) carouselExcelInputRef.current.value = '';
    }
  };

  const handleDownloadSampleExcel = () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['Name', 'Phone Number'],
      ['Customer 1', '6385257541'],
      ['Customer 2', '7339201392'],
      ['Customer 3', '9876543210'],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Contacts');
    XLSX.writeFile(wb, 'bitbyte_whatsapp_contacts_sample.xlsx');
  };

  const handleCarouselDispatch = async () => {
    if (!selectedTemplate || !selectedCarouselAccount || !carouselTemplateReady) {
      setAlertError(carouselOptionsError || 'Connect the WhatsApp account linked to this approved carousel template.');
      return;
    }
    if (carouselCards.length !== carouselCardCount || !carouselCardsValid) {
      setAlertError(`Complete all ${carouselCardCount} product cards. Each card needs a name, code, valid price/offer, and JPEG/PNG image up to 5 MB.`);
      return;
    }
    if (!carouselRecipientCount) {
      setAlertError('Select or enter at least one recipient for this carousel.');
      return;
    }
    if (carouselAudienceMode !== 'CONTACTS' && !carouselConsentConfirmed) {
      setAlertError('Confirm that the entered numbers opted in to WhatsApp marketing messages.');
      return;
    }
    const missingVariable = uniqueVars.find((variable) => !templateVariables[variable]?.trim());
    if (missingVariable) {
      setAlertError(`Please fill in value for variable {{${missingVariable}}} before sending.`);
      return;
    }

    setAlertError('');
    setAlertSuccess('');
    setSending(true);
    let campaignId: number | null = null;
    try {
      const formData = new FormData();
      formData.append('campaign_data', JSON.stringify({
        name: campaignTitle.trim() || `Carousel campaign ${new Date().toISOString()}`,
        account_id: selectedCarouselAccount.id,
        template_id: selectedTemplate.id,
        cards: carouselCards.map(({ image: _image, ...card }) => card),
        contact_ids: carouselAudienceMode === 'CONTACTS' ? resolvedCarouselContactIds : [],
        phone_numbers: carouselAudienceMode === 'CONTACTS' ? [] : enteredCarouselNumbers,
        consent_confirmed: carouselConsentConfirmed,
        body_variables: uniqueVars.map((variable) => templateVariables[variable].trim()),
      }));
      carouselCards.forEach((card, index) => {
        if (card.image) formData.append(`image_${index}`, card.image);
      });

      const campaign = await api.post<Campaign>('/chatbot/ecommerce/campaigns/', formData);
      campaignId = campaign.id;
      const result = await api.post<{
        message: string;
        warning?: string;
        campaign: Campaign;
      }>(`/campaigns/${campaign.id}/launch/`);

      const resultText = result.warning ? `${result.message} ${result.warning}` : result.message;
      if (result.campaign.failed_count > 0) setAlertError(resultText);
      else setAlertSuccess(resultText);
      window.dispatchEvent(new Event('bitbyte-wallet-updated'));
      setCampaignTitle('');
      setTemplateVariables({});
      setCarouselCards(Array.from({ length: carouselCardCount }, () => emptyCarouselCard()));
      setCarouselContactIds([]);
      setCarouselContactSearch('');
      setCarouselAudienceMode('CONTACTS');
      setCarouselRecipientNumbers('');
      setCarouselConsentConfirmed(false);
      setCarouselExcelSummary('');
      await loadData();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not send carousel campaign.';
      setAlertError(campaignId
        ? `Campaign #${campaignId} was created, but launch did not finish: ${message}. Check campaign status before trying again.`
        : message);
    } finally {
      setSending(false);
    }
  };

  const handleQuickDispatch = async () => {
    if (isCarouselTemplate) {
      await handleCarouselDispatch();
      return;
    }
    if (serviceType === 'SERVICE' && !message.trim()) {
      setAlertError('Please enter your customer service resolution message.');
      return;
    }
    if (serviceType !== 'SERVICE' && !selectedTemplate && !message.trim()) {
      setAlertError('Please select an approved Meta template or enter your message content.');
      return;
    }

    const missingVars = uniqueVars.filter((v) => !templateVariables[v] || !templateVariables[v].trim());
    if (serviceType !== 'SERVICE' && selectedTemplate && missingVars.length > 0) {
      setAlertError(`Please fill in value for variable {{${missingVars[0]}}} before sending.`);
      return;
    }

    const parsedSpecificNumbers = parseRecipientNumbers(directNumbers);
    if (deliveryMode === 'SPECIFIC_NUMBERS') {
      if (parsedSpecificNumbers.length === 0) {
        setAlertError('Please enter at least one valid 10-digit WhatsApp phone number.');
        return;
      }
    }

    const selectedImg = marketingImages.find((img: any) => img.id === selectedImageId)
      || (marketingImages.length > 0 ? marketingImages[0] : null);
    const effectiveHeaderImage = headerMediaUrl.trim() || selectedImg?.cloudinary_url || selectedImg?.webp_url || '';

    if (selectedTemplate?.header_type === 'IMAGE' && !effectiveHeaderImage) {
      setAlertError('This Meta template requires a Header Image. Please upload or select an image below before sending.');
      return;
    }

    if (selectedTemplate?.header_type === 'DOCUMENT' && !effectiveHeaderImage) {
      setAlertError('This Meta template requires a Header PDF / Document. Please upload or select a document below before sending.');
      return;
    }

    setAlertSuccess('');
    setAlertError('');
    setSending(true);

    try {
      let recipientType = 'AUDIENCE';
      let audienceNumbers: string[] = [];

      const parsedSpecificNumbers = parseRecipientNumbers(directNumbers);

      if (deliveryMode === 'SPECIFIC_NUMBERS') {
        recipientType = 'SPECIFIC_NUMBERS';
        audienceNumbers = parsedSpecificNumbers;
      } else if (deliveryMode === 'ALL') {
        recipientType = 'AUDIENCE';
        if (contacts.length > 0) {
          audienceNumbers = contacts.map((c) => c.phone_number);
        } else if (customAudienceText.trim()) {
          audienceNumbers = customAudienceText
            .split(/[\n,]/)
            .map((n) => n.trim())
            .filter((n) => n.length >= 10);
        }
      } else if (deliveryMode === 'CUSTOM_COUNT') {
        recipientType = 'AUDIENCE';
        const count = Math.max(1, customSendCount || 100);
        if (contacts.length > 0) {
          audienceNumbers = contacts.slice(0, count).map((c) => c.phone_number);
        } else if (customAudienceText.trim()) {
          audienceNumbers = customAudienceText
            .split(/[\n,]/)
            .map((n) => n.trim())
            .filter((n) => n.length >= 10)
            .slice(0, count);
        }
      }

      const varsList = uniqueVars.map((v) => templateVariables[v] || '');

      const payload = {
        recipient_type: recipientType,
        message_category: serviceType,
        phone_number: parsedSpecificNumbers[0] || directNumbers.trim().replace(/[^0-9]/g, '').slice(-10),
        phone_numbers: audienceNumbers,
        service_name: campaignTitle.trim() || selectedTemplate?.name || (serviceType === 'UTILITY' ? 'Utility Notification' : 'Marketing Broadcast'),
        template_id: selectedTemplate?.id,
        template_name: selectedTemplate?.name,
        template_variables: varsList,
        header_text: headerText.trim() || selectedTemplate?.header_text || '',
        header_media_url: effectiveHeaderImage,
        document_filename: documentFileName || 'Document.pdf',
        message: message.trim() || selectedTemplate?.body_text || '',
        buttons: (selectedTemplate?.buttons && selectedTemplate.buttons.length > 0)
          ? selectedTemplate.buttons.map((b: any) => (typeof b === 'string' ? b : b.text || ''))
          : buttons.filter((b) => b.trim().length > 0),
        footer_text: selectedTemplate?.footer_text || user?.client_details?.name || 'BitByte Platform',
        image_url: effectiveHeaderImage,
      };

      const res = await api.quickBroadcast(payload);

      if (res?.success) {
        const count = res.sent_count || 1;
        const campaignId = res.campaign_id;
        const singleTarget = parsedSpecificNumbers[0] || directNumbers;

        if (res.wallet_balance !== undefined) {
          setWalletBalance(res.wallet_balance);
        }
        window.dispatchEvent(new Event('bitbyte-wallet-updated'));

        // Reset all composer form fields & template variables completely
        setCampaignTitle('');
        setHeaderText('');
        setMessage('');
        setTemplateVariables({});
        setButtons([]);
        setNewButtonText('');
        setSelectedImageId(null);
        setHeaderMediaUrl('');
        setDocumentFileName('');
        setDirectNumbers('');
        setCustomAudienceText('');
        setExcelSummary('');

        // Clear composer image selection in UI without deleting from Cloudinary
        // (Meta servers need the URL to remain live to download media and avoid 131053 errors)
        setMarketingImages([]);

        if (deliveryMode === 'SPECIFIC_NUMBERS' && parsedSpecificNumbers.length === 1 && campaignId) {
          // Open verifying delivery modal immediately — DO NOT say "Success" yet!
          setDispatchPopup({
            isOpen: true,
            isSuccess: 'loading',
            title: 'Verifying Customer Delivery...',
            message: `Dispatched to Meta Cloud API. Waiting for live delivery confirmation on +91 ${singleTarget}...`,
            category: serviceType,
          });

          // Live poll Meta webhook status for up to 10 seconds
          let confirmedStatus: 'DELIVERED' | 'FAILED' | null = null;
          let failReason = '';
          for (let attempt = 0; attempt < 7; attempt++) {
            await new Promise((r) => setTimeout(r, 1400));
            try {
              const recRes = await api.getCampaignRecipients(campaignId);
              const rec = recRes?.recipients?.[0];
              if (rec) {
                if (rec.status === 'DELIVERED' || rec.status === 'READ') {
                  confirmedStatus = 'DELIVERED';
                  break;
                } else if (rec.status === 'FAILED') {
                  confirmedStatus = 'FAILED';
                  failReason = rec.error_message || 'Delivery rejected by Meta Cloud API.';
                  break;
                }
              }
            } catch {
              // ignore poll network glitch
            }
          }

          if (confirmedStatus === 'DELIVERED') {
            setAlertSuccess(`Message confirmed delivered to WhatsApp (+91 ${singleTarget})!`);
            setDispatchPopup({
              isOpen: true,
              isSuccess: true,
              title: 'Delivered to WhatsApp!',
              message: `Customer phone confirmed message delivery via Meta (+91 ${singleTarget}).`,
              category: serviceType,
            });
          } else if (confirmedStatus === 'FAILED') {
            setAlertError(failReason);
            setDispatchPopup({
              isOpen: true,
              isSuccess: false,
              title: 'Meta Delivery Blocked',
              message: failReason,
              category: serviceType,
              errorTip: failReason.includes('131049')
                ? `Meta anti-spam pacing blocked this marketing promotional message. Switch to ⚡ Utility Notification (₹${parseFloat(effectiveRates.UTILITY).toFixed(2)}) which has 100% guaranteed delivery.`
                : undefined,
            });
          } else {
            // Meta accepted but customer phone hasn't connected yet (e.g. phone off / pending)
            setAlertSuccess(`Message dispatched to Meta Cloud API (+91 ${singleTarget}).`);
            setDispatchPopup({
              isOpen: true,
              isSuccess: true,
              title: 'Dispatched to Meta Cloud API',
              message: `Message submitted to Meta. The recipient's phone may be offline or switched off. Status will update in Message History once they connect.`,
              category: serviceType,
            });
          }
        } else {
          // Bulk Broadcast
          const successMsg = `Broadcast successfully dispatched to ${count} recipient(s)! Real-time delivery tracking is active.`;
          setAlertSuccess(successMsg);
          setDispatchPopup({
            isOpen: true,
            isSuccess: true,
            title: 'Broadcast Dispatched',
            message: successMsg,
            category: serviceType,
          });
        }

        loadData(true);
      } else {
        const errorMsg = res?.error || res?.message || 'Failed to dispatch WhatsApp broadcast.';
        setAlertError(errorMsg);
        setDispatchPopup({
          isOpen: true,
          isSuccess: false,
          title: 'Delivery Failed',
          message: errorMsg,
          category: serviceType,
          errorTip: errorMsg.includes('131049')
            ? 'Meta policy blocks promotional messages to numbers that have not opted in. Switch to the Utility tab to send updates/alerts.'
            : undefined,
        });
      }
    } catch (err: any) {
      const errorMsg = err.message || 'Error executing WhatsApp broadcast.';
      setAlertError(errorMsg);
      setDispatchPopup({
        isOpen: true,
        isSuccess: false,
        title: 'Delivery Failed',
        message: errorMsg,
        category: serviceType,
      });
    } finally {
      setSending(false);
    }
  };

  // ── Image Handlers ──────────────────────────────────────────
  const loadImages = async () => {
    try {
      const res = await api.getMarketingImages();
      const imgs = res?.results || [];
      setMarketingImages(imgs);
    } catch { /* ignore */ }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImage(true);
    setImageUploadError('');
    try {
      const res = await api.uploadMarketingImage(file, file.name.replace(/\.[^.]+$/, ''));
      const newId = res?.image?.id || res?.id || null;
      await loadImages();
      if (newId) setSelectedImageId(newId);
      setAlertSuccess(`Media "${res?.image?.name || file.name}" uploaded successfully!`);
    } catch (err: any) {
      setImageUploadError(err.message || 'Upload failed. Check Cloudinary config.');
    } finally {
      setUploadingImage(false);
      if (imageInputRef.current) imageInputRef.current.value = '';
    }
  };

  const confirmDeleteImage = async () => {
    if (!deleteTarget) return;
    setDeletingImage(true);
    try {
      await api.deleteMarketingImage(deleteTarget.id);
      if (selectedImageId === deleteTarget.id) setSelectedImageId(null);
      await loadImages();
      setAlertSuccess(`Image "${deleteTarget.name}" deleted.`);
      setDeleteTarget(null);
    } catch (err: any) {
      setAlertError(err.message || 'Delete failed.');
    } finally {
      setDeletingImage(false);
    }
  };

  // Load images on mount
  // Start with a clean media upload zone on page load / new campaign

  if (selectedCampaignId) {
    return (
      <CampaignDetailView
        campaignId={selectedCampaignId}
        onBack={() => setSelectedCampaignId(null)}
      />
    );
  }

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Studio Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 bg-white px-6 py-5 rounded-2xl border border-slate-200/80 shadow-xs">
        <div>
          <div className="flex items-center space-x-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider rounded-lg bg-emerald-50 text-[#075E54] border border-emerald-200/70">
              <ShieldCheck className="w-3.5 h-3.5 text-[#075E54]" />
              <span>{user?.role === 'SUPERADMIN' ? 'Official Meta Gateway' : 'Broadcast Studio'}</span>
            </span>
            <span className="text-xs text-slate-400 font-semibold">
              {user?.role === 'SUPERADMIN' ? '+91 99444 95366' : (user?.client_details?.name || 'My Organization')}
            </span>
          </div>
          <h1 className="text-2xl font-black text-slate-900 tracking-tight mt-2">
            {serviceType === 'UTILITY'
              ? 'Utility Notifications'
              : serviceType === 'SERVICE'
              ? 'Customer Service Studio'
              : 'Marketing Broadcasts'}
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            {serviceType === 'UTILITY'
              ? `Dispatch instant transactional alerts, invoices, order confirmations, and delivery updates (${ratesLoaded ? `₹${parseFloat(effectiveRates.UTILITY).toFixed(2)}/msg` : '...'}).`
              : serviceType === 'SERVICE'
              ? `Handle 24-hour customer support replies and user-initiated inquiries (${ratesLoaded ? `₹${parseFloat(effectiveRates.SERVICE).toFixed(2)}/msg` : '...'}).`
              : `Broadcast high-converting promotional offers, festival sales, and product announcements with posters and CTA buttons (${ratesLoaded ? `₹${parseFloat(effectiveRates.MARKETING).toFixed(2)}/msg` : '...'}).`}
          </p>

          {/* Category Switcher Tabs */}
          <div className="flex flex-wrap items-center gap-2 pt-3">
            <button
              type="button"
              onClick={() => setServiceType('MARKETING')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all inline-flex items-center gap-1.5 ${
                serviceType === 'MARKETING'
                  ? 'bg-[#075E54] text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <span>📢 Marketing Broadcast</span>
              <span className={`text-[10px] px-1.5 py-0.2 rounded-md ${serviceType === 'MARKETING' ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'}`}>
                {ratesLoaded ? `₹${parseFloat(effectiveRates.MARKETING).toFixed(2)}` : <span className="inline-block w-8 h-3 bg-current opacity-25 animate-pulse rounded align-middle" />}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setServiceType('UTILITY')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all inline-flex items-center gap-1.5 ${
                serviceType === 'UTILITY'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <span>⚡ Utility Notification</span>
              <span className={`text-[10px] px-1.5 py-0.2 rounded-md ${serviceType === 'UTILITY' ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'}`}>
                {ratesLoaded ? `₹${parseFloat(effectiveRates.UTILITY).toFixed(2)}` : <span className="inline-block w-8 h-3 bg-current opacity-25 animate-pulse rounded align-middle" />}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setServiceType('SERVICE')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all inline-flex items-center gap-1.5 ${
                serviceType === 'SERVICE'
                  ? 'bg-purple-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <span>💬 Customer Service</span>
              <span className={`text-[10px] px-1.5 py-0.2 rounded-md ${serviceType === 'SERVICE' ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'}`}>
                {ratesLoaded ? `₹${parseFloat(effectiveRates.SERVICE).toFixed(2)}` : <span className="inline-block w-8 h-3 bg-current opacity-25 animate-pulse rounded align-middle" />}
              </span>
            </button>
          </div>

          {/* Category Guidance Notice */}
          {serviceType === 'UTILITY' && (
            <div className="mt-2.5 p-2.5 bg-blue-50 border border-blue-200/80 rounded-xl text-[11px] text-blue-900 flex items-start gap-2">
              <span className="font-extrabold shrink-0 text-blue-700">⚡ Instant Delivery:</span>
              <span>Utility category messages (orders, confirmations, receipts, ticket updates) at {ratesLoaded ? `₹${parseFloat(effectiveRates.UTILITY).toFixed(2)}/msg` : '...'}.</span>
            </div>
          )}
        </div>

        {/* Live Status Pill */}
        <div className="flex items-center space-x-3 bg-gradient-to-r from-emerald-50 to-white border border-emerald-200/80 px-4 py-3 rounded-xl shrink-0">
          <div className="w-10 h-10 rounded-xl bg-[#075E54] text-white flex items-center justify-center shadow-xs">
            <Smartphone className="w-5 h-5 text-[#25D366]" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#25D366] animate-pulse" />
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#075E54]">
                {user?.role === 'SUPERADMIN' ? 'Gateway Online' : 'Wallet Balance'}
              </p>
            </div>
            <p className="text-sm font-black text-slate-900 mt-0.5">
              {user?.role === 'SUPERADMIN' ? '+91 99444 95366' : `₹${parseFloat(walletBalance).toFixed(2)}`}
            </p>
          </div>
        </div>
      </div>

      {/* Alert Notices */}
      {alertSuccess && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 flex items-start space-x-3 shadow-xs">
          <CheckCircle className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          <div className="text-xs font-semibold">{alertSuccess}</div>
        </div>
      )}

      {alertError && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 flex items-start space-x-3 shadow-xs">
          <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
          <div className="text-xs font-semibold">{alertError}</div>
        </div>
      )}

      {/* TWO COLUMN WORKSPACE: COMPOSE (LEFT) + REAL PHONE PREVIEW (RIGHT) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Column (7 cols): Compose Form */}
        <div className="lg:col-span-7 space-y-6">
          {/* Campaign Details & Official Meta Template */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                <span>1. Message & Official Meta Template</span>
              </h2>
              {serviceType !== 'SERVICE' && onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('templates')}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[#075E54] hover:text-[#064E3B] bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200 transition-colors"
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>+ Create Meta Template</span>
                </button>
              )}
            </div>

            {/* If NOT SERVICE -> Official Meta Template Selection */}
            {serviceType !== 'SERVICE' ? (
              <div className="space-y-4">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                      Select Approved Meta Template ({filteredTemplates.length} available) *
                    </label>
                    <span className="text-[10px] font-bold text-[#075E54] bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200/60">
                      Official Meta Cloud API
                    </span>
                  </div>
                  <select
                    value={selectedTemplateId}
                    onChange={(e) => setSelectedTemplateId(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-xs font-semibold border border-slate-200 rounded-xl focus:outline-none focus:border-[#075E54] bg-white shadow-2xs"
                  >
                    {filteredTemplates.length === 0 ? (
                      <option value="">No approved {serviceType.toLowerCase()} templates found</option>
                    ) : (
                      filteredTemplates.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} (Approved · {t.language} · Header: {t.header_type}{t.carousel_cards?.length ? ` · ${t.carousel_cards.length}-card carousel` : ''})
                        </option>
                      ))
                    )}
                    <option value="CUSTOM_FALLBACK">-- Custom / Quick Free-Text Message --</option>
                  </select>
                </div>

                {/* Selected Template Specs Card */}
                {selectedTemplate && selectedTemplateId !== 'CUSTOM_FALLBACK' && (
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono font-bold text-slate-900">{selectedTemplate.name}</span>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                          <CheckCircle className="w-3 h-3" />
                          Approved by Meta
                        </span>
                      </div>
                      <span className="text-[10px] font-bold text-slate-500 uppercase">{selectedTemplate.language}</span>
                    </div>

                    <div className="text-xs text-slate-700 bg-white p-3 rounded-lg border border-slate-200 font-mono text-[11px] leading-relaxed whitespace-pre-wrap">
                      {selectedTemplate.body_text}
                    </div>

                    {selectedTemplate.footer_text && (
                      <p className="text-[10px] text-slate-400 italic">
                        Footer: {selectedTemplate.footer_text}
                      </p>
                    )}

                    {selectedTemplate.buttons && selectedTemplate.buttons.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {selectedTemplate.buttons.map((b: any, bi: number) => (
                          <span key={bi} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-bold bg-white text-[#075E54] border border-emerald-200 shadow-2xs">
                            <ExternalLink className="w-3 h-3" />
                            <span>{typeof b === 'string' ? b : b.text || 'Button'}</span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Dynamic Variables Input Section */}
                {selectedTemplate && selectedTemplateId !== 'CUSTOM_FALLBACK' && uniqueVars.length > 0 && (
                  <div className="p-4 rounded-xl bg-emerald-50/60 border border-emerald-200 space-y-3">
                    <h3 className="text-xs font-bold text-[#075E54] uppercase tracking-wider flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-[#075E54]" />
                      <span>Template Variables ({uniqueVars.length} Required Placeholders)</span>
                    </h3>
                    <div className="grid grid-cols-1 gap-3">
                      {uniqueVars.map((vNum) => (
                        <div key={vNum} className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <label className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
                              <span>Variable &#123;&#123;{vNum}&#125;&#125; Content / Value</span>
                              <span className="text-rose-500">*</span>
                            </label>
                            <span className="text-[10px] text-slate-400 font-medium">Supports long text & messages</span>
                          </div>
                          <textarea
                            rows={3}
                            value={templateVariables[vNum] || ''}
                            onChange={(e) => setTemplateVariables({ ...templateVariables, [vNum]: e.target.value })}
                            placeholder={`Type your message or value for {{${vNum}}} (e.g. ${vNum === '1' ? 'Customer Name or custom message text' : vNum === '2' ? 'Offer details / Order summary' : 'Additional text'})...`}
                            className="w-full px-3.5 py-2.5 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#075E54] focus:ring-2 focus:ring-[#075E54]/15 resize-y leading-relaxed shadow-sm transition-all placeholder:text-slate-400"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {isCarouselTemplate && (
                  <div className="space-y-4 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
                    <div>
                      <h3 className="text-sm font-bold text-[#075E54]">Product carousel · {carouselCardCount} cards</h3>
                      <p className="mt-1 text-xs text-slate-600">Same approved Marketing template. Enter exactly {carouselCardCount} products; each one becomes a card in this WhatsApp message.</p>
                      <p className="mt-1 rounded-lg bg-white p-2 text-[11px] text-slate-600">WhatsApp mapping: <strong>{'{{1}}'} = product name</strong>; <strong>{'{{2}}'} = price + currency + offer</strong>. Product code is saved for your requests only; this approved template has no product-code placeholder, so the customer will not receive it.</p>
                    </div>
                    <label className="block text-xs font-bold text-slate-700">Campaign title (optional)
                      <input className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm" maxLength={255} value={campaignTitle} onChange={(e) => setCampaignTitle(e.target.value)} placeholder="Leave blank to generate a title automatically" />
                    </label>

                    {carouselOptionsLoading && <p className="text-xs text-slate-500">Loading connected account and opted-in contacts...</p>}
                    {carouselOptionsError && <p role="alert" className="text-xs text-rose-700">{carouselOptionsError}</p>}
                    {!carouselOptionsLoading && carouselOptions && !carouselOptions.accounts.some((account) => account.connection_status === 'CONNECTED') && (
                      <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">No connected WhatsApp account found in this workspace. Reconnect the account before sending.</p>
                    )}
                    {!carouselOptionsLoading && carouselOptions && !selectedCarouselAccount && (
                      <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">This template is not linked to a WhatsApp account in the current workspace. Sync or create it under the correct account.</p>
                    )}
                    {selectedCarouselAccount && (
                      <p className="text-xs text-slate-600">
                        Sending account: <strong>{selectedCarouselAccount.business_name}</strong> · {selectedCarouselAccount.phone_number}
                        {selectedCarouselAccount.connection_status !== 'CONNECTED' && <span className="ml-1 font-bold text-rose-700">({selectedCarouselAccount.connection_status})</span>}
                      </p>
                    )}
                    {selectedCarouselAccount && selectedCarouselAccount.connection_status !== 'CONNECTED' && (
                      <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">Reconnect the WhatsApp account linked to this template before sending.</p>
                    )}
                    {!carouselOptionsLoading && carouselOptions && !carouselTemplateReady && selectedCarouselAccount?.connection_status === 'CONNECTED' && (
                      <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">This template's carousel card details are not synced or don't match the product-card format. Sync the template from Meta, then try again.</p>
                    )}

                    {carouselCards.map((card, index) => {
                      const cardTemplate = selectedTemplate.carousel_cards?.[index];
                      const offerPrice = calculateCarouselOffer(card.price, card.offer_percentage);
                      const updateCard = (values: Partial<CarouselCardDraft>) => {
                        setCarouselCards((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, ...values } : item));
                      };
                      return (
                        <fieldset key={`${selectedTemplate.id}-${index}`} className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2">
                          <legend className="px-1 text-xs font-bold text-slate-800">Product {index + 1} of {carouselCardCount}</legend>
                          <p className="text-xs text-slate-500 sm:col-span-2">{cardTemplate?.body || 'Approved carousel card'} · Buttons: {cardTemplate?.buttons?.map((button) => button.text).join(' / ') || `${cardTemplate?.btn1 || 'Book Now'} / ${cardTemplate?.btn2 || 'Request Call Back'}`}</p>
                          <label className="text-xs font-bold text-slate-600">Product name
                            <input className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" maxLength={120} value={card.product_name} onChange={(e) => updateCard({ product_name: e.target.value })} />
                          </label>
                          <label className="text-xs font-bold text-slate-600">Internal product code (not sent)
                            <input className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" maxLength={64} value={card.product_code} onChange={(e) => updateCard({ product_code: e.target.value })} />
                          </label>
                          <label className="text-xs font-bold text-slate-600">Price
                            <input className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" type="number" min="0" step="0.01" value={card.price} onChange={(e) => updateCard({ price: e.target.value })} />
                          </label>
                          <div className="grid grid-cols-[1fr_90px] gap-2">
                            <label className="text-xs font-bold text-slate-600">Offer percent
                              <input className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" type="number" min="0" max="100" step="0.01" value={card.offer_percentage} onChange={(e) => updateCard({ offer_percentage: e.target.value })} />
                            </label>
                            <label className="text-xs font-bold text-slate-600">Currency
                              <input className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm uppercase" maxLength={3} value={card.currency} onChange={(e) => updateCard({ currency: e.target.value.toUpperCase() })} />
                            </label>
                          </div>
                          <label className="text-xs font-bold text-slate-600">Product image
                            <input className="mt-1 block w-full text-xs font-normal" type="file" accept="image/jpeg,image/png" onChange={(e) => updateCard({ image: e.target.files?.[0] || null })} />
                            <span className="mt-1 block font-normal">JPEG/PNG, maximum 5 MB.</span>
                          </label>
                          <CarouselImagePreview image={card.image} />
                          {offerPrice !== null && <p className="text-xs text-slate-700 sm:col-span-2">Offer preview: <s>{card.currency} {card.price}</s> → <strong>{card.currency} {offerPrice}</strong> ({card.offer_percentage}% OFF)</p>}
                        </fieldset>
                      );
                    })}
                  </div>
                )}

                {/* Header Media if DOCUMENT */}
                {selectedTemplate && selectedTemplate.header_type === 'DOCUMENT' && (
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                      Header PDF Document URL (HTTPS) *
                    </label>
                    <input
                      type="url"
                      value={headerMediaUrl}
                      onChange={(e) => setHeaderMediaUrl(e.target.value)}
                      placeholder="https://example.com/invoice.pdf"
                      className="w-full px-3.5 py-2 text-xs font-semibold bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#075E54]"
                    />
                  </div>
                )}

                {/* Custom Fallback Box */}
                {(selectedTemplateId === 'CUSTOM_FALLBACK' || !selectedTemplate) && (
                  <div className="space-y-3 pt-2">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                        Campaign Title *
                      </label>
                      <input
                        type="text"
                        value={campaignTitle}
                        onChange={(e) => setCampaignTitle(e.target.value)}
                        placeholder="e.g. Special Offer Announcement"
                        className="w-full px-3.5 py-2 text-xs font-semibold border border-slate-200 rounded-xl focus:outline-none focus:border-[#075E54]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                        Message Content *
                      </label>
                      <textarea
                        rows={4}
                        value={message}
                        onChange={(e) => setMessage(e.target.value)}
                        placeholder="Type your WhatsApp message..."
                        className="w-full p-3.5 text-xs border border-slate-200 rounded-xl focus:outline-none focus:border-[#075E54]"
                      />
                    </div>
                  </div>
                )}
              </div>
            ) : (
              /* SERVICE TYPE COMPOSE (Customer Support 24h Window) */
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Customer Care Subject / Ticket *
                  </label>
                  <input
                    type="text"
                    value={campaignTitle}
                    onChange={(e) => setCampaignTitle(e.target.value)}
                    placeholder="e.g. Customer Support Reply / Ticket #204"
                    className="w-full px-3.5 py-2 text-xs font-semibold border border-slate-200 rounded-xl focus:outline-none focus:border-[#075E54]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Resolution Message * (Free tier within 24h window)
                  </label>
                  <textarea
                    rows={5}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Hello! Thank you for contacting our support team. Here is the update on your request..."
                    className="w-full p-3.5 text-xs border border-slate-200 rounded-xl focus:outline-none focus:border-[#075E54] leading-relaxed"
                  />
                </div>
              </div>
            )}
          </div>

          {/* ── Image Upload Section (When Marketing category OR template requires Header Image) ── */}
          {(serviceType === 'MARKETING' || selectedTemplate?.header_type === 'IMAGE') && (
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider flex items-center space-x-2">
                <ImageIcon className="w-4 h-4 text-[#075E54]" />
                <span>
                  {selectedTemplate?.header_type === 'VIDEO'
                    ? '1b. Template Header Video (Required by Meta) *'
                    : selectedTemplate?.header_type === 'DOCUMENT'
                    ? '1b. Template Header Document (Required by Meta) *'
                    : selectedTemplate?.header_type === 'IMAGE'
                    ? '1b. Template Header Image (Required by Meta) *'
                    : '1b. Marketing Media (Optional)'}
                </span>
              </h2>
              <span className="text-[11px] text-slate-400 font-medium">{marketingImages.length}/3 files</span>
            </div>

            {/* Upload Zone */}
            {marketingImages.length < 3 && (
              <div
                className="border-2 border-dashed border-emerald-200 rounded-xl p-5 text-center cursor-pointer hover:border-[#075E54] hover:bg-emerald-50/40 transition-all"
                onClick={() => imageInputRef.current?.click()}
              >
                <Upload className="w-6 h-6 text-[#075E54] mx-auto mb-2" />
                <p className="text-xs font-bold text-slate-700">
                  {selectedTemplate?.header_type === 'VIDEO'
                    ? 'Click to upload video'
                    : selectedTemplate?.header_type === 'DOCUMENT'
                    ? 'Click to upload PDF / Document'
                    : 'Click to upload image, video, or PDF'}
                </p>
                <p className="text-[11px] text-slate-400 mt-1">
                  {selectedTemplate?.header_type === 'VIDEO'
                    ? 'MP4, 3GP — max 16MB (Meta Cloud API limit)'
                    : selectedTemplate?.header_type === 'DOCUMENT'
                    ? 'PDF, DOCX, XLSX — max 100MB (Meta Cloud API limit)'
                    : 'JPG, PNG, WebP (5MB) · MP4, 3GP (16MB) · PDF, DOCX (100MB)'}
                </p>
                <input
                  ref={imageInputRef}
                  type="file"
                  accept={
                    selectedTemplate?.header_type === 'VIDEO'
                      ? 'video/mp4,video/3gpp,.mp4,.3gp'
                      : selectedTemplate?.header_type === 'DOCUMENT'
                      ? '.pdf,.doc,.docx,.xls,.xlsx,application/pdf'
                      : 'image/jpeg,image/jpg,image/png,image/webp,image/gif,video/mp4,video/3gpp,.mp4,.3gp,.pdf,.doc,.docx,.xls,.xlsx,application/pdf'
                  }
                  className="hidden"
                  onChange={handleImageUpload}
                  disabled={uploadingImage}
                />
              </div>
            )}

            {uploadingImage && (
              <div className="flex items-center space-x-2 text-xs text-emerald-700 font-semibold">
                <div className="w-4 h-4 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
                <span>Uploading media to Cloudinary...</span>
              </div>
            )}

            {imageUploadError && (
              <p className="text-xs text-rose-600 font-semibold">{imageUploadError}</p>
            )}

            {/* Image Grid */}
            {marketingImages.length > 0 && (
              <div className="grid grid-cols-3 gap-3">
                {marketingImages.map((img: any) => {
                  const mediaUrl = img.cloudinary_url || img.webp_url || '';
                  const isVid = /\.(mp4|3gp|mov|webm)(\?|$)/i.test(mediaUrl || img.name || '') || mediaUrl.includes('/video/upload/');
                  const isDoc = /\.(pdf|doc|docx|xls|xlsx)(\?|$)/i.test(mediaUrl || img.name || '') || mediaUrl.includes('/raw/upload/');
                  return (
                  <div
                    key={img.id}
                    className={`relative group rounded-xl overflow-hidden border-2 cursor-pointer transition-all ${
                      selectedImageId === img.id
                        ? 'border-[#075E54] ring-2 ring-[#25D366]/40'
                        : 'border-slate-200 hover:border-emerald-300'
                    }`}
                    onClick={() => setSelectedImageId(selectedImageId === img.id ? null : img.id)}
                  >
                    {isVid ? (
                      <video
                        src={mediaUrl}
                        className="w-full h-24 object-cover bg-slate-900"
                        muted
                        playsInline
                      />
                    ) : isDoc ? (
                      <div className="w-full h-24 bg-slate-100 flex items-center justify-center text-slate-500 text-xs font-bold">
                        PDF / DOC
                      </div>
                    ) : (
                      <img
                        src={img.cloudinary_url || img.webp_url}
                        alt={img.name}
                        className="w-full h-24 object-cover"
                        onError={(e) => {
                          const el = e.currentTarget;
                          if (img.webp_url && el.src !== img.webp_url) {
                            el.src = img.webp_url;
                          }
                        }}
                      />
                    )}
                    {/* Overlay on hover */}
                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center space-x-2">
                      <button
                        type="button"
                        title="Preview"
                        className="p-1.5 bg-white/90 rounded-lg"
                        onClick={(e) => { e.stopPropagation(); setPreviewImageUrl(img.cloudinary_url || img.webp_url); }}
                      >
                        <Eye className="w-3.5 h-3.5 text-slate-700" />
                      </button>
                      <button
                        type="button"
                        title="Delete"
                        className="p-1.5 bg-rose-500 hover:bg-rose-600 rounded-lg transition-colors"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeleteTarget({ id: img.id, name: img.name, url: img.cloudinary_url || img.webp_url });
                        }}
                      >
                        <Trash2 className="w-3.5 h-3.5 text-white" />
                      </button>
                    </div>
                    {/* Selected badge */}
                    {selectedImageId === img.id && (
                      <div className="absolute top-1.5 right-1.5 w-5 h-5 bg-[#075E54] rounded-full flex items-center justify-center">
                        <Check className="w-3 h-3 text-white" />
                      </div>
                    )}
                    <div className="p-1.5 bg-white">
                      <p className="text-[10px] font-bold text-slate-700 truncate">{img.name}</p>
                      <p className="text-[9px] text-slate-400">{img.file_size_kb}KB • {isVid ? 'Video' : isDoc ? 'Document' : 'WebP'}</p>
                    </div>
                  </div>
                  );
                })}
              </div>
            )}

            {selectedImageId && (
              <p className="text-[11px] text-emerald-700 font-semibold flex items-center space-x-1">
                <Check className="w-3.5 h-3.5" />
                <span>Media selected — will be sent with message</span>
              </p>
            )}
          </div>
          )}

          {/* Image Preview Modal */}
          {previewImageUrl && (
            <div
              className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-6"
              onClick={() => setPreviewImageUrl(null)}
            >
              <div className="relative max-w-lg w-full" onClick={e => e.stopPropagation()}>
                <img src={previewImageUrl} alt="Preview" className="w-full rounded-2xl shadow-2xl" />
                <button
                  type="button"
                  className="absolute top-3 right-3 w-8 h-8 bg-white rounded-full flex items-center justify-center text-slate-700 shadow hover:bg-slate-100"
                  onClick={() => setPreviewImageUrl(null)}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* Premium Delete Confirmation Modal */}
          {deleteTarget && (
            <div
              className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
              onClick={() => !deletingImage && setDeleteTarget(null)}
            >
              <div
                className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-sm w-full p-6 space-y-4 animate-in fade-in zoom-in-95 duration-150"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-start justify-between">
                  <div className="w-11 h-11 rounded-xl bg-rose-50 border border-rose-100 flex items-center justify-center text-rose-600">
                    <Trash2 className="w-5 h-5" />
                  </div>
                  <button
                    type="button"
                    disabled={deletingImage}
                    onClick={() => setDeleteTarget(null)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-1">
                  <h3 className="text-base font-black text-slate-900">Delete Marketing Image?</h3>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Are you sure you want to delete <span className="font-bold text-slate-700">"{deleteTarget.name}"</span>? This will permanently remove it from Cloudinary.
                  </p>
                </div>

                <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-50">
                  <img src={deleteTarget.url} alt={deleteTarget.name} className="w-full h-32 object-cover" />
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    disabled={deletingImage}
                    onClick={() => setDeleteTarget(null)}
                    className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition-colors disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={deletingImage}
                    onClick={confirmDeleteImage}
                    className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-sm transition-colors inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {deletingImage ? (
                      <>
                        <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        <span>Deleting...</span>
                      </>
                    ) : (
                      <>
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete Image</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Audience Selection */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                2. Connect Contacts & Target Audience
              </h2>
              <button
                type="button"
                onClick={handleConnectContacts}
                disabled={connectingContacts}
                className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-[#075E54] border border-emerald-200 rounded-lg text-xs font-bold transition-colors inline-flex items-center space-x-1.5"
              >
                <Users className="w-3.5 h-3.5" />
                <span>{connectingContacts ? 'Syncing...' : 'Sync Contacts'}</span>
              </button>
            </div>

            {/* Contacts Status Banner */}
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs">
              <div className="flex items-center space-x-2">
                <span className={`w-2.5 h-2.5 rounded-full ${(isCarouselTemplate ? (carouselOptions?.contacts.length || 0) : contacts.length) > 0 ? 'bg-emerald-500' : 'bg-slate-300'}`} />
                <span className="font-semibold text-slate-700">{isCarouselTemplate ? 'Opted-in Contacts:' : 'Connected Contacts:'}</span>
              </div>
              <span className="font-black text-[#075E54] text-sm">{isCarouselTemplate ? (carouselOptions?.contacts.length || 0) : contacts.length} Real Contacts Available</span>
            </div>

            {!isCarouselTemplate && (
              <>
            {/* 3 Delivery Choices */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => setDeliveryMode('ALL')}
                className={`p-3 rounded-xl border text-left transition-all ${
                  deliveryMode === 'ALL'
                    ? 'border-[#075E54] bg-emerald-50/60 ring-1 ring-[#075E54]'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <p className="text-xs font-bold text-slate-900">All Contacts</p>
                <p className="text-[11px] text-slate-500 mt-0.5">Send to all {contacts.length} contacts</p>
              </button>

              <button
                type="button"
                onClick={() => setDeliveryMode('CUSTOM_COUNT')}
                className={`p-3 rounded-xl border text-left transition-all ${
                  deliveryMode === 'CUSTOM_COUNT'
                    ? 'border-[#075E54] bg-emerald-50/60 ring-1 ring-[#075E54]'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <p className="text-xs font-bold text-slate-900">Custom Count</p>
                <p className="text-[11px] text-slate-500 mt-0.5">e.g. 50, 100, 500 people</p>
              </button>

              <button
                type="button"
                onClick={() => setDeliveryMode('SPECIFIC_NUMBERS')}
                className={`p-3 rounded-xl border text-left transition-all ${
                  deliveryMode === 'SPECIFIC_NUMBERS'
                    ? 'border-emerald-500 bg-emerald-50/60 ring-1 ring-emerald-500'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <p className="text-xs font-bold text-emerald-950 flex items-center gap-1.5">
                  <Smartphone className="w-3.5 h-3.5 text-[#075E54]" />
                  <span>Specific Number(s)</span>
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  1 or 10+ numbers / Excel
                </p>
              </button>
            </div>

            {/* Custom Count Input */}
            {deliveryMode === 'CUSTOM_COUNT' && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                  How many contacts to send to?
                </label>
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, contacts.length)}
                  value={customSendCount}
                  onChange={(e) => setCustomSendCount(parseInt(e.target.value) || 10)}
                  placeholder="e.g. 100"
                  className="w-full px-3 py-2 text-xs font-bold border border-slate-200 rounded-xl focus:outline-none focus:border-[#075E54] bg-white"
                />
                <p className="text-[10px] text-slate-500">Will send to the first {customSendCount} connected contacts.</p>
              </div>
            )}

            {/* Specific Numbers Input + Excel Upload */}
            {deliveryMode === 'SPECIFIC_NUMBERS' && (
              <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="block text-xs font-bold text-emerald-900 uppercase tracking-wider">
                    Enter Phone Numbers or Upload Excel *
                  </label>
                  <div className="flex items-center space-x-2">
                    <span className="text-[11px] font-semibold text-emerald-700 bg-white px-2 py-0.5 rounded-md border border-emerald-200">
                      {parseRecipientNumbers(directNumbers).length} Number(s) Ready
                    </span>
                  </div>
                </div>

                {/* Excel Upload Bar */}
                <div className="flex flex-wrap items-center gap-2 bg-white p-2.5 rounded-xl border border-emerald-200/80">
                  <button
                    type="button"
                    onClick={() => excelInputRef.current?.click()}
                    className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-[#075E54] hover:bg-[#064e46] text-white text-xs font-bold transition-colors"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>Upload Excel / CSV (.xlsx)</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadSampleExcel}
                    className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Sample Excel</span>
                  </button>
                  <input
                    ref={excelInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    className="hidden"
                    onChange={handleExcelUpload}
                  />
                  {excelSummary && (
                    <span className="text-[11px] font-bold text-emerald-700">{excelSummary}</span>
                  )}
                </div>

                <textarea
                  rows={2}
                  value={directNumbers}
                  onChange={(e) => setDirectNumbers(e.target.value)}
                  placeholder="Enter 1 number, 10 numbers (comma/line separated), or click Upload Excel above..."
                  className="w-full px-3 py-2 text-xs font-bold border border-slate-200 rounded-xl focus:outline-none focus:border-[#075E54] bg-white text-slate-900"
                />
                <p className="text-[11px] text-emerald-800">
                  Tip: Upload an Excel sheet (.xlsx / .csv) or paste customer phone numbers directly to broadcast in one click.
                </p>
              </div>
            )}

            {/* Optional additional numbers */}
            {deliveryMode !== 'SPECIFIC_NUMBERS' && (
              <div>
                <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1">
                  Or Paste Extra Numbers (Optional, Comma/Newline Separated)
                </label>
                <textarea
                  rows={2}
                  value={customAudienceText}
                  onChange={(e) => setCustomAudienceText(e.target.value)}
                  placeholder="e.g. 9876543210, 9123456780"
                  className="w-full p-2.5 text-xs border border-slate-200 rounded-xl focus:outline-none focus:border-[#075E54] font-mono"
                />
              </div>
            )}
              </>
            )}

            {isCarouselTemplate && (
              <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold text-slate-800">Choose recipients</h3>
                    <p className="text-[11px] text-slate-500">Contacts, Excel upload, or manual phone numbers.</p>
                  </div>
                  <span className="text-xs font-bold text-[#075E54]">{carouselRecipientCount} selected</span>
                </div>
                <div className="grid gap-2 sm:grid-cols-3">
                  {([
                    ['CONTACTS', `Contacts (${carouselOptions?.contacts.length || 0})`],
                    ['EXCEL', 'Upload Excel / CSV'],
                    ['MANUAL', 'Enter numbers'],
                  ] as const).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setCarouselAudienceMode(mode)}
                      className={`rounded-lg border px-3 py-2 text-xs font-bold transition-colors ${carouselAudienceMode === mode ? 'border-[#075E54] bg-white text-[#075E54] ring-1 ring-[#075E54]' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {carouselAudienceMode === 'CONTACTS' && (
                  <>
                    <input
                      type="search"
                      value={carouselContactSearch}
                      onChange={(e) => setCarouselContactSearch(e.target.value)}
                      placeholder="Search opted-in contacts"
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                    />
                    {visibleCarouselContacts.length > 0 && (
                      <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                        <input
                          type="checkbox"
                          checked={visibleCarouselContacts.every((contact) => carouselContactIds.includes(contact.id))}
                          onChange={(e) => {
                            const visibleIds = visibleCarouselContacts.map((contact) => contact.id);
                            setCarouselContactIds((current) => e.target.checked
                              ? Array.from(new Set([...current, ...visibleIds]))
                              : current.filter((id) => !visibleIds.includes(id)));
                          }}
                        />
                        Select all shown ({visibleCarouselContacts.length})
                      </label>
                    )}
                    <div className="max-h-52 space-y-1 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2">
                      {carouselOptionsLoading && <p className="p-2 text-xs text-slate-500">Loading contacts...</p>}
                      {!carouselOptionsLoading && visibleCarouselContacts.length === 0 && <p className="p-2 text-xs text-slate-500">No opted-in contacts found.</p>}
                      {visibleCarouselContacts.map((contact) => (
                        <label key={contact.id} className="flex items-center gap-2 rounded-lg p-2 text-xs hover:bg-emerald-50">
                          <input
                            type="checkbox"
                            checked={carouselContactIds.includes(contact.id)}
                            onChange={() => setCarouselContactIds((current) => current.includes(contact.id)
                              ? current.filter((id) => id !== contact.id)
                              : [...current, contact.id])}
                          />
                          <span>{contact.name || 'Customer'} <span className="text-slate-500">· {contact.phone_number}</span></span>
                        </label>
                      ))}
                    </div>
                  </>
                )}

                {carouselAudienceMode === 'EXCEL' && (
                  <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3">
                    <input ref={carouselExcelInputRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => void handleCarouselExcelUpload(e)} />
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={() => carouselExcelInputRef.current?.click()} className="rounded-lg bg-[#075E54] px-3 py-2 text-xs font-bold text-white">Choose Excel / CSV</button>
                      <button type="button" onClick={handleDownloadSampleExcel} className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-bold text-slate-700">Download sample</button>
                    </div>
                    {carouselExcelSummary && <p className="text-xs text-emerald-700">{carouselExcelSummary}</p>}
                    {carouselExcelError && <p role="alert" className="text-xs text-rose-700">{carouselExcelError}</p>}
                    {enteredCarouselNumbers.length > 0 && <p className="text-xs text-slate-600">{enteredCarouselNumbers.length} numbers entered · {resolvedCarouselContactIds.length} already saved as opted-in contacts.</p>}
                  </div>
                )}

                {carouselAudienceMode === 'MANUAL' && (
                  <div className="space-y-2">
                    <textarea
                      rows={3}
                      value={carouselRecipientNumbers}
                      onChange={(e) => {
                        setCarouselConsentConfirmed(false);
                        setCarouselRecipientNumbers(e.target.value);
                      }}
                      placeholder="Enter WhatsApp numbers separated by commas or new lines"
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                    />
                    <p className="text-[11px] text-slate-500">Numbers do not need to be saved first. New numbers are added to this workspace for campaign tracking after you confirm their opt-in.</p>
                    {enteredCarouselNumbers.length > 0 && <p className="text-xs text-slate-600">{enteredCarouselNumbers.length} numbers entered · {resolvedCarouselContactIds.length} already saved as opted-in contacts.</p>}
                  </div>
                )}
                {carouselAudienceMode !== 'CONTACTS' && enteredCarouselNumbers.length > 0 && (
                  <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3">
                    {unmatchedCarouselNumbers.length > 0 && (
                      <p className="text-xs text-amber-800">{unmatchedCarouselNumbers.length} number(s) are not in the saved opted-in list. New numbers will be added to campaign contacts for delivery tracking; opted-out or blocked numbers will be rejected.</p>
                    )}
                    <label className="flex items-start gap-2 text-xs text-slate-700">
                      <input
                        type="checkbox"
                        checked={carouselConsentConfirmed}
                        onChange={(e) => setCarouselConsentConfirmed(e.target.checked)}
                      />
                      <span>I confirm these numbers have opted in to receive WhatsApp marketing messages.</span>
                    </label>
                  </div>
                )}
                <p className="text-xs text-slate-600">Estimated marketing charge: <strong>₹{(Number(effectiveRates.MARKETING) * carouselRecipientCount).toFixed(2)}</strong> total ({carouselRecipientCount} recipients; one message per recipient).</p>
              </div>
            )}
          </div>

          {/* Launch Button */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs">
            <button
              type="button"
              onClick={handleQuickDispatch}
              disabled={sending || (isCarouselTemplate && !canSendCarousel)}
              className="w-full py-4 px-6 rounded-xl bg-gradient-to-r from-[#075E54] to-[#25D366] text-white font-extrabold text-sm shadow-md hover:opacity-95 transition-all flex items-center justify-center space-x-2 disabled:opacity-60 cursor-pointer disabled:cursor-not-allowed"
            >
              {sending ? (
                <>
                  <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  <span>Dispatching through WhatsApp Gateway...</span>
                </>
              ) : (
                <>
                  <Send className="w-5 h-5" />
                  <span>
                  {isCarouselTemplate
                    ? `Send ${carouselCardCount}-Card Carousel to ${carouselRecipientCount} ${carouselRecipientCount === 1 ? 'Contact' : 'Contacts'}`
                    : deliveryMode === 'SPECIFIC_NUMBERS'
                      ? (() => {
                          const validNums = parseRecipientNumbers(directNumbers);
                          const count = validNums.length;
                          const label = serviceType === 'UTILITY' ? 'Utility Update' : serviceType === 'SERVICE' ? 'Service Reply' : 'Marketing Message';
                          if (count > 1) return `Send ${label} to ${count} Numbers`;
                          const targetNum = validNums[0] || directNumbers.trim();
                          return `Send ${label} to +91 ${targetNum || '...'}`;
                        })()
                      : deliveryMode === 'CUSTOM_COUNT'
                      ? `Send ${serviceType === 'UTILITY' ? 'Utility Update' : serviceType === 'SERVICE' ? 'Service Reply' : 'Marketing Offer'} to ${Math.min(customSendCount, contacts.length || customSendCount)} Contacts`
                      : `Send ${serviceType === 'UTILITY' ? 'Utility Update' : serviceType === 'SERVICE' ? 'Service Reply' : 'Marketing Offer'} to ALL ${contacts.length} Contacts`}
                  </span>
                </>
              )}
            </button>
            {isCarouselTemplate && !canSendCarousel && (
              <p role="status" className="mt-3 text-center text-xs text-amber-800">{carouselSendBlocker}</p>
            )}
            {isCarouselTemplate && alertError && (
              <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-xs font-semibold text-rose-800">{alertError}</p>
            )}
            {isCarouselTemplate && alertSuccess && (
              <p role="status" className="mt-3 rounded-lg bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">{alertSuccess}</p>
            )}
          </div>
        </div>

        {/* Right Column (5 cols): Live Realistic Preview */}
        <div className="lg:col-span-5 sticky top-6">
          <div className="bg-slate-900 p-4 rounded-[40px] shadow-2xl border-4 border-slate-800 max-w-sm mx-auto">
            {/* Notch */}
            <div className="flex justify-center mb-3">
              <div className="w-24 h-4 bg-slate-800 rounded-full flex items-center justify-center">
                <div className="w-2.5 h-2.5 rounded-full bg-slate-950" />
              </div>
            </div>

            {/* Phone Screen */}
            <div className="bg-[#EFEAE2] rounded-[28px] overflow-hidden border border-slate-700 flex flex-col min-h-[500px] shadow-inner">
              {/* WhatsApp Header */}
              <div className="bg-[#075E54] text-white px-4 py-3 flex items-center justify-between shadow-xs">
                <div className="flex items-center space-x-2.5">
                  <div className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center text-white font-extrabold text-xs">
                    {user?.role === 'SUPERADMIN' ? 'BB' : (user?.client_details?.name || 'WA').slice(0, 2).toUpperCase()}
                  </div>
                  <div>
                    <h4 className="text-xs font-bold leading-tight">
                      {user?.role === 'SUPERADMIN' ? 'BitByte Official (+91 99444 95366)' : (user?.client_details?.name || 'Business Account')}
                    </h4>
                    <p className="text-[10px] text-emerald-200">
                      {user?.role === 'SUPERADMIN' ? 'Admin Verified Gateway' : 'Official WhatsApp'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center space-x-2 text-white/80 text-xs">
                  <PhoneCall className="w-4 h-4" />
                </div>
              </div>

              {/* Chat Canvas */}
              <div className="flex-1 p-3.5 space-y-3 overflow-y-auto">
                <div className="text-center">
                  <span className="px-2.5 py-0.5 rounded-md bg-white/80 text-slate-600 text-[10px] font-semibold">
                    TODAY
                  </span>
                </div>

                {/* Message Bubble */}
                {(() => {
                  const previewImg = marketingImages.find((img: any) => img.id === selectedImageId);
                  const activeHeaderImg = headerMediaUrl || previewImg?.cloudinary_url || previewImg?.webp_url;

                  // Compute live message text with variables filled in
                  let liveBody = '';
                  if (serviceType === 'SERVICE') {
                    liveBody = message || 'Your customer care resolution message will appear here...';
                  } else if (selectedTemplate && selectedTemplateId !== 'CUSTOM_FALLBACK') {
                    liveBody = selectedTemplate.body_text;
                    uniqueVars.forEach((v) => {
                      const userVal = templateVariables[v];
                      liveBody = liveBody.replace(
                        new RegExp(`\\{\\{${v}\\}\\}`, 'g'),
                        userVal ? userVal : `{{${v}}}`
                      );
                    });
                  } else {
                    liveBody = message || 'Your broadcast message preview will appear here...';
                  }

                  const activeHeaderText = (selectedTemplate?.header_text || headerText || '').trim();
                  const activeFooterText = (selectedTemplate?.footer_text || (serviceType === 'SERVICE' ? 'BitByte Support' : '')).trim();

                  // Buttons to render
                  const activeButtons = (selectedTemplate?.buttons && selectedTemplate.buttons.length > 0)
                    ? selectedTemplate.buttons.map((b: any) => (typeof b === 'string' ? b : b.text || ''))
                    : buttons;

                  return (
                    <div className="bg-white rounded-2xl rounded-tl-xs p-2.5 shadow-sm max-w-[92%] border border-slate-200/60 space-y-2">
                      {/* Media Header */}
                      {selectedTemplate?.header_type === 'IMAGE' && activeHeaderImg && (
                        <img
                          src={activeHeaderImg}
                          alt="Template Header"
                          className="w-full h-36 object-cover rounded-xl"
                          onError={(e) => {
                            const el = e.currentTarget;
                            if (previewImg?.webp_url && el.src !== previewImg.webp_url) {
                              el.src = previewImg.webp_url;
                            }
                          }}
                        />
                      )}
                      {selectedTemplate?.header_type === 'DOCUMENT' && (
                        <div className="flex items-center gap-2 p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 text-xs font-semibold">
                          <FileText className="w-5 h-5 text-rose-500" />
                          <span className="truncate">{documentFileName || 'Document.pdf'}</span>
                        </div>
                      )}
                      {/* Fallback media if custom mode */}
                      {(!selectedTemplate || selectedTemplate.header_type === 'NONE') && previewImg && (() => {
                        const pUrl = previewImg.cloudinary_url || previewImg.webp_url || '';
                        const pIsVid = /\.(mp4|3gp|mov|webm)(\?|$)/i.test(pUrl || previewImg.name || '') || pUrl.includes('/video/upload/');
                        return pIsVid ? (
                          <video
                            src={pUrl}
                            controls
                            className="w-full h-36 object-cover rounded-xl bg-slate-900"
                          />
                        ) : (
                          <img
                            src={previewImg.cloudinary_url || previewImg.webp_url}
                            alt={previewImg.name}
                            className="w-full h-36 object-cover rounded-xl"
                          />
                        );
                      })()}

                      <div className="px-1 space-y-1.5">
                        {activeHeaderText && (
                          <div className="font-bold text-xs text-slate-900 border-b border-slate-100 pb-1">
                            {activeHeaderText}
                          </div>
                        )}

                        <div className="text-[11px] text-slate-800 whitespace-pre-wrap leading-relaxed">
                          {liveBody}
                        </div>

                        {activeFooterText && (
                          <div className="text-[10px] text-slate-400 italic">
                            {activeFooterText}
                          </div>
                        )}

                        <div className="flex items-center justify-end space-x-1 text-[9px] text-slate-400 pt-0.5">
                          <span>12:00 PM</span>
                          <CheckCheck className="w-3 h-3 text-sky-500" />
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {isCarouselTemplate && (
                  <div className="max-w-full">
                    <p className="mb-1 px-1 text-[9px] font-semibold text-slate-500">Product carousel · {carouselCardCount} cards · swipe to preview</p>
                    <div className="flex gap-2 overflow-x-auto pb-2">
                      {carouselCards.map((card, index) => {
                        const cardTemplate = selectedTemplate?.carousel_cards?.[index];
                        const priceText = formatCarouselPriceParam(card);
                        const cardBody = (cardTemplate?.body || '*{{1}}* is available now for {{2}}. Tap a button below to book or request a callback.')
                          .replace(/\{\{1\}\}/g, card.product_name ? sanitizeCarouselParam(card.product_name) : 'Product name')
                          .replace(/\{\{2\}\}/g, priceText);
                        const cardButtons = cardTemplate?.buttons?.map((button) => button.text)
                          || [cardTemplate?.btn1 || 'Book Now', cardTemplate?.btn2 || 'Request Call Back'];

                        return (
                          <div key={`preview-${selectedTemplate?.id}-${index}`} className="w-40 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                            <CarouselImagePreview image={card.image} />
                            <div className="space-y-2 p-2 text-[10px] text-slate-800">
                              <p className="whitespace-pre-wrap leading-relaxed">{cardBody}</p>
                              {cardButtons.map((button, buttonIndex) => (
                                <div key={`${button}-${buttonIndex}`} className="border-t border-slate-100 pt-1.5 text-center font-bold text-[#075E54]">{button}</div>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Buttons */}
                {(() => {
                  const activeButtons = (selectedTemplate?.buttons && selectedTemplate.buttons.length > 0)
                    ? selectedTemplate.buttons.map((b: any) => (typeof b === 'string' ? b : b.text || ''))
                    : buttons;

                  if (!activeButtons || activeButtons.length === 0) return null;

                  return (
                    <div className="space-y-1.5 max-w-[92%]">
                      {activeButtons.map((btn: string, idx: number) => (
                        <div
                          key={idx}
                          className="bg-white py-2 px-3 rounded-xl border border-slate-200 text-[#075E54] text-xs font-bold flex items-center justify-center space-x-1.5 shadow-2xs"
                        >
                          <span>{btn}</span>
                          <ExternalLink className="w-3 h-3 text-[#075E54]/70" />
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Recent Broadcast History (Last 5) */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <h3 className="text-sm font-extrabold text-slate-900">Recent Broadcast History</h3>
            <span className="text-[11px] text-slate-400 font-semibold">(Latest 5)</span>
          </div>
          <div className="flex items-center space-x-3">
            <span className="text-xs text-slate-500 font-semibold">{campaigns.length} Total</span>
            {onNavigate && campaigns.length > 5 && (
              <button
                type="button"
                onClick={() => onNavigate('delivery-logs')}
                className="text-xs font-bold text-[#075E54] hover:underline"
              >
                View All History →
              </button>
            )}
          </div>
        </div>

        {loading ? (
          <TableSkeleton rows={5} cols={6} />
        ) : campaigns.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500">No campaigns created yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-100 text-slate-500 uppercase tracking-wider font-semibold">
                <tr>
                  <th className="py-3 px-4">Campaign Name</th>
                  <th className="py-3 px-4">Recipients</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Delivered</th>
                  <th className="py-3 px-4">Failed</th>
                  <th className="py-3 px-4">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {campaigns.slice(0, 5).map((camp) => (
                  <tr
                    key={camp.id}
                    onClick={() => setSelectedCampaignId(camp.id)}
                    className="hover:bg-emerald-50/50 cursor-pointer transition-colors group"
                    title="Click to view full recipient phone numbers & delivery report"
                  >
                    <td className="py-3.5 px-4 font-bold text-slate-900 group-hover:text-[#075E54]">{camp.name}</td>
                    <td className="py-3.5 px-4">{camp.total_recipients}</td>
                    <td className="py-3.5 px-4">
                      <Badge status={camp.status} />
                    </td>
                    <td className="py-3.5 px-4 font-bold text-emerald-600">{camp.delivered_count || camp.sent_count}</td>
                    <td className="py-3.5 px-4 font-bold text-rose-600">{camp.failed_count}</td>
                    <td className="py-3.5 px-4 text-slate-500">
                      {camp.created_at ? new Date(camp.created_at).toLocaleString() : 'N/A'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Dispatch Result Popup Modal (Success or Meta Error) */}
      <Modal
        isOpen={!!dispatchPopup}
        onClose={() => setDispatchPopup(null)}
        title={dispatchPopup?.title || 'Dispatch Status'}
      >
        <div className="text-center py-4 space-y-4">
          <div
            className={`w-16 h-16 rounded-full flex items-center justify-center mx-auto ${
              dispatchPopup?.isSuccess === 'loading'
                ? 'bg-blue-100 text-blue-600 animate-pulse'
                : dispatchPopup?.isSuccess
                ? 'bg-emerald-100 text-emerald-600'
                : 'bg-rose-100 text-rose-600'
            }`}
          >
            {dispatchPopup?.isSuccess === 'loading' ? (
              <Loader2 className="w-9 h-9 animate-spin text-blue-600" />
            ) : dispatchPopup?.isSuccess ? (
              <CheckCircle className="w-9 h-9" />
            ) : (
              <XCircle className="w-9 h-9" />
            )}
          </div>
          <div className="space-y-2">
            <p
              className={`text-base font-extrabold ${
                dispatchPopup?.isSuccess === 'loading'
                  ? 'text-blue-900'
                  : dispatchPopup?.isSuccess
                  ? 'text-slate-900'
                  : 'text-rose-900'
              }`}
            >
              {dispatchPopup?.title}
            </p>
            <p className="text-sm font-medium text-slate-700 leading-relaxed max-w-sm mx-auto">
              {dispatchPopup?.message}
            </p>
            {dispatchPopup?.errorTip && (
              <p className="text-xs font-medium text-amber-800 bg-amber-50 p-2.5 rounded-xl border border-amber-200 text-left">
                💡 {dispatchPopup.errorTip}
              </p>
            )}
            <p className="text-[11px] text-slate-400">
              Meta WhatsApp Cloud API ({dispatchPopup?.category})
            </p>
          </div>

          {dispatchPopup?.errorTip && dispatchPopup.errorTip.includes('Utility') && (
            <button
              type="button"
              onClick={() => {
                setDispatchPopup(null);
                setServiceType('UTILITY');
              }}
              className="w-full py-2.5 font-bold text-xs rounded-xl bg-blue-600 hover:bg-blue-700 text-white transition-colors flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
            >
              <span>⚡ Switch to Utility Notification (₹{parseFloat(effectiveRates.UTILITY).toFixed(2)})</span>
            </button>
          )}

          <button
            type="button"
            disabled={dispatchPopup?.isSuccess === 'loading'}
            onClick={() => setDispatchPopup(null)}
            className={`w-full py-2.5 font-bold text-sm rounded-xl transition-colors text-white ${
              dispatchPopup?.isSuccess === 'loading'
                ? 'bg-slate-300 cursor-not-allowed text-slate-500'
                : dispatchPopup?.isSuccess
                ? 'bg-[#075E54] hover:bg-[#064E3B] cursor-pointer'
                : 'bg-slate-800 hover:bg-slate-900 cursor-pointer'
            }`}
          >
            {dispatchPopup?.isSuccess === 'loading'
              ? 'Verifying delivery...'
              : dispatchPopup?.isSuccess
              ? 'OK, Got It'
              : 'Close'}
          </button>
        </div>
      </Modal>
    </div>
  );
};
