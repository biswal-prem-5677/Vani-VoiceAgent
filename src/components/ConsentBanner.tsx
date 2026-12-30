import React, { useMemo, useState } from 'react';
import { ShieldCheck, Check, X } from 'lucide-react';
import type { SupportedLanguage } from '../types';
import { CONSENT_TEXT, defaultConsentLanguage } from '../utils/consentText';

export interface ConsentChoice {
  decided: boolean;
  consented: boolean;
  retentionDays: 0 | 7 | 30 | 90;
}

interface ConsentBannerProps {
  authToken: string | null;
  tenantId: string;
  onConsentUpdated?: (choice: ConsentChoice) => void;
}

const NOTICE_LANGUAGES: SupportedLanguage[] = ['en', 'hi', 'or', 'bn', 'hinglish'];

/** Renders the body paragraph, turning `{delete}` and `{ephemeral}` into bold phrases. */
function renderBody(body: string, deleteLabel: string, ephemeralLabel: string): React.ReactNode[] {
  return body.split(/(\{delete\}|\{ephemeral\})/).map((part, index) => {
    if (part === '{delete}') return <strong key={index}>{deleteLabel}</strong>;
    if (part === '{ephemeral}') return <strong key={index}>{ephemeralLabel}</strong>;
    return <React.Fragment key={index}>{part}</React.Fragment>;
  });
}

export const ConsentBanner: React.FC<ConsentBannerProps> = ({
  authToken,
  tenantId,
  onConsentUpdated,
}) => {
  const [retentionDays, setRetentionDays] = useState<0 | 7 | 30 | 90>(30);
  const [dismissed, setDismissed] = useState<boolean>(false);
  // Start in the browser's language, but let the caller read the notice in any supported language before deciding.
  const [noticeLanguage, setNoticeLanguage] = useState<SupportedLanguage>(() =>
    defaultConsentLanguage(typeof navigator !== 'undefined' ? navigator.language : undefined)
  );
  const text = useMemo(() => CONSENT_TEXT[noticeLanguage], [noticeLanguage]);

  const submitChoice = async (consented: boolean, days: 0 | 7 | 30 | 90) => {
    setDismissed(true);
    onConsentUpdated?.({ decided: true, consented, retentionDays: days });

    if (!authToken) return;

    fetch('/api/consent', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({
        consented,
        retentionDays: consented ? days : 0,
        tenantId,
        noticeLanguage,
      }),
    }).catch(() => {});
  };

  if (dismissed) return null;

  return (
    <div
      role="region"
      aria-label={text.regionLabel}
      lang={noticeLanguage === 'hinglish' ? 'en-IN' : noticeLanguage}
      className="bg-indigo-950/40 border border-indigo-500/30 rounded-2xl p-4 shadow-xl flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs"
    >
      <div className="flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-indigo-400 shrink-0 mt-0.5" />
        <div className="space-y-1 text-slate-300">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Notice language">
            {NOTICE_LANGUAGES.map(code => (
              <button
                key={code}
                type="button"
                onClick={() => setNoticeLanguage(code)}
                aria-pressed={noticeLanguage === code}
                className={`px-2 py-0.5 rounded-full border text-[11px] cursor-pointer transition-colors ${
                  noticeLanguage === code
                    ? 'bg-indigo-600 border-indigo-400 text-white'
                    : 'bg-black/30 border-white/[0.12] text-slate-400 hover:text-white'
                }`}
              >
                {CONSENT_TEXT[code].languageName}
              </button>
            ))}
          </div>
          <span className="font-bold text-white block">{text.title}</span>
          <p className="text-slate-400 leading-relaxed max-w-3xl">
            {renderBody(text.body, text.deleteOnEnd, text.ephemeralOnly)}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5 shrink-0">
        <select
          value={retentionDays}
          onChange={e => setRetentionDays(Number(e.target.value) as 0 | 7 | 30 | 90)}
          aria-label={text.retentionLabel}
          className="bg-black/50 border border-white/[0.1] rounded-xl px-2.5 py-1.5 text-xs text-slate-300 focus:outline-none"
        >
          <option value={7}>{text.retain7}</option>
          <option value={30}>{text.retain30}</option>
          <option value={90}>{text.retain90}</option>
          <option value={0}>{text.retain0}</option>
        </select>

        <button
          onClick={() => submitChoice(false, 0)}
          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold transition-all cursor-pointer text-xs"
        >
          <X className="w-3.5 h-3.5" />
          <span>{text.decline}</span>
        </button>

        <button
          onClick={() => submitChoice(true, retentionDays)}
          className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold transition-all shadow-md cursor-pointer text-xs"
        >
          <Check className="w-3.5 h-3.5" />
          <span>{text.accept}</span>
        </button>
      </div>
    </div>
  );
};
