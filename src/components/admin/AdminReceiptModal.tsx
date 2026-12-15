import React, { useEffect, useState } from 'react';
import type { Order, PaymentRequest } from '../../types/index.ts';
import {
  Check,
  Clock,
  X,
  Download,
  Copy,
  AlertCircle,
  ShieldCheck,
  Receipt
} from 'lucide-react';

export type ReceiptModalData =
  | { type: 'deposit'; payment: PaymentRequest }
  | { type: 'order'; order: Order };

interface AdminReceiptModalProps {
  receipt: ReceiptModalData | null;
  onClose: () => void;
}

interface ReceiptRow {
  label: string;
  value: string;
  mono?: boolean;
  emphasis?: boolean;
}

interface ReceiptModel {
  brandAccent: string;
  brandAccentSoft: string;
  brandAccentText: string;
  headerBadge: string;
  statusTitle: string;
  statusTone: 'success' | 'pending' | 'danger';
  amountLabel: string;
  amountValue: string;
  dateFormatted: string;
  referenceCode: string;
  filePrefix: string;
  rows: ReceiptRow[];
  footerNote?: string;
}

function formatPktDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return d.toLocaleString('en-PK', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });
  } catch {
    return d.toLocaleString();
  }
}

function formatPkr(amount: number): string {
  const num = Number(amount) || 0;
  return `Rs. ${num.toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function buildReceiptModel(receipt: ReceiptModalData): ReceiptModel {
  if (receipt.type === 'deposit') {
    const p = receipt.payment;
    const methodLower = (p.method || '').toLowerCase();
    const isJazzCash = methodLower.includes('jazz');
    const isBank = methodLower.includes('bank') || methodLower.includes('raast');

    const statusLower = (p.status || '').toLowerCase();
    const statusTone: 'success' | 'pending' | 'danger' =
      statusLower === 'approved' ? 'success' : statusLower === 'rejected' ? 'danger' : 'pending';

    const statusTitle =
      statusLower === 'approved'
        ? 'Deposit Approved'
        : statusLower === 'rejected'
        ? 'Deposit Rejected'
        : 'Deposit Pending Verification';

    const brandAccent = isJazzCash ? '#C8102E' : isBank ? '#0284C7' : '#00A859';
    const brandAccentSoft = isJazzCash ? '#FEF2F2' : isBank ? '#F0F9FF' : '#ECFDF5';
    const brandAccentText = isJazzCash ? '#991B1B' : isBank ? '#0369A1' : '#047857';

    const clientContact = p.sender_account || p.phone || p.email || '—';

    const rows: ReceiptRow[] = [
      { label: 'Transaction ID (TID)', value: p.trx_id || '—', mono: true, emphasis: true },
      { label: 'Receipt No.', value: `DEP-${p.id}`, mono: true },
      { label: 'Payment Method', value: p.method || 'Easypaisa' },
      { label: 'Status', value: p.status ? p.status.charAt(0).toUpperCase() + p.status.slice(1) : 'Pending' },
      { label: 'Client Name', value: p.username || 'Client' },
      { label: 'Sender Account', value: clientContact, mono: true },
      { label: 'Receiver Account', value: 'Muhammad Zahid Nawaz' },
      { label: 'Receiver Number', value: '03417208670', mono: true },
      { label: 'Fee / Charges', value: 'Rs. 0.00', mono: true },
      { label: 'Total Amount', value: formatPkr(p.amount), mono: true, emphasis: true }
    ];

    if (p.processed_at) {
      rows.splice(8, 0, { label: 'Processed At', value: formatPktDate(p.processed_at) });
    }

    return {
      brandAccent,
      brandAccentSoft,
      brandAccentText,
      headerBadge: `${p.method || 'Deposit'} · PakServices`,
      statusTitle,
      statusTone,
      amountLabel: statusLower === 'approved' ? 'Amount Credited' : 'Deposit Amount',
      amountValue: formatPkr(p.amount),
      dateFormatted: formatPktDate(p.processed_at || p.created_at),
      referenceCode: p.trx_id || `DEP-${p.id}`,
      filePrefix: `PakServices_Deposit_${(p.trx_id || p.id).toString().replace(/[^a-zA-Z0-9_-]/g, '')}`,
      rows,
      footerNote: p.admin_notes || undefined
    };
  }

  const o = receipt.order;
  const statusLower = (o.status || '').toLowerCase();
  const statusTone: 'success' | 'pending' | 'danger' =
    statusLower === 'completed'
      ? 'success'
      : statusLower === 'canceled'
      ? 'danger'
      : 'pending';

  const statusTitle =
    statusLower === 'completed'
      ? 'Order Completed'
      : statusLower === 'canceled'
      ? 'Order Canceled'
      : statusLower === 'partial'
      ? 'Order Partially Completed'
      : statusLower === 'in progress' || statusLower === 'processing'
      ? 'Order In Progress'
      : 'Order Pending';

  const brandAccent = statusTone === 'success' ? '#00A859' : statusTone === 'danger' ? '#DC2626' : '#0284C7';
  const brandAccentSoft = statusTone === 'success' ? '#ECFDF5' : statusTone === 'danger' ? '#FEF2F2' : '#F0F9FF';
  const brandAccentText = statusTone === 'success' ? '#047857' : statusTone === 'danger' ? '#991B1B' : '#0369A1';

  const clientContact = o.phone || o.email || '';

  const rows: ReceiptRow[] = [
    { label: 'Order ID', value: `#${o.id}`, mono: true, emphasis: true },
    { label: 'Order Status', value: o.status || 'Pending' },
    { label: 'Client Name', value: o.username || 'Client' },
    ...(clientContact ? [{ label: 'Client Contact', value: clientContact, mono: true }] : []),
    { label: 'Category', value: o.category_name || 'General' },
    { label: 'Service', value: o.service_name || `Service #${o.service_id}` },
    { label: 'Target / Link', value: o.link || '—', mono: true },
    ...(o.delivery_contact ? [{ label: 'Delivery Contact', value: o.delivery_contact, mono: true }] : []),
    { label: 'Quantity', value: (o.quantity ?? 0).toLocaleString('en-PK'), mono: true },
    { label: 'Start / Remains', value: `${o.start_count ?? 0} / ${o.remains ?? 0}`, mono: true },
    { label: 'Total Paid', value: formatPkr(o.charge), mono: true, emphasis: true }
  ];

  return {
    brandAccent,
    brandAccentSoft,
    brandAccentText,
    headerBadge: 'Order Receipt · PakServices',
    statusTitle,
    statusTone,
    amountLabel: 'Order Charge',
    amountValue: formatPkr(o.charge),
    dateFormatted: formatPktDate(o.updated_at || o.created_at),
    referenceCode: `ORD-${o.id}`,
    filePrefix: `PakServices_Order_${o.id}`,
    rows
  };
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  if (!text) return ['—'];
  const words = text.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      // Break long uninterrupted tokens (like URLs)
      if (ctx.measureText(word).width > maxWidth) {
        let chunk = '';
        for (const ch of word) {
          if (ctx.measureText(chunk + ch).width <= maxWidth) {
            chunk += ch;
          } else {
            if (chunk) lines.push(chunk);
            chunk = ch;
          }
        }
        current = chunk;
      } else {
        current = word;
      }
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : ['—'];
}

