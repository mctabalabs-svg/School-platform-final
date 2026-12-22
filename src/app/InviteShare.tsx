import { useState } from 'react';
import { Check, Copy, Mail, MessageCircle, MessageSquareText } from 'lucide-react';
import { Badge, cx } from '../ui';

export interface Delivery {
  email: 'sent' | 'queued' | 'failed' | 'skipped';
  sms: 'sent' | 'queued' | 'failed' | 'skipped';
}

export interface Invitation {
  name: string;
  email?: string | null;
  phone?: string | null;
  role?: string;
  link: string;
  expires_at?: string;
  delivery: Delivery;
  share_text?: string;
}

const waNumber = (phone?: string | null) => (phone ? phone.replace(/[^\d]/g, '') : '');

function DeliveryBadges({ delivery, email, phone }: { delivery: Delivery; email?: string | null; phone?: string | null }) {
  const label = (channel: 'Email' | 'SMS', state: Delivery['email'], to?: string | null) => {
    if (state === 'skipped' || !to) return null;
    const tone = state === 'sent' ? 'green' : state === 'failed' ? 'red' : 'neutral';
    const text = state === 'sent' ? `${channel} sent` : state === 'failed' ? `${channel} failed` : `${channel} not sent`;
    return (
      <Badge tone={tone as any} key={channel}>
        {state === 'sent' && <Check className="h-3 w-3" />} {text}
      </Badge>
    );
  };
  return (
    <div className="flex flex-wrap gap-1.5">
      {label('Email', delivery.email, email)}
      {label('SMS', delivery.sms, phone)}
    </div>
  );
}

/** Whether the person was reached automatically by at least one channel. */
export const wasDelivered = (d?: Delivery) => Boolean(d && (d.email === 'sent' || d.sms === 'sent'));

/** Invitation link with delivery status and one-tap sharing (WhatsApp, SMS, email, copy). */
export function InviteShare({ invitation, compact = false }: { invitation: Invitation; compact?: boolean }) {
  const [copied, setCopied] = useState(false);
  const text = invitation.share_text || `Set up your account: ${invitation.link}`;
  const message = encodeURIComponent(text);
  const copy = () => {
    void navigator.clipboard?.writeText(invitation.link);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };
  const delivered = wasDelivered(invitation.delivery);

  return (
    <div className={cx('rounded-xl border p-3', delivered ? 'border-brand-200 bg-brand-50/50' : 'border-gold-200 bg-gold-50/60')}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-ink">{invitation.name}</p>
          <p className="truncate text-xs text-muted">{[invitation.email, invitation.phone].filter(Boolean).join(' · ')}</p>
        </div>
        <DeliveryBadges delivery={invitation.delivery} email={invitation.email} phone={invitation.phone} />
      </div>
      {!compact && !delivered && (
        <p className="mt-2 text-xs text-gold-600">Email and SMS delivery aren’t connected yet. Share the link below directly — WhatsApp works best.</p>
      )}
      <div className="mt-2.5 flex items-center gap-2 rounded-lg border border-line bg-white px-2.5 py-1.5">
        <code className="min-w-0 flex-1 truncate text-xs text-muted">{invitation.link}</code>
        <button type="button" onClick={copy} className="flex shrink-0 items-center gap-1 text-xs font-semibold text-brand-700 hover:underline" aria-label="Copy invitation link">
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />} {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <div className="mt-2.5 flex flex-wrap gap-2">
        <a
          href={`https://wa.me/${waNumber(invitation.phone)}?text=${message}`}
          target="_blank"
          rel="noreferrer noopener"
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#1f8f4e] px-3 text-xs font-semibold text-white hover:bg-[#187a42]"
        >
          <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
        </a>
        {invitation.phone && (
          <a href={`sms:${invitation.phone}?body=${message}`} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-white px-3 text-xs font-semibold text-ink hover:border-brand-300">
            <MessageSquareText className="h-3.5 w-3.5" /> SMS
          </a>
        )}
        {invitation.email && (
          <a
            href={`mailto:${invitation.email}?subject=${encodeURIComponent('Your account invitation')}&body=${message}`}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-white px-3 text-xs font-semibold text-ink hover:border-brand-300"
          >
            <Mail className="h-3.5 w-3.5" /> Email
          </a>
        )}
        {invitation.expires_at && <span className="self-center text-[11px] text-muted">Expires {new Date(invitation.expires_at).toLocaleDateString('en-KE', { day: 'numeric', month: 'short' })}</span>}
      </div>
    </div>
  );
}

/** Summary used after enrolling a learner: who was invited or notified. */
export function GuardianNotices({ notices }: { notices: any[] }) {
  if (!notices?.length) return null;
  return (
    <div className="space-y-2">
      {notices.map((n, i) =>
        n.kind === 'invited' ? (
          <InviteShare key={i} invitation={n} compact />
        ) : n.kind === 'notified' ? (
          <div key={i} className="rounded-xl border border-brand-200 bg-brand-50/50 p-3 text-sm">
            <strong>{n.name}</strong> already uses the parent portal — the new learner now appears in their account.
          </div>
        ) : (
          <div key={i} className="rounded-xl border border-line bg-paper p-3 text-sm text-muted">
            <strong className="text-ink">{n.name}</strong> wasn’t invited: {n.reason}.
          </div>
        )
      )}
    </div>
  );
}

