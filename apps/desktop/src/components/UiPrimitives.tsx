import React, { useState } from 'react';
import {
  renderA4InvoiceHtml,
  renderThermalReceiptHtml,
  type BusinessSettings,
  type Language,
  type PaperSize,
  type SaleRecord,
} from '@frency/shared';
import { Download, ExternalLink, Printer, X } from 'lucide-react';
import { useApp } from '../context/AppContext';

export const FrencyLogo: React.FC<{ logoUrl?: string | null; size?: 'sm' | 'md' | 'lg' }> = ({
  logoUrl,
  size = 'md',
}) => {
  const dim = size === 'sm' ? 'h-8 w-8 text-xs' : size === 'lg' ? 'h-14 w-14 text-lg' : 'h-10 w-10 text-sm';
  if (logoUrl) {
    return <img src={logoUrl} alt="Frency World" className={`${dim} rounded-lg object-contain bg-white p-0.5`} />;
  }
  return (
    <div
      className={`${dim} rounded-lg bg-[#172554] text-white font-extrabold flex items-center justify-center border-b-4 border-[#DB2777] shadow-sm select-none`}
    >
      FW
    </div>
  );
};

export const Modal: React.FC<{
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidthClass?: string;
}> = ({ open, title, onClose, children, maxWidthClass = 'max-w-lg' }) => {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className={`w-full ${maxWidthClass} rounded-xl bg-white shadow-2xl border border-slate-200 max-h-[90vh] flex flex-col`}>
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-base font-bold text-[#172554]">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
};

export const StatCard: React.FC<{
  label: string;
  value: string;
  sub?: string;
  tone?: 'navy' | 'magenta' | 'success' | 'warning' | 'danger';
  icon?: React.ReactNode;
}> = ({ label, value, sub, tone = 'navy', icon }) => {
  const accent =
    tone === 'magenta'
      ? 'border-l-[#DB2777]'
      : tone === 'success'
      ? 'border-l-[#16A34A]'
      : tone === 'warning'
      ? 'border-l-[#D97706]'
      : tone === 'danger'
      ? 'border-l-[#DC2626]'
      : 'border-l-[#172554]';
  return (
    <div className={`rounded-xl bg-white p-4 shadow-sm border border-slate-200 border-l-4 ${accent}`}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
          <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">{value}</p>
          {sub && <p className="mt-1 text-xs text-slate-500">{sub}</p>}
        </div>
        {icon && <div className="rounded-lg bg-slate-100 p-2 text-[#172554]">{icon}</div>}
      </div>
    </div>
  );
};

export const ToastContainer: React.FC = () => {
  const { toasts } = useApp();
  if (toasts.length === 0) return null;
  return (
    <div className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 max-w-sm">
      {toasts.map((t) => {
        const cls =
          t.type === 'success'
            ? 'bg-[#16A34A] text-white'
            : t.type === 'error'
            ? 'bg-[#DC2626] text-white'
            : t.type === 'warning'
            ? 'bg-[#D97706] text-white'
            : 'bg-[#172554] text-white';
        return (
          <div key={t.id} className={`${cls} rounded-lg px-4 py-3 text-sm font-medium shadow-lg`}>
            {t.text}
          </div>
        );
      })}
    </div>
  );
};

export const PrintPreviewModal: React.FC<{
  open: boolean;
  sale: SaleRecord | null;
  settings: BusinessSettings | null;
  language: Language;
  isReprint?: boolean;
  onClose: () => void;
}> = ({ open, sale, settings, language, isReprint = false, onClose }) => {
  const { session, notify } = useApp();
  const [paperSize, setPaperSize] = useState<PaperSize>(settings?.defaultPaperSize ?? '80mm');
  const [printing, setPrinting] = useState(false);

  if (!open || !sale || !settings) return null;

  const html = renderThermalReceiptHtml(
    { settings, sale, isReprint, copyNumber: isReprint ? 2 : 1, language },
    paperSize
  );

  const handlePrint = async () => {
    if (!session) return;
    setPrinting(true);
    try {
      const res = await window.frencyApi.hardware.printThermal(session.token, sale.id, {
        paperSize,
        isReprint,
        copyNumber: isReprint ? 2 : 1,
        language,
      });
      if (res.success) notify('success', `Thermal receipt (${paperSize}) sent to printer.`);
      else notify('warning', `Print warning: ${res.error || 'Printer unavailable'}. Sale remains safely saved.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Print failed');
    } finally {
      setPrinting(false);
    }
  };

  return (
    <Modal open={open} title={`Thermal Receipt Preview — ${sale.billNumber}`} onClose={onClose} maxWidthClass="max-w-xl">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex gap-2">
          {(['58mm', '80mm'] as PaperSize[]).map((sz) => (
            <button
              key={sz}
              type="button"
              onClick={() => setPaperSize(sz)}
              className={`px-3 py-1.5 rounded-lg text-sm font-semibold border ${
                paperSize === sz
                  ? 'bg-[#172554] text-white border-[#172554]'
                  : 'bg-white text-slate-700 border-slate-300'
              }`}
            >
              {sz} Paper
            </button>
          ))}
        </div>
        <button
          type="button"
          disabled={printing}
          onClick={() => void handlePrint()}
          className="inline-flex items-center gap-2 rounded-lg bg-[#DB2777] px-4 py-2 text-sm font-semibold text-white hover:bg-[#be185d] disabled:opacity-50"
        >
          <Printer className="h-4 w-4" />
          {printing ? 'Printing...' : `Print ${paperSize} Receipt`}
        </button>
      </div>
      <div className="flex justify-center bg-slate-100 p-4 rounded-lg border border-slate-200 overflow-auto max-h-[60vh]">
        <iframe
          title="Thermal Receipt Preview"
          srcDoc={html}
          className="bg-white shadow border border-slate-300"
          style={{ width: paperSize === '58mm' ? '245px' : '335px', height: '480px' }}
        />
      </div>
    </Modal>
  );
};

export const InvoicePreviewModal: React.FC<{
  open: boolean;
  sale: SaleRecord | null;
  settings: BusinessSettings | null;
  language: Language;
  onClose: () => void;
}> = ({ open, sale, settings, language, onClose }) => {
  const { session, notify } = useApp();
  const [busy, setBusy] = useState(false);

  if (!open || !sale || !settings) return null;

  const html = renderA4InvoiceHtml({ settings, sale, language });

  const handleSavePdf = async (saveAs: boolean) => {
    if (!session) return;
    setBusy(true);
    try {
      const res = await window.frencyApi.hardware.generateInvoicePdf(session.token, sale.id, saveAs);
      if (res) {
        notify('success', `A4 Invoice PDF saved: ${res.pdfPath}`);
        if (!saveAs) await window.frencyApi.hardware.openFile(session.token, res.pdfPath);
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'PDF generation failed');
    } finally {
      setBusy(false);
    }
  };

  const handlePrintA4 = async () => {
    if (!session) return;
    setBusy(true);
    try {
      const res = await window.frencyApi.hardware.printA4Invoice(session.token, sale.id);
      if (res.success) notify('success', 'A4 Invoice sent to printer.');
      else notify('warning', res.error || 'A4 print cancelled.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      title={`A4 Invoice Preview — ${sale.invoiceNumber || sale.billNumber}`}
      onClose={onClose}
      maxWidthClass="max-w-4xl"
    >
      <div className="flex flex-wrap items-center justify-end gap-2 mb-3">
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleSavePdf(false)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          <ExternalLink className="h-4 w-4" />
          Open / Share PDF
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleSavePdf(true)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#172554] px-3 py-2 text-sm font-semibold text-white hover:bg-[#1e3a8a]"
        >
          <Download className="h-4 w-4" />
          Save PDF As...
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handlePrintA4()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#DB2777] px-4 py-2 text-sm font-semibold text-white hover:bg-[#be185d]"
        >
          <Printer className="h-4 w-4" />
          Print A4
        </button>
      </div>
      <div className="bg-slate-200 p-4 rounded-lg overflow-auto max-h-[68vh] flex justify-center">
        <iframe title="A4 Invoice Preview" srcDoc={html} className="bg-white shadow-lg w-[794px] h-[680px]" />
      </div>
    </Modal>
  );
};
