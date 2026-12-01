import React, { useState } from 'react';
import { Edit3, Check, Clock, AlertCircle, CheckCircle2, KeyRound } from 'lucide-react';

interface VerifiedDisplayNameFieldProps {
  businessName: string;
  loading: boolean;
  canEdit: boolean;
  nameStatus: string;
  newDisplayName: string;
  newNameStatus: string;
  nameStatusMsg: string;
  onSaveName: (newName: string) => Promise<void>;
  onRegisterWithPin: (pin: string) => Promise<void>;
}

export const VerifiedDisplayNameField: React.FC<VerifiedDisplayNameFieldProps> = ({
  businessName,
  loading,
  canEdit,
  nameStatus,
  newDisplayName,
  newNameStatus,
  nameStatusMsg,
  onSaveName,
  onRegisterWithPin,
}) => {
  const [isEditingName, setIsEditingName] = useState(false);
  const [tempName, setTempName] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [pin, setPin] = useState('');
  const [registering, setRegistering] = useState(false);

  const isPendingReview = nameStatus === 'PENDING_REVIEW' || newNameStatus === 'PENDING_REVIEW';
  const isApprovedAwaitingRegister =
    Boolean(newDisplayName) && newNameStatus === 'APPROVED' && newDisplayName !== businessName;
  const isDeclined = nameStatus === 'DECLINED' || newNameStatus === 'DECLINED';

  const handleSave = async () => {
    const trimmed = tempName.trim();
    if (!trimmed) return;
    setSavingName(true);
    try {
      await onSaveName(trimmed);
      setIsEditingName(false);
    } finally {
      setSavingName(false);
    }
  };

  const handleActivate = async () => {
    const cleanPin = pin.replace(/\D/g, '').slice(0, 6);
    if (cleanPin.length !== 6) return;
    setRegistering(true);
    try {
      await onRegisterWithPin(cleanPin);
      setPin('');
    } finally {
      setRegistering(false);
    }
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <label className="font-semibold text-gray-700 block">Verified Business Name</label>
        {!isEditingName ? (
          isPendingReview ? (
            <span
              className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 bg-amber-50 px-2.5 py-0.5 rounded-lg border border-amber-200"
              title="Name verification is in progress on Meta. Next edit can be made once Meta completes review."
            >
              <Clock className="w-3 h-3 text-amber-600 animate-pulse" />
              <span>In Review on Meta</span>
            </span>
          ) : (
            <button
              type="button"
              disabled={loading || !canEdit}
              onClick={() => {
                setTempName(newDisplayName || businessName);
                setIsEditingName(true);
              }}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 hover:text-emerald-800 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 px-2.5 py-0.5 rounded-lg border border-emerald-200 transition-colors"
            >
              <Edit3 className="w-3 h-3 text-emerald-600" />
              <span>Edit Name</span>
            </button>
          )
        ) : (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleSave}
              disabled={savingName}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-white bg-emerald-600 hover:bg-emerald-700 px-2.5 py-0.5 rounded-lg transition-colors"
            >
              <Check className="w-3 h-3" />
              <span>{savingName ? 'Saving...' : 'Save'}</span>
            </button>
            <button
              type="button"
              onClick={() => setIsEditingName(false)}
              className="text-[11px] font-semibold text-gray-500 hover:text-gray-700 px-1.5 py-0.5"
            >
              Cancel
            </button>
          </div>
        )}
      </div>

      <div className="relative">
        <input
          type="text"
          value={isEditingName ? tempName : businessName}
          onChange={(e) => setTempName(e.target.value)}
          disabled={!isEditingName}
          placeholder="Enter Verified Business Name"
          className={`w-full px-3.5 py-2 rounded-xl text-xs font-semibold transition-all ${
            isEditingName
              ? 'bg-white border-2 border-emerald-500 text-gray-900 focus:outline-none shadow-xs'
              : 'bg-gray-50 border border-gray-200 text-gray-700 cursor-not-allowed'
          }`}
        />
        {!isEditingName && (
          <div className="absolute right-3 top-2.5">
            {isPendingReview ? (
              <span title="Under Review by Meta">
                <Clock className="w-4 h-4 text-amber-500 animate-pulse" />
              </span>
            ) : isDeclined ? (
              <span title="Declined by Meta">
                <AlertCircle className="w-4 h-4 text-rose-500" />
              </span>
            ) : (
              <span title="Verified on WhatsApp">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              </span>
            )}
          </div>
        )}
      </div>

      <div className="mt-2 space-y-2">
        {isApprovedAwaitingRegister && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2">
            <div className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div className="text-[11px] text-emerald-950">
                <span className="font-bold">New name approved by Meta: &ldquo;{newDisplayName}&rdquo;</span>
                <p className="text-emerald-800 mt-0.5 leading-relaxed">
                  Enter your 6-digit Two-Step Verification PIN to register your number and activate it live on WhatsApp.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <KeyRound className="w-3.5 h-3.5 text-emerald-700 absolute left-2.5 top-2" />
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="6-digit Meta PIN"
                  className="w-full pl-8 pr-2.5 py-1.5 text-xs font-mono bg-white border border-emerald-300 rounded-lg focus:outline-none focus:border-emerald-600"
                />
              </div>
              <button
                type="button"
                onClick={handleActivate}
                disabled={registering || pin.length !== 6}
                className="px-3 py-1.5 bg-[#075E54] hover:bg-[#064E3B] disabled:opacity-50 text-white text-[11px] font-bold rounded-lg transition-colors shrink-0"
              >
                {registering ? 'Activating...' : 'Activate Name'}
              </button>
            </div>
          </div>
        )}

        {isPendingReview ? (
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
            <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            <span>
              {nameStatusMsg ||
                (newDisplayName && newNameStatus === 'PENDING_REVIEW'
                  ? `New name "${newDisplayName}" is In Review by Meta (24–48 hrs)`
                  : 'Approval Pending — Under Review by Meta (24–48 hrs)')}
            </span>
          </div>
        ) : isDeclined ? (
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[10px] font-bold bg-rose-50 text-rose-800 border border-rose-200">
            <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
            <span>Declined by Meta (Name must match business website/branding)</span>
          </div>
        ) : !isApprovedAwaitingRegister ? (
          <div className="inline-flex items-center gap-1.5 text-[10px] text-emerald-700 font-semibold">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>Verified &amp; Active on Meta WhatsApp Cloud API</span>
          </div>
        ) : null}
      </div>
    </div>
  );
};