function downloadReceiptAsPng(model: ReceiptModel): void {
  const scale = 2;
  const width = 460;
  const padX = 28;
  const contentWidth = width - padX * 2;
  const valueMaxWidth = 235;

  // Measure dynamic row heights using temporary canvas
  const measureCanvas = document.createElement('canvas');
  const mctx = measureCanvas.getContext('2d');
  if (!mctx) return;

  const measuredRows = model.rows.map((row) => {
    mctx.font = `${row.emphasis ? '700' : '600'} 13px ${row.mono ? 'monospace' : 'system-ui, -apple-system, sans-serif'}`;
    const lines = wrapCanvasText(mctx, row.value, valueMaxWidth);
    const rowHeight = Math.max(34, lines.length * 18 + 16);
    return { row, lines, rowHeight };
  });

  let noteLines: string[] = [];
  if (model.footerNote) {
    mctx.font = '500 12px system-ui, -apple-system, sans-serif';
    noteLines = wrapCanvasText(mctx, model.footerNote, contentWidth - 24);
  }

  const headerHeight = 228;
  const rowsHeight = measuredRows.reduce((sum, r) => sum + r.rowHeight, 0);
  const noteHeight = noteLines.length > 0 ? noteLines.length * 17 + 34 : 0;
  const footerHeight = 96;
  const totalHeight = headerHeight + rowsHeight + noteHeight + footerHeight + 28;

  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = totalHeight * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.scale(scale, scale);

  // Outer clean canvas backdrop
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, totalHeight);

  // Top brand accent strip
  ctx.fillStyle = model.brandAccent;
  ctx.fillRect(0, 0, width, 8);

  // Brand top row
  ctx.fillStyle = '#0F172A';
  ctx.font = '800 18px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('PakServices', width / 2, 42);

  ctx.fillStyle = '#64748B';
  ctx.font = '600 11px system-ui, -apple-system, sans-serif';
  ctx.fillText(model.headerBadge, width / 2, 60);

  // Status icon circle
  const cx = width / 2;
  const cy = 98;
  ctx.beginPath();
  ctx.arc(cx, cy, 22, 0, Math.PI * 2);
  ctx.fillStyle = model.brandAccentSoft;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = model.brandAccent;
  ctx.stroke();

  // Status glyph inside circle
  ctx.strokeStyle = model.brandAccent;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  if (model.statusTone === 'success') {
    ctx.moveTo(cx - 8, cy + 1);
    ctx.lineTo(cx - 2, cy + 7);
    ctx.lineTo(cx + 9, cy - 6);
  } else if (model.statusTone === 'danger') {
    ctx.moveTo(cx - 7, cy - 7);
    ctx.lineTo(cx + 7, cy + 7);
    ctx.moveTo(cx + 7, cy - 7);
    ctx.lineTo(cx - 7, cy + 7);
  } else {
    ctx.moveTo(cx, cy - 8);
    ctx.lineTo(cx, cy + 1);
    ctx.lineTo(cx + 6, cy + 4);
  }
  ctx.stroke();

  // Status title + timestamp
  ctx.fillStyle = model.brandAccentText;
  ctx.font = '700 16px system-ui, -apple-system, sans-serif';
  ctx.fillText(model.statusTitle, width / 2, 144);

  ctx.fillStyle = '#64748B';
  ctx.font = '500 11.5px system-ui, -apple-system, sans-serif';
  ctx.fillText(model.dateFormatted, width / 2, 163);

  // Big Amount
  ctx.fillStyle = '#0F172A';
  ctx.font = '800 28px monospace';
  ctx.fillText(model.amountValue, width / 2, 200);

  ctx.fillStyle = '#64748B';
  ctx.font = '600 11px system-ui, -apple-system, sans-serif';
  ctx.fillText(model.amountLabel, width / 2, 217);

  // Perforated dashed divider
  let y = headerHeight;
  ctx.save();
  ctx.setLineDash([6, 5]);
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(padX, y);
  ctx.lineTo(width - padX, y);
  ctx.stroke();
  ctx.restore();

  // Side notch semicircles
  ctx.fillStyle = '#E2E8F0';
  ctx.beginPath();
  ctx.arc(0, y, 10, -Math.PI / 2, Math.PI / 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(width, y, 10, Math.PI / 2, (Math.PI * 3) / 2);
  ctx.fill();

  y += 14;

  // Detail rows
  measuredRows.forEach(({ row, lines, rowHeight }, idx) => {
    if (idx > 0) {
      ctx.strokeStyle = '#F1F5F9';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padX, y);
      ctx.lineTo(width - padX, y);
      ctx.stroke();
    }

    ctx.textAlign = 'left';
    ctx.fillStyle = '#64748B';
    ctx.font = '500 12.5px system-ui, -apple-system, sans-serif';
    ctx.fillText(row.label, padX, y + 21);

    ctx.textAlign = 'right';
    ctx.fillStyle = row.emphasis ? '#0F172A' : '#1E293B';
    ctx.font = `${row.emphasis ? '700' : '600'} 13px ${row.mono ? 'monospace' : 'system-ui, -apple-system, sans-serif'}`;
    lines.forEach((line, lineIdx) => {
      ctx.fillText(line, width - padX, y + 21 + lineIdx * 18);
    });

    y += rowHeight;
  });

  // Optional admin note box
  if (noteLines.length > 0) {
    y += 10;
    const boxH = noteLines.length * 17 + 20;
    ctx.fillStyle = '#F8FAFC';
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1;
    ctx.fillRect(padX, y, contentWidth, boxH);
    ctx.strokeRect(padX, y, contentWidth, boxH);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#475569';
    ctx.font = '500 11.5px system-ui, -apple-system, sans-serif';
    noteLines.forEach((line, idx) => {
      ctx.fillText(line, padX + 12, y + 18 + idx * 17);
    });
    y += boxH + 8;
  }

  // Footer perforation
  y += 12;
  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padX, y);
  ctx.lineTo(width - padX, y);
  ctx.stroke();
  ctx.restore();

  // Official footer text
  ctx.textAlign = 'center';
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 12px system-ui, -apple-system, sans-serif';
  ctx.fillText('Verified Official Digital Receipt · PakServices', width / 2, y + 26);

  ctx.fillStyle = '#475569';
  ctx.font = '600 11.5px monospace';
  ctx.fillText('Muhammad Zahid Nawaz · 03417208670', width / 2, y + 45);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '500 10.5px system-ui, -apple-system, sans-serif';
  ctx.fillText('Computer generated receipt — valid without signature', width / 2, y + 66);

  // Trigger download
  const link = document.createElement('a');
  link.download = `${model.filePrefix}.png`;
  link.href = canvas.toDataURL('image/png');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export const AdminReceiptModal: React.FC<AdminReceiptModalProps> = ({ receipt, onClose }) => {
  const [copiedText, setCopiedText] = useState(false);
  const [downloaded, setDownloaded] = useState(false);

  useEffect(() => {
    if (!receipt) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [receipt, onClose]);

  if (!receipt) return null;

  const model = buildReceiptModel(receipt);

  const handleCopyText = () => {
    const lines = [
      `PakServices — ${model.statusTitle}`,
      `Amount: ${model.amountValue}`,
      `Date: ${model.dateFormatted}`,
      '------------------------------',
      ...model.rows.map((r) => `${r.label}: ${r.value}`),
      ...(model.footerNote ? [`Note: ${model.footerNote}`] : []),
      '------------------------------',
      'Support: Muhammad Zahid Nawaz (03417208670)'
    ];
    navigator.clipboard.writeText(lines.join('\n')).then(() => {
      setCopiedText(true);
      setTimeout(() => setCopiedText(false), 2000);
    }).catch(() => {});
  };

  const handleDownloadPng = () => {
    downloadReceiptAsPng(model);
    setDownloaded(true);
    setTimeout(() => setDownloaded(false), 2000);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-xs overflow-y-auto"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={model.statusTitle}
    >
      <div
        className="w-full max-w-[420px] my-auto space-y-3"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Authentic Digital Receipt Paper Slip */}
        <div className="bg-white text-slate-900 rounded-2xl shadow-2xl overflow-hidden relative">
          {/* Top Brand Accent Bar */}
          <div className="h-2 w-full" style={{ backgroundColor: model.brandAccent }} />

          {/* Close Button */}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close receipt"
            className="absolute top-4 right-4 w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>

          {/* Receipt Header Section */}
          <div className="px-6 pt-6 pb-5 text-center space-y-2.5">
            <div>
              <div className="text-base font-extrabold tracking-tight text-slate-900">
                Pak<span style={{ color: model.brandAccent }}>Services</span>
              </div>
              <div className="text-[11px] font-medium text-slate-500 mt-0.5">
                {model.headerBadge}
              </div>
            </div>

            {/* Status Emblem */}
            <div className="flex justify-center pt-1">
              <div
                className="w-12 h-12 rounded-full flex items-center justify-center border-2"
                style={{
                  backgroundColor: model.brandAccentSoft,
                  borderColor: model.brandAccent,
                  color: model.brandAccent
                }}
              >
                {model.statusTone === 'success' ? (
                  <Check className="w-6 h-6 stroke-[2.75]" />
                ) : model.statusTone === 'danger' ? (
                  <AlertCircle className="w-6 h-6 stroke-[2.25]" />
                ) : (
                  <Clock className="w-6 h-6 stroke-[2.25]" />
                )}
              </div>
            </div>

            <div>
              <h3 className="text-base font-bold" style={{ color: model.brandAccentText }}>
                {model.statusTitle}
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                {model.dateFormatted}
              </p>
            </div>

            {/* Primary Amount */}
            <div className="pt-1">
              <div className="text-2xl sm:text-[28px] font-extrabold font-mono tabular-nums tracking-tight text-slate-900">
                {model.amountValue}
              </div>
              <div className="text-[11px] font-medium text-slate-500 mt-0.5">
                {model.amountLabel}
              </div>
            </div>
          </div>

          {/* Perforated Ticket Cutout Seam */}
          <div className="relative flex items-center px-4">
            <div className="w-4 h-4 rounded-full bg-slate-950/85 -ml-6 shrink-0" aria-hidden="true" />
            <div className="flex-1 border-t border-dashed border-slate-300 mx-1" />
            <div className="w-4 h-4 rounded-full bg-slate-950/85 -mr-6 shrink-0" aria-hidden="true" />
          </div>

          {/* Structured Key-Value Receipt Details */}
          <div className="px-6 py-4 divide-y divide-slate-100 text-xs">
            {model.rows.map((row) => (
              <div
                key={row.label}
                className="py-2.5 flex items-start justify-between gap-4"
              >
                <span className="text-slate-500 font-medium shrink-0">
                  {row.label}
                </span>
                <span
                  className={`text-right break-all ${
                    row.mono ? 'font-mono tabular-nums' : ''
                  } ${
                    row.emphasis
                      ? 'font-bold text-slate-950'
                      : 'font-semibold text-slate-800'
                  }`}
                >
                  {row.value}
                </span>
              </div>
            ))}
          </div>

          {/* Optional Note */}
          {model.footerNote && (
            <div className="px-6 pb-4">
              <div className="px-3 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-600 leading-relaxed">
                <span className="font-semibold text-slate-700">Note: </span>
                {model.footerNote}
              </div>
            </div>
          )}

          {/* Verified Footer */}
          <div className="px-6 py-4 bg-slate-50 border-t border-dashed border-slate-200 text-center space-y-1">
            <div className="inline-flex items-center justify-center gap-1.5 text-[11px] font-semibold text-slate-700">
              <ShieldCheck className="w-3.5 h-3.5" style={{ color: model.brandAccent }} />
              <span>Verified Digital Receipt · PakServices</span>
            </div>
            <div className="text-[11px] font-mono text-slate-500 tabular-nums">
              Muhammad Zahid Nawaz · 03417208670
            </div>
          </div>
        </div>

        {/* Action Controls Bar */}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={handleDownloadPng}
            className="py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs flex items-center justify-center gap-2 shadow-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            {downloaded ? <Check className="w-4 h-4" /> : <Download className="w-4 h-4" />}
            <span>{downloaded ? 'Saved PNG' : 'Save Receipt'}</span>
          </button>

          <button
            type="button"
            onClick={handleCopyText}
            className="py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 font-semibold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
          >
            {copiedText ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
            <span>{copiedText ? 'Copied!' : 'Copy Details'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export const ReceiptActionBadge: React.FC<{ onClick: (e: React.MouseEvent) => void; label?: string }> = ({
  onClick,
  label = 'Receipt'
}) => (
  <button
    type="button"
    onClick={onClick}
    className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-emerald-400 hover:text-emerald-300 border border-slate-700 text-[11px] font-medium inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
    title="View Digital Receipt"
  >
    <Receipt className="w-3 h-3" />
    <span>{label}</span>
  </button>
);
