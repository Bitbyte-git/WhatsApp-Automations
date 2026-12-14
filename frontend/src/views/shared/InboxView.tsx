import React, { useState, useEffect, useRef } from 'react';
import {
  Search,
  Send,
  Paperclip,
  Check,
  CheckCheck,
  Clock,
  AlertCircle,
  Smartphone,
  User,
  MoreVertical,
  Smile,
  Image,
  RefreshCw,
  Phone,
  FileCode,
  Sparkles,
  Info,
  X,
  MessageSquare,
  Plus,
} from 'lucide-react';
import { InboxListSkeleton, ChatMessagesSkeleton } from '../../components/Skeleton';
import { api } from '../../services/api';
import { Conversation, Message, WhatsAppAccount } from '../../types';
import { Badge } from '../../components/Badge';
import { EmptyState } from '../../components/EmptyState';

export const InboxView: React.FC = () => {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedConv, setSelectedConv] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);
  const [search, setSearch] = useState('');
  const [accounts, setAccounts] = useState<WhatsAppAccount[]>([]);
  const [inboxError, setInboxError] = useState('');
  const [toast, setToast] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  // New Chat Modal State
  const [newChatModalOpen, setNewChatModalOpen] = useState(false);
  const [newChatPhone, setNewChatPhone] = useState('');
  const [newChatName, setNewChatName] = useState('');
  const [newChatMessage, setNewChatMessage] = useState('');
  const [startingChat, setStartingChat] = useState(false);

  // Template Modal State
  const [templateModalOpen, setTemplateModalOpen] = useState(false);
  const [templates, setTemplates] = useState<any[]>([]);
  const [templatesLoading, setTemplatesLoading] = useState(false);
  const [sendingTemplate, setSendingTemplate] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const selectedConvRef = useRef<Conversation | null>(null);
  selectedConvRef.current = selectedConv;

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  const loadConversations = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search) params.append('search', search);

      const res = await api.getConversations(params.toString());
      const convList: Conversation[] = res.results || [];
      setConversations(convList);
      setInboxError('');
      setSelectedConv((current) => convList.find((conv) => conv.id === current?.id) || convList[0] || null);
    } catch (err) {
      setInboxError(err instanceof Error ? err.message : 'Failed to load conversations.');
      if (!silent) {
        setConversations([]);
        setSelectedConv(null);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const loadAccounts = async () => {
    try {
      setAccounts(await api.getInboxAccounts());
    } catch (err) {
      setAccounts([]);
      setToast({ type: 'error', text: err instanceof Error ? err.message : 'Failed to load inbox accounts.' });
    }
  };

  const loadMessages = async (convId: number, silent = false) => {
    if (!silent) setMessagesLoading(true);
    try {
      const res = await api.getMessages(convId);
      const newMessages: Message[] = res.results || res || [];
      if (selectedConvRef.current?.id === convId) setMessages(newMessages);
    } catch (err) {
      if (selectedConvRef.current?.id === convId) {
        if (!silent) setMessages([]);
        setToast({ type: 'error', text: err instanceof Error ? err.message : 'Failed to load messages.' });
      }
    } finally {
      if (!silent && selectedConvRef.current?.id === convId) setMessagesLoading(false);
    }
  };

  // Initial load
  useEffect(() => {
    loadAccounts();
  }, []);

  useEffect(() => {
    loadConversations();
  }, [search]);

  // When selected conversation changes
  useEffect(() => {
    setMessages([]);
    if (selectedConv) {
      loadMessages(selectedConv.id);
      api.markConversationRead(selectedConv.id).catch((err) => {
        setToast({ type: 'error', text: err instanceof Error ? err.message : 'Failed to mark conversation as read.' });
      });
    } else {
      setMessagesLoading(false);
    }
  }, [selectedConv?.id]);

  // Auto-scroll when messages update
  useEffect(() => {
    scrollToBottom();
  }, [messages.length]);

  // Real-Time Background Polling (Every 3.5 seconds)
  useEffect(() => {
    const timer = setInterval(() => {
      // 1. Silently update conversation list for unread counts & recent messages
      loadConversations(true);

      // 2. Silently update active conversation messages
      const currentId = selectedConvRef.current?.id;
      if (currentId) {
        api.getMessages(currentId)
          .then((res) => {
            if (selectedConvRef.current?.id !== currentId) return;
            const freshMessages: Message[] = res.results || res || [];
            setMessages((prev) => {
              if (
                freshMessages.length !== prev.length ||
                (freshMessages.length > 0 &&
                  prev.length > 0 &&
                  freshMessages[freshMessages.length - 1]?.id !== prev[prev.length - 1]?.id)
              ) {
                return freshMessages;
              }
              // Check if any message status changed (e.g. SENT -> DELIVERED -> READ)
              const hasStatusDiff = freshMessages.some(
                (fm, idx) => prev[idx] && fm.status !== prev[idx].status
              );
              if (hasStatusDiff) return freshMessages;
              return prev;
            });
          })
          .catch((err) => {
            if (selectedConvRef.current?.id === currentId) {
              setToast({ type: 'error', text: err instanceof Error ? err.message : 'Failed to refresh messages.' });
            }
          });
      }
    }, 3500);

    return () => clearInterval(timer);
  }, [search]);

  // Calculate 24-Hour Customer Window
  const lastInboundMsg = [...messages].reverse().find((m) => m.direction === 'INBOUND');
  const nowMs = Date.now();
  let is24HourWindowActive = false;
  let hoursRemaining = 0;

  if (lastInboundMsg?.created_at) {
    const inboundTime = new Date(lastInboundMsg.created_at).getTime();
    const diffHours = (nowMs - inboundTime) / (1000 * 60 * 60);
    if (diffHours < 24) {
      is24HourWindowActive = true;
      hoursRemaining = Math.max(0, Math.floor(24 - diffHours));
    }
  }

  // Load Templates for quick re-engagement
  const handleOpenTemplatesModal = async () => {
    setTemplateModalOpen(true);
    setTemplatesLoading(true);
    try {
      const res = await api.getTemplates(selectedConv ? `client_id=${selectedConv.client}` : '');
      const list = res.results || res || [];
      setTemplates(list.filter((t: any) => t.status === 'APPROVED' || !t.status));
    } catch {
      setTemplates([]);
    } finally {
      setTemplatesLoading(false);
    }
  };

  // Send an approved Meta Template Message
  const handleSendTemplate = async (tmpl: any) => {
    if (!selectedConv || sendingTemplate) return;
    setSendingTemplate(true);
    setToast(null);

    try {
      const res = await api.sendMessage({
        conversation_id: selectedConv.id,
        message_type: 'TEMPLATE',
        template_name: tmpl.name,
        language_code: tmpl.language || 'en_US',
        content: `Template: ${tmpl.name}`,
      });

      if (res.success && res.message) {
        setMessages((prev) => [...prev, res.message]);
        setTemplateModalOpen(false);
        setToast({ type: 'success', text: `Template "${tmpl.name}" sent! 24h customer window re-opened.` });
        loadConversations(true);
        window.dispatchEvent(new Event('bitbyte-wallet-updated'));
      } else {
        setToast({ type: 'error', text: res.error || 'Failed to dispatch template.' });
      }
    } catch (err: any) {
      setToast({ type: 'error', text: err.message || 'Error dispatching template.' });
    } finally {
      setSendingTemplate(false);
    }
  };

  // Send Free-Form Text Message
  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyText.trim() || !selectedConv || sending) return;

    setSending(true);
    setToast(null);
    try {
      const res = await api.sendMessage({
        conversation_id: selectedConv.id,
        content: replyText.trim(),
        message_type: 'TEXT',
      });

      if (res.success && res.message) {
        setMessages((prev) => [...prev, res.message]);
        setReplyText('');
        loadConversations(true);
        window.dispatchEvent(new Event('bitbyte-wallet-updated'));
      } else {
        setToast({ type: 'error', text: res.error || 'Failed to send message via Meta Cloud API.' });
      }
    } catch (err: any) {
      setToast({
        type: 'error',
        text: err.message || 'Error sending message. Check Meta Cloud API credentials or 24h window.',
      });
    } finally {
      setSending(false);
    }
  };

  // Start New Chat with a Phone Number
  const handleStartNewChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newChatPhone.trim() || startingChat) return;
    setStartingChat(true);
    setToast(null);

    try {
      let cleanPhone = newChatPhone.replace(/[^0-9+]/g, '');
      if (!cleanPhone.startsWith('+') && cleanPhone.length === 10) {
        cleanPhone = '+91' + cleanPhone;
      }

      const accId = accounts[0]?.id;

      const res = await api.sendMessage({
        whatsapp_account_id: accId,
        to_phone_number: cleanPhone,
        content: newChatMessage.trim() || 'Hello! Thank you for connecting with us.',
        message_type: 'TEXT',
      });

      if (res.success) {
        setNewChatModalOpen(false);
        setNewChatPhone('');
        setNewChatName('');
        setNewChatMessage('');
        setToast({ type: 'success', text: `Chat started successfully with ${cleanPhone}!` });
        await loadConversations();
        window.dispatchEvent(new Event('bitbyte-wallet-updated'));
      } else {
        setToast({
          type: 'error',
          text: res.error || 'Failed to start chat. For new contacts, please send an approved Meta Template first.',
        });
      }
    } catch (err: any) {
      setToast({ type: 'error', text: err.message || 'Error starting new chat session.' });
    } finally {
      setStartingChat(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Toast Notification */}
      {toast && (
        <div
          className={`flex items-center justify-between p-3.5 rounded-2xl border text-xs font-semibold shadow-sm transition-all ${
            toast.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center space-x-2.5">
            {toast.type === 'success' ? (
              <Check className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{toast.text}</span>
          </div>
          <button
            onClick={() => setToast(null)}
            className="text-gray-400 hover:text-gray-600 px-1 rounded-lg"
          >
            ✕
          </button>
        </div>
      )}

      {/* Main Inbox Container */}
      <div className="bg-white rounded-2xl border border-[#DCEFE4] shadow-xs overflow-hidden flex h-[calc(100vh-132px)]">
        {/* Left Column: Conversation List */}
        <div className="w-80 md:w-96 border-r border-[#DCEFE4] flex flex-col bg-white shrink-0">
          {/* Header & Filter */}
          <div className="p-4 border-b border-[#DCEFE4] bg-gradient-to-r from-[#E8F9EF]/70 via-[#F5FBF7] to-white">
            <div className="flex items-center justify-between mb-2.5">
              <div className="flex items-center space-x-2">
                <h3 className="text-sm font-extrabold text-[#17211D]">Team Inbox</h3>
                <span className="flex items-center space-x-1 text-[10px] font-bold text-[#075E54] bg-[#E8F9EF] px-2 py-0.5 rounded-full border border-[#CBEAD7]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#25D366] animate-pulse" />
                  <span>Live</span>
                </span>
              </div>
              <div className="flex items-center space-x-1.5">
                <button
                  type="button"
                  onClick={() => setNewChatModalOpen(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold text-white bg-[#075E54] hover:bg-[#064E3B] rounded-xl transition-colors shadow-2xs cursor-pointer"
                  title="Start a new WhatsApp chat with any phone number"
                >
                  <Plus className="w-3.5 h-3.5 text-[#25D366]" />
                  <span>New Chat</span>
                </button>
                <button
                  type="button"
                  onClick={() => loadConversations()}
                  className="p-1.5 text-[#718078] hover:text-[#075E54] hover:bg-[#E8F9EF] rounded-xl transition-colors cursor-pointer"
                  title="Refresh messages now"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="relative mb-2">
              <Search className="w-3.5 h-3.5 text-[#718078] absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Search conversations..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-[#DCEFE4] rounded-xl text-[#17211D] focus:outline-none focus:border-[#16A765]"
              />
            </div>

            {accounts.length > 0 && (
              <div className="flex items-center space-x-2 px-3 py-1.5 bg-[#E8F9EF]/80 border border-[#CBEAD7] rounded-xl text-xs font-semibold text-[#075E54]">
                <Smartphone className="w-3.5 h-3.5 text-[#16A765] shrink-0" />
                <span className="truncate font-mono">{accounts.length === 1 ? `${accounts[0].business_name} (${accounts[0].phone_number})` : `${accounts.length} WhatsApp accounts`}</span>
              </div>
            )}
          </div>

          {/* Conversation List Items */}
          <div className="flex-1 overflow-y-auto divide-y divide-[#E8F9EF]">
            {inboxError && <p role="alert" className="m-3 rounded-xl bg-rose-50 p-3 text-xs text-rose-800">Could not load inbox: {inboxError}</p>}
            {loading ? (
              <InboxListSkeleton count={6} />
            ) : conversations.length === 0 && !inboxError ? (
              <div className="p-8 text-center text-xs text-[#718078]">
                <p className="font-semibold text-[#17211D]">No active conversations</p>
                <p className="mt-1">Real incoming WhatsApp chats received via Meta webhooks will appear here.</p>
              </div>
            ) : (
              conversations.map((conv) => {
                const isSelected = selectedConv?.id === conv.id;
                return (
                  <div
                    key={conv.id}
                    onClick={() => setSelectedConv(conv)}
                    className={`p-3.5 flex items-start space-x-3 cursor-pointer transition-colors ${
                      isSelected ? 'bg-[#E8F9EF]/75 border-l-4 border-[#16A765]' : 'hover:bg-[#F5FBF7]'
                    }`}
                  >
                    <div className="w-10 h-10 rounded-full bg-[#E8F9EF] border border-[#CBEAD7] text-[#075E54] flex items-center justify-center font-extrabold text-xs shrink-0">
                      {conv.contact?.name?.charAt(0) || <User className="w-5 h-5 text-[#075E54]" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-[#17211D] truncate">
                          {conv.contact?.name || conv.contact?.phone_number}
                        </span>
                        {conv.last_message_at && (
                          <span className="text-[10px] text-[#718078] shrink-0">
                            {new Date(conv.last_message_at).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#718078] truncate mt-0.5">
                        {conv.last_message_preview || 'No messages yet'}
                      </p>
                      <div className="flex items-center justify-between mt-1">
                        <span className="text-[10px] text-[#718078] font-mono truncate">
                          {conv.whatsapp_account?.business_name || conv.contact?.phone_number}
                        </span>
                        {conv.unread_count > 0 && (
                          <span className="px-1.5 py-0.2 bg-[#16A765] text-white text-[10px] font-bold rounded-full">
                            {conv.unread_count}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right Column: Chat Thread */}
        <div className="flex-1 flex flex-col bg-[#F5FBF7]">
          {selectedConv ? (
            <>
              {/* Chat Thread Header */}
              <div className="h-16 bg-white border-b border-[#DCEFE4] px-6 flex items-center justify-between shrink-0">
                <div className="flex items-center space-x-3">
                  <div className="w-10 h-10 rounded-full bg-[#E8F9EF] border border-[#CBEAD7] text-[#075E54] flex items-center justify-center font-extrabold text-sm">
                    {selectedConv.contact?.name?.charAt(0) || <User className="w-5 h-5 text-[#075E54]" />}
                  </div>
                  <div>
                    <h4 className="text-sm font-extrabold text-[#17211D]">
                      {selectedConv.contact?.name || selectedConv.contact?.phone_number}
                    </h4>
                    <div className="flex items-center space-x-2 text-[11px] text-[#718078]">
                      <span className="font-mono">{selectedConv.contact?.phone_number}</span>
                      <span>•</span>
                      <span className="text-[#16A765] font-semibold">
                        via {selectedConv.whatsapp_account?.business_name || 'WhatsApp Business'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center space-x-3">
                  {/* Meta 24-Hour Window Status Indicator */}
                  {is24HourWindowActive ? (
                    <span
                      title="Customer messaged recently. Free-form text replies are fully allowed by Meta."
                      className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#E8F9EF] text-[#075E54] text-[11px] font-bold rounded-full border border-[#CBEAD7]"
                    >
                      <span className="w-2 h-2 rounded-full bg-[#25D366]" />
                      <span>24h Window Active (~{hoursRemaining}h left)</span>
                    </span>
                  ) : (
                    <span
                      title="Customer has not replied in >24 hours. Meta requires sending an approved Template to re-open."
                      className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 bg-amber-50 text-amber-800 text-[11px] font-bold rounded-full border border-amber-200"
                    >
                      <span className="w-2 h-2 rounded-full bg-amber-500" />
                      <span>24h Window Closed</span>
                    </span>
                  )}

                  <button
                    type="button"
                    onClick={handleOpenTemplatesModal}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#E8F9EF] hover:bg-[#d7f4e4] text-[#075E54] text-xs font-bold rounded-xl border border-[#CBEAD7] transition-colors cursor-pointer"
                  >
                    <FileCode className="w-3.5 h-3.5 text-[#16A765]" />
                    <span>Send Template</span>
                  </button>
                </div>
              </div>

              {/* Notice Banner if 24h Window Expired */}
              {!is24HourWindowActive && (
                <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 flex items-center justify-between text-xs text-amber-900">
                  <div className="flex items-center space-x-2">
                    <Info className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>
                      <strong>Meta 24-Hour Rule:</strong> Customer has not replied within the last 24 hours. Free-form text will be rejected by Meta. Use <strong>Send Template</strong> to re-open.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleOpenTemplatesModal}
                    className="underline font-bold text-amber-800 hover:text-amber-950 ml-2 shrink-0 cursor-pointer"
                  >
                    Pick Template →
                  </button>
                </div>
              )}

              {/* Message History */}
              <div className="flex-1 overflow-y-auto p-6 space-y-3 bg-[#F5FBF7]">
                {messagesLoading ? (
                  <ChatMessagesSkeleton />
                ) : messages.length === 0 ? (
                  <div className="py-16 text-center text-xs text-[#718078]">
                    <p className="font-semibold text-[#17211D]">No messages in this conversation thread yet.</p>
                    <p className="mt-1">Send a message below or pick a template to connect with this customer.</p>
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isOut = msg.direction === 'OUTBOUND';
                    const isFailed = msg.status === 'FAILED';
                    return (
                      <div
                        key={msg.id}
                        className={`flex ${isOut ? 'justify-end' : 'justify-start'}`}
                      >
                        <div
                          className={`max-w-md lg:max-w-lg rounded-2xl px-4 py-2.5 text-xs shadow-xs ${
                            isOut
                              ? isFailed
                                ? 'bg-rose-50 text-[#17211D] rounded-tr-none border border-rose-200'
                                : 'bg-[#E8F9EF] text-[#17211D] rounded-tr-none border border-[#CBEAD7]'
                              : 'bg-white text-[#17211D] rounded-tl-none border border-[#DCEFE4]'
                          }`}
                        >
                          {/* Media caption or body */}
                          <p className="whitespace-pre-wrap leading-relaxed text-[#17211D]">{msg.content}</p>

                          {/* Error explanation if failed */}
                          {isFailed && msg.error_message && (
                            <div className="mt-1.5 pt-1.5 border-t border-rose-200 text-[10px] text-rose-700 flex items-start gap-1">
                              <AlertCircle className="w-3 h-3 text-rose-600 shrink-0 mt-0.5" />
                              <span>{msg.error_message}</span>
                            </div>
                          )}

                          {/* Timestamp & Status Icon */}
                          <div className="flex items-center justify-end space-x-1 mt-1 text-[10px] text-[#718078]">
                            <span>
                              {new Date(msg.created_at).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                            {isOut && (
                              <span>
                                {msg.status === 'READ' ? (
                                  <CheckCheck className="w-3.5 h-3.5 text-blue-500 inline" />
                                ) : msg.status === 'DELIVERED' ? (
                                  <CheckCheck className="w-3.5 h-3.5 text-[#16A765] inline" />
                                ) : msg.status === 'SENT' ? (
                                  <Check className="w-3.5 h-3.5 text-[#718078] inline" />
                                ) : msg.status === 'FAILED' ? (
                                  <AlertCircle className="w-3.5 h-3.5 text-rose-500 inline" />
                                ) : (
                                  <Clock className="w-3.5 h-3.5 text-[#718078] inline" />
                                )}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Reply Bar */}
              <form onSubmit={handleSendMessage} className="p-3.5 bg-white border-t border-[#DCEFE4] flex items-center space-x-2">
                <button
                  type="button"
                  onClick={handleOpenTemplatesModal}
                  className="p-2 text-[#16A765] hover:text-[#075E54] rounded-xl hover:bg-[#E8F9EF] transition-colors cursor-pointer"
                  title="Send Pre-Approved Meta Template"
                >
                  <FileCode className="w-4 h-4" />
                </button>

                <input
                  type="text"
                  placeholder={
                    is24HourWindowActive
                      ? 'Type a WhatsApp reply message...'
                      : 'Type message (or send template if 24h window closed)...'
                  }
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  className="flex-1 py-2 px-3.5 text-xs bg-[#F5FBF7] border border-[#DCEFE4] rounded-xl text-[#17211D] focus:outline-none focus:border-[#16A765] focus:bg-white transition-all"
                />

                <button
                  type="submit"
                  disabled={sending || !replyText.trim()}
                  className="p-2.5 bg-[#16A765] hover:bg-[#075E54] text-white rounded-xl shadow-xs transition-colors disabled:opacity-50 cursor-pointer"
                  title="Send via Meta Cloud API"
                >
                  {sending ? (
                    <span className="inline-block w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                </button>
              </form>
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center">
              <EmptyState
                title="No conversation selected"
                description="Choose a conversation from the left sidebar to start messaging your customers in real-time."
              />
            </div>
          )}
        </div>
      </div>

      {/* Quick Template Picker Modal */}
      {templateModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 animate-fade-in backdrop-blur-xs">
          <div className="bg-white rounded-3xl shadow-2xl border border-gray-100 max-w-lg w-full overflow-hidden flex flex-col max-h-[85vh]">
            <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-sm text-gray-900 flex items-center gap-1.5">
                  <FileCode className="w-4 h-4 text-emerald-600" />
                  Send Approved Meta Template
                </h3>
                <p className="text-[11px] text-gray-500 mt-0.5">
                  Sending a pre-approved template delivers even when 24h window is expired and re-opens customer chat.
                </p>
              </div>
              <button
                onClick={() => setTemplateModalOpen(false)}
                className="p-1 text-gray-400 hover:text-gray-600 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-3">
              {templatesLoading ? (
                <div className="py-8 text-center text-xs text-gray-400">Loading templates...</div>
              ) : templates.length === 0 ? (
                <div className="py-8 text-center text-xs text-gray-400">
                  <p>No approved templates found.</p>
                  <p className="mt-1">Go to Meta Templates tab to create and approve templates.</p>
                </div>
              ) : (
                templates.map((tmpl) => (
                  <div
                    key={tmpl.id}
                    className="p-4 rounded-2xl border border-gray-200 hover:border-emerald-500 hover:bg-emerald-50/30 transition-all flex items-start justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-xs text-gray-900 font-mono">{tmpl.name}</span>
                        <span className="text-[10px] uppercase font-extrabold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                          {tmpl.category || 'UTILITY'}
                        </span>
                      </div>
                      <p className="text-[11px] text-gray-600 leading-relaxed whitespace-pre-wrap line-clamp-3">
                        {tmpl.body_text || tmpl.content || 'Template message content'}
                      </p>
                      <span className="text-[10px] text-gray-400 block font-mono">
                        Lang: {tmpl.language || 'en_US'}
                      </span>
                    </div>

                    <button
                      type="button"
                      disabled={sendingTemplate}
                      onClick={() => handleSendTemplate(tmpl)}
                      className="px-3.5 py-2 bg-[#075E54] hover:bg-[#064E3B] text-white rounded-xl text-xs font-bold shrink-0 transition-colors disabled:opacity-50"
                    >
                      {sendingTemplate ? 'Sending...' : 'Send'}
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="p-4 border-t border-gray-100 bg-gray-50 flex justify-end">
              <button
                type="button"
                onClick={() => setTemplateModalOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-gray-600 hover:text-gray-900 rounded-xl"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Start New Chat Modal */}
      {newChatModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 animate-fade-in backdrop-blur-xs">
          <div className="bg-white rounded-3xl shadow-2xl border border-gray-100 max-w-md w-full overflow-hidden flex flex-col">
            <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-emerald-50 text-[#075E54] flex items-center justify-center font-bold">
                  <MessageSquare className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-gray-900">Start New WhatsApp Chat</h3>
                  <p className="text-[11px] text-gray-500">Initiate a live 1-on-1 WhatsApp chat with a contact</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setNewChatModalOpen(false)}
                className="p-1.5 text-gray-400 hover:text-gray-600 rounded-lg hover:bg-gray-100 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleStartNewChat} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
                  Customer WhatsApp Number *
                </label>
                <div className="relative">
                  <Smartphone className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
                  <input
                    type="tel"
                    required
                    value={newChatPhone}
                    onChange={(e) => setNewChatPhone(e.target.value)}
                    placeholder="e.g. 9876543210 or +91 98765 43210"
                    className="w-full pl-9 pr-3 py-2 text-xs font-semibold border border-gray-200 rounded-xl focus:outline-none focus:border-[#075E54]"
                  />
                </div>
                <p className="text-[10px] text-gray-400 mt-1">
                  Include 10 digits with optional country code (+91).
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
                  Customer Name (Optional)
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={newChatName}
                    onChange={(e) => setNewChatName(e.target.value)}
                    placeholder="e.g. Rajesh Kumar"
                    className="w-full pl-9 pr-3 py-2 text-xs font-semibold border border-gray-200 rounded-xl focus:outline-none focus:border-[#075E54]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
                  Initial Message *
                </label>
                <textarea
                  rows={3}
                  value={newChatMessage}
                  onChange={(e) => setNewChatMessage(e.target.value)}
                  placeholder="Hello! Thank you for contacting our customer service. How may we assist you today?"
                  className="w-full p-3 text-xs border border-gray-200 rounded-xl focus:outline-none focus:border-[#075E54] leading-relaxed"
                />
              </div>

              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px] leading-relaxed flex items-start gap-2">
                <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  Tip: For customers who haven't messaged you recently, sending an approved Meta Template is recommended to ensure 100% delivery.
                </span>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setNewChatModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-gray-600 hover:text-gray-900 rounded-xl"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={startingChat}
                  className="px-5 py-2 bg-[#075E54] hover:bg-[#064E3B] text-white text-xs font-bold rounded-xl shadow-sm transition-colors inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{startingChat ? 'Starting...' : 'Start Chat'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
