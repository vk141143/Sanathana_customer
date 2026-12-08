import React, { useCallback, useState, useEffect } from 'react';
import { Headphones } from 'lucide-react';
import { TextWizard } from './journey/TextWizard';
import {
  createSupportTicket,
  deleteSupportTicket,
  listSupportTickets,
  updateSupportTicket,
  type SupportTicket,
} from '../services/supportTickets';

interface Props {
  onBack: () => void;
  embedded?: boolean;
}

const gold = '#f2c377';

const STATUS_COLORS: Record<string, string> = {
  Open: 'rgba(242,195,119,0.15)',
  'In Progress': 'rgba(100,160,255,0.15)',
  Resolved: 'rgba(100,220,130,0.15)',
  Closed: 'rgba(150,150,150,0.15)',
};
const STATUS_TEXT: Record<string, string> = {
  Open: '#f2c377',
  'In Progress': '#64a0ff',
  Resolved: '#64dc82',
  Closed: '#999',
};

function fmtDate(iso: string) {
  const d = new Date(iso);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) +
    ' · ' + d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
}

export const ContactView: React.FC<Props> = ({ onBack, embedded = false }) => {
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [ticketsError, setTicketsError] = useState('');
  const [ticketActionError, setTicketActionError] = useState('');

  // Form state
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [formError, setFormError] = useState('');
  const [formSuccess, setFormSuccess] = useState(false);

  // View popup
  const [viewTicket, setViewTicket] = useState<SupportTicket | null>(null);

  // Edit state
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [deleteSaving, setDeleteSaving] = useState(false);

  const fetchTickets = useCallback(async () => {
    setLoading(true);
    try {
      setTickets(await listSupportTickets());
      setTicketsError('');
    } catch (error) {
      setTicketsError(error instanceof Error ? error.message : 'Support tickets could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchTickets();
  }, [fetchTickets]);

  // Keep viewTicket in sync with live data
  useEffect(() => {
    if (viewTicket) {
      const updated = tickets.find(t => t.id === viewTicket.id);
      if (updated) setViewTicket(updated);
    }
  }, [tickets]);

  const handleSubmit = async () => {
    if (!title.trim()) { setFormError('Please enter a title.'); return; }
    if (!description.trim()) { setFormError('Please describe your issue.'); return; }
    setFormError('');
    setSubmitting(true);
    try {
      const ticket = await createSupportTicket(title.trim(), description.trim());
      setTickets(previous => [ticket, ...previous]);
      setTicketsError('');
      setTitle('');
      setDescription('');
      setFormSuccess(true);
      setTimeout(() => setFormSuccess(false), 3000);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Support ticket could not be submitted.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (deleteSaving) return;
    setDeleteSaving(true);
    setTicketActionError('');
    try {
      await deleteSupportTicket(id);
      setTickets(previous => previous.filter(ticket => ticket.id !== id));
      setTicketsError('');
      setViewTicket(null);
    } catch (error) {
      setTicketActionError(error instanceof Error ? error.message : 'Support ticket could not be deleted.');
    } finally {
      setDeleteSaving(false);
    }
  };

  const handleEditSave = async () => {
    if (!viewTicket || editSaving) return;
    if (!editTitle.trim() || !editDesc.trim()) {
      setTicketActionError('Please enter a title and description.');
      return;
    }
    setEditSaving(true);
    setTicketActionError('');
    try {
      const updated = await updateSupportTicket(viewTicket.id, editTitle.trim(), editDesc.trim());
      setTickets(previous => previous.map(ticket => ticket.id === updated.id ? updated : ticket));
      setTicketsError('');
      setViewTicket(updated);
      setEditing(false);
    } catch (error) {
      setTicketActionError(error instanceof Error ? error.message : 'Support ticket could not be updated.');
    } finally {
      setEditSaving(false);
    }
  };

  const openView = (ticket: SupportTicket) => {
    setViewTicket(ticket);
    setEditing(false);
    setTicketActionError('');
    setEditTitle(ticket.title);
    setEditDesc(ticket.description);
  };

  const wizardText = (text: string, delay = 0) => embedded
    ? <TextWizard variant="cinematic" delay={delay} duration={0.58} text={text} />
    : text;

  return (
    <div className={embedded ? 'flex h-full min-h-0 flex-col overflow-hidden' : 'fixed inset-0 z-[70] mx-auto flex tablet-page max-w-lg flex-col overflow-hidden bg-[#0A0A0A]'}>
      {/* Header */}
      {embedded ? (
        <>
          <div className="flex shrink-0 items-center justify-between px-4 pt-4">
            <button type="button" onClick={onBack} aria-label="Back to profile" className="grid h-9 w-9 place-items-center rounded-full border border-[#e4c47d]/28 bg-[#5b391c]/35 text-[#f2ce83]">
              <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
                <path d="M12 3L6 9l6 6" stroke={gold} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </button>
            <span className="h-9 w-9" />
            <span className="h-9 w-9" aria-hidden="true" />
          </div>
          <div className="shrink-0 px-4 pb-3 pt-1 text-center">
            <span className="mx-auto grid h-12 w-12 place-items-center rounded-[13px] border border-[#efbd58]/55 bg-[rgba(39,26,15,.64)] text-[#ffcf69] shadow-[0_0_18px_rgba(242,184,76,.18)]">
              <Headphones className="h-6 w-6" strokeWidth={1.7} aria-hidden="true" />
            </span>
            <h1 className="mt-2 font-garamond text-xl font-semibold text-[#fff0cf]">{wizardText('Contact Us')}</h1>
            <p className="mt-0.5 text-[length:var(--font-meta)] text-[#f1e0c3]/75">{wizardText("We're here to help you", 0.12)}</p>
          </div>
        </>
      ) : (
        <div className="flex shrink-0 items-center gap-3 border-b border-[#f2c377]/10 px-5 pb-4 pt-12">
          <button onClick={onBack}
            aria-label="Back to profile"
            className="flex items-center justify-center rounded-full active:scale-90 transition-transform"
            style={{ width: 38, height: 38, background: 'rgba(242,195,119,0.08)', border: '1px solid rgba(242,195,119,0.2)' }}>
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
              <path d="M12 3L6 9l6 6" stroke={gold} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </button>
          <div className="flex-1">
            <h1 className="font-cinzel text-lg font-bold" style={{ color: gold }}>Contact Us</h1>
            <p className="text-xs text-[#d2c4b3]/50">Raise a support ticket</p>
          </div>
          <svg className="w-6 h-6" style={{ color: gold }} fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z"/>
          </svg>
        </div>
      )}

      <div className={`min-h-0 flex-1 overflow-y-auto space-y-6 ${embedded ? 'px-4 pb-5 pt-1' : 'px-5 py-5 pb-10'}`}>
        {/* New Ticket Form */}
        <div className="rounded-2xl p-5 space-y-4" style={{ background: 'rgba(242,195,119,0.04)', border: '1px solid rgba(242,195,119,0.12)' }}>
          <p className="font-cinzel text-sm font-bold" style={{ color: gold }}>{wizardText('New Ticket', 0.18)}</p>

          <div className="space-y-1">
            <label className="text-[length:var(--font-meta)] uppercase tracking-widest text-[#d2c4b3]/50">{wizardText('Title', 0.24)}</label>
            <input
              value={title}
              onChange={e => setTitle(e.target.value)}
              placeholder="Brief summary of your issue"
              className="w-full rounded-xl px-4 py-3 text-sm text-[#e5e2e1] placeholder-[#d2c4b3]/30 outline-none focus:ring-1"
              style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(242,195,119,0.15)', focusRingColor: gold }}
            />
          </div>

          <div className="space-y-1">
            <label className="text-[length:var(--font-meta)] uppercase tracking-widest text-[#d2c4b3]/50">{wizardText('Description', 0.3)}</label>
            <textarea
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder="Describe your issue in detail…"
              rows={4}
              className="w-full rounded-xl px-4 py-3 text-sm text-[#e5e2e1] placeholder-[#d2c4b3]/30 outline-none resize-none focus:ring-1"
              style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(242,195,119,0.15)' }}
            />
          </div>

          {formError && <p className="text-xs text-red-400">{formError}</p>}
          {formSuccess && <p className="text-xs" style={{ color: '#64dc82' }}>✓ Ticket submitted successfully!</p>}

          <button
            onClick={handleSubmit}
            disabled={submitting}
            className="w-full py-3 rounded-xl font-cinzel text-sm font-bold uppercase tracking-widest transition-opacity disabled:opacity-50"
            style={{ background: `linear-gradient(135deg, ${gold}, #b8960c)`, color: '#0A0A0A' }}
          >
            {wizardText(submitting ? 'Sending…' : 'Send Ticket', 0.36)}
          </button>
        </div>

        {/* My Tickets */}
        <div>
          <p className="font-cinzel text-sm font-bold mb-3" style={{ color: gold }}>{wizardText('My Tickets', 0.24)}</p>

          {loading && (
            <div className="flex justify-center py-8">
              <div className="w-6 h-6 rounded-full border-2 animate-spin" style={{ borderColor: `${gold}30`, borderTopColor: gold }} />
            </div>
          )}

          {!loading && tickets.length === 0 && (
            ticketsError ? (
              <div className="py-8 text-center">
                <p role="alert" className="text-xs text-red-400">{ticketsError}</p>
                <button type="button" onClick={() => void fetchTickets()} className="mt-3 text-xs text-[#f2c377] underline">
                  Retry
                </button>
              </div>
            ) : (
              <p className="text-xs text-center py-8 text-[#d2c4b3]/40">{wizardText('No tickets raised yet.', 0.32)}</p>
            )
          )}
          {!loading && tickets.length > 0 && ticketsError && (
            <p role="alert" className="mb-3 text-center text-xs text-red-400">{ticketsError}</p>
          )}

          <div className="space-y-3">
            {tickets.map((ticket, index) => (
              <div key={ticket.id} className="rounded-2xl p-4"
                style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(242,195,119,0.1)' }}>
                <div className="flex items-start justify-between gap-2 mb-2">
                  <p className="text-sm font-medium text-[#e5e2e1] leading-tight flex-1">{wizardText(ticket.title, Math.min(0.3 + index * 0.06, 0.55))}</p>
                  <span className="shrink-0 text-[length:var(--font-meta)] px-2 py-0.5 rounded-full font-bold uppercase tracking-widest"
                    style={{ background: STATUS_COLORS[ticket.status], color: STATUS_TEXT[ticket.status] }}>
                    {ticket.status}
                  </span>
                </div>
                <p className="text-xs text-[#d2c4b3]/50 line-clamp-2 mb-3">{wizardText(ticket.description, Math.min(0.36 + index * 0.06, 0.6))}</p>
                <div className="flex items-center justify-between">
                  <span className="text-[length:var(--font-meta)] text-[#d2c4b3]/35">{fmtDate(ticket.created_at)}</span>
                  <button onClick={() => openView(ticket)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[length:var(--font-meta)] font-bold uppercase tracking-widest transition-opacity active:opacity-70"
                    style={{ background: 'rgba(242,195,119,0.1)', color: gold, border: '1px solid rgba(242,195,119,0.2)' }}>
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>
                    </svg>
                    View
                  </button>
                </div>
                {ticket.admin_reply && (
                  <div className="mt-2 px-3 py-2 rounded-xl text-xs text-[#64dc82]"
                    style={{ background: 'rgba(100,220,130,0.06)', border: '1px solid rgba(100,220,130,0.15)' }}>
                    💬 Admin replied — tap View to read
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* View / Edit Popup */}
      {viewTicket && (
        <div className="fixed inset-0 z-[80] flex items-end justify-center" style={{ background: 'rgba(0,0,0,0.7)', backdropFilter: 'blur(6px)' }}
          onClick={e => { if (e.target === e.currentTarget) { setViewTicket(null); setEditing(false); } }}>
          <div className="w-full max-w-lg rounded-t-3xl overflow-hidden flex flex-col max-h-[85vh]"
            style={{ background: '#111318', border: '1px solid rgba(242,195,119,0.15)', borderBottom: 'none' }}>

            {/* Popup header */}
            <div className="flex items-center justify-between px-5 pt-5 pb-3 shrink-0 border-b border-[#f2c377]/10">
              <p className="font-cinzel text-sm font-bold" style={{ color: gold }}>Ticket Details</p>
              <div className="flex items-center gap-2">
                {/* Edit toggle — only for Open tickets */}
                {viewTicket.status === 'Open' && !editing && (
                  <button onClick={() => setEditing(true)}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-[length:var(--font-meta)] font-bold uppercase tracking-widest"
                    style={{ background: 'rgba(242,195,119,0.1)', color: gold, border: '1px solid rgba(242,195,119,0.2)' }}>
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/>
                    </svg>
                    Edit
                  </button>
                )}
                {/* Delete */}
                {viewTicket.status === 'Open' && (
                  <button onClick={() => void handleDelete(viewTicket.id)} disabled={deleteSaving}
                    aria-label="Delete support ticket"
                    className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-[length:var(--font-meta)] font-bold uppercase tracking-widest"
                    style={{ background: 'rgba(255,100,100,0.1)', color: '#ff6464', border: '1px solid rgba(255,100,100,0.2)', opacity: deleteSaving ? 0.55 : 1 }}>
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/><path d="M10 11v6m4-6v6"/><path d="M9 6V4h6v2"/>
                    </svg>
                    Delete
                  </button>
                )}
                <button onClick={() => { setViewTicket(null); setEditing(false); }}
                  className="w-8 h-8 flex items-center justify-center rounded-full"
                  style={{ background: 'rgba(255,255,255,0.06)' }}>
                  <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                    <path d="M1 1l12 12M13 1L1 13" stroke="#d2c4b3" strokeWidth="2" strokeLinecap="round"/>
                  </svg>
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              {/* Status badge */}
              <div className="flex items-center gap-2">
                <span className="text-[length:var(--font-meta)] px-2.5 py-1 rounded-full font-bold uppercase tracking-widest"
                  style={{ background: STATUS_COLORS[viewTicket.status], color: STATUS_TEXT[viewTicket.status] }}>
                  {viewTicket.status}
                </span>
              </div>

              {/* Customer details */}
              <div className="rounded-xl px-4 py-3 space-y-1" style={{ background: 'rgba(242,195,119,0.04)', border: '1px solid rgba(242,195,119,0.1)' }}>
                <p className="text-[length:var(--font-meta)] uppercase tracking-widest text-[#d2c4b3]/40 mb-2">Raised By</p>
                <p className="text-sm text-[#e5e2e1]">{viewTicket.user_name}</p>
                <p className="text-xs text-[#d2c4b3]/50">{viewTicket.user_email}</p>
                <p className="text-[length:var(--font-meta)] text-[#d2c4b3]/35 mt-1">{fmtDate(viewTicket.created_at)}</p>
              </div>

              {/* Title & Description — editable or read-only */}
              {editing ? (
                <div className="space-y-3">
                  <div className="space-y-1">
                    <label className="text-[length:var(--font-meta)] uppercase tracking-widest text-[#d2c4b3]/50">Title</label>
                    <input value={editTitle} onChange={e => setEditTitle(e.target.value)}
                      className="w-full rounded-xl px-4 py-3 text-sm text-[#e5e2e1] outline-none"
                      style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(242,195,119,0.2)' }} />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[length:var(--font-meta)] uppercase tracking-widest text-[#d2c4b3]/50">Description</label>
                    <textarea value={editDesc} onChange={e => setEditDesc(e.target.value)} rows={4}
                      className="w-full rounded-xl px-4 py-3 text-sm text-[#e5e2e1] outline-none resize-none"
                      style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(242,195,119,0.2)' }} />
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => setEditing(false)}
                      className="flex-1 py-2.5 rounded-xl text-sm font-bold"
                      style={{ background: 'rgba(255,255,255,0.06)', color: '#d2c4b3' }}>
                      Cancel
                    </button>
                    <button onClick={handleEditSave} disabled={editSaving}
                      className="flex-1 py-2.5 rounded-xl text-sm font-bold disabled:opacity-50"
                      style={{ background: `linear-gradient(135deg, ${gold}, #b8960c)`, color: '#0A0A0A' }}>
                      {editSaving ? 'Saving…' : 'Save Changes'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <p className="text-[length:var(--font-meta)] uppercase tracking-widest text-[#d2c4b3]/40 mb-1">Title</p>
                    <p className="text-sm font-medium text-[#e5e2e1]">{viewTicket.title}</p>
                  </div>
                  <div>
                    <p className="text-[length:var(--font-meta)] uppercase tracking-widest text-[#d2c4b3]/40 mb-1">Description</p>
                    <p className="text-sm text-[#d2c4b3]/80 leading-relaxed">{viewTicket.description}</p>
                  </div>
                </div>
              )}

              {ticketActionError && <p role="alert" className="text-xs text-red-400">{ticketActionError}</p>}

              {/* Admin Reply */}
              {viewTicket.admin_reply && (
                <div className="rounded-xl px-4 py-3 space-y-1" style={{ background: 'rgba(100,220,130,0.06)', border: '1px solid rgba(100,220,130,0.2)' }}>
                  <p className="text-[length:var(--font-meta)] uppercase tracking-widest mb-2" style={{ color: '#64dc82' }}>Admin Response</p>
                  <p className="text-sm text-[#e5e2e1] leading-relaxed">{viewTicket.admin_reply}</p>
                  <p className="text-[length:var(--font-meta)] text-[#d2c4b3]/35 mt-1">Updated {fmtDate(viewTicket.updated_at)}</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
