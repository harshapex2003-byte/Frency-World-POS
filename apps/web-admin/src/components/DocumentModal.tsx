'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  renderA4InvoiceHtml,
  renderCustomerPaymentA4Html,
  renderCustomerPaymentThermalHtml,
  renderThermalReceiptHtml,
  type CustomerPaymentRecord,
} from '@frency/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Download, Printer, Send, X } from 'lucide-react';
import {
  mapWebSaleToCanonical,
  printHtmlWindow,
  toDocSettings,
  type WebCustomerPaymentRow,
  type WebRemotePrintJobRow,
  type WebSaleRow,
  type WebSettingsRow,
} from '@/lib/webTypes';

interface Props {
  supabase: SupabaseClient;
  settings: WebSettingsRow | null;
  sale?: WebSaleRow | null;
  payment?: WebCustomerPaymentRow | null;
  shopOnline: boolean;
  onClose: () => void;
  onStatus: (msg: string) => void;
}

export const DocumentModal: React.FC<Props> = ({
  supabase,
  settings,
  sale,
  payment,
  shopOnline,
  onClose,
  onStatus,
}) => {
  const [docMode, setDocMode] = useState<'80mm' | '58mm' | 'A4'>(sale ? 'A4' : '80mm');
  const [submitting, setSubmitting] = useState(false);
  const [activeJob, setActiveJob] = useState<WebRemotePrintJobRow | null>(null);

  const canonicalSettings = useMemo(() => toDocSettings(settings), [settings]);

  const htmlContent = useMemo(() => {
    if (sale) {
      const canonicalSale = mapWebSaleToCanonical(sale);
      if (docMode === 'A4') {
        return renderA4InvoiceHtml({ settings: canonicalSettings, sale: canonicalSale, language: 'en' });
      }
      return renderThermalReceiptHtml({ settings: canonicalSettings, sale: canonicalSale, language: 'en' }, docMode);
    }
    if (payment) {
      const p: CustomerPaymentRecord = {
        id: payment.id,
        receiptNumber: payment.receipt_number,
        customerId: payment.customer_id,
        customerName: payment.customer_name,
        customerPhone: '',
        saleId: payment.sale_id,
        billNumber: payment.bill_number,
        amountCents: Number(payment.amount_cents),
        method: payment.method as CustomerPaymentRecord['method'],
        reference: payment.reference,
        previousBalanceCents: Number(payment.previous_balance_cents),
        newBalanceCents: Number(payment.new_balance_cents),
        recordedBy: payment.recorded_by,
        notes: payment.notes || null,
        createdAt: payment.created_at,
      };
      if (docMode === 'A4') {
        return renderCustomerPaymentA4Html({ settings: canonicalSettings, payment: p, language: 'en' });
      }
      return renderCustomerPaymentThermalHtml({ settings: canonicalSettings, payment: p, language: 'en' }, docMode);
    }
    return '';
  }, [sale, payment, docMode, canonicalSettings]);

  useEffect(() => {
    if (!activeJob?.id) return;
    const ch = supabase
      .channel(`print-job-${activeJob.id}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'remote_print_jobs', filter: `id=eq.${activeJob.id}` },
        (payload) => setActiveJob(payload.new as WebRemotePrintJobRow)
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(ch);
    };
  }, [supabase, activeJob?.id]);

  const submitRemotePrint = async () => {
    setSubmitting(true);
    try {
      const docType = payment
        ? 'PAYMENT_RECEIPT'
        : docMode === 'A4'
        ? 'A4_INVOICE'
        : docMode === '58mm'
        ? 'THERMAL_58'
        : 'THERMAL_80';

      const idemp = `pj-${sale?.id || payment?.id || 'doc'}-${docType}-${Date.now()}`;
      const payloadJson = payment
        ? {
            payment: {
              id: payment.id,
              receiptNumber: payment.receipt_number,
              customerId: payment.customer_id,
              customerName: payment.customer_name,
              customerPhone: '',
              saleId: payment.sale_id,
              billNumber: payment.bill_number,
              amountCents: Number(payment.amount_cents),
              method: payment.method,
              reference: payment.reference,
              previousBalanceCents: Number(payment.previous_balance_cents),
              newBalanceCents: Number(payment.new_balance_cents),
              recordedBy: payment.recorded_by,
              notes: payment.notes || null,
              createdAt: payment.created_at,
            },
          }
        : { html: htmlContent };

      const { data, error } = await supabase
        .from('remote_print_jobs')
        .insert({
          sale_id: sale?.id || null,
          payment_id: payment?.id || null,
          doc_type: docType,
          paper_size: docMode === '58mm' ? '58mm' : '80mm',
          copies: settings?.receipt_copies || 1,
          payload_json: payloadJson,
          status: 'PENDING',
          expires_at: new Date(Date.now() + 30 * 60_000).toISOString(),
          idempotency_key: idemp,
        })
        .select('*')
        .single();

      if (error) throw error;
      setActiveJob(data as WebRemotePrintJobRow);
      onStatus(
        shopOnline
          ? `Remote print job queued for shop thermal printer (${docType}).`
          : 'Shop PC is currently offline — print job queued as PENDING (expires in 30 mins).'
      );
    } catch (err) {
      onStatus(err instanceof Error ? err.message : 'Failed to queue remote print');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3">
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col rounded-2xl bg-white shadow-2xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 bg-[#172554] px-4 py-3 text-white">
          <div>
            <h3 className="text-sm font-extrabold">
              {sale ? `Document Preview — ${sale.invoice_number || sale.bill_number}` : `Payment Receipt — ${payment?.receipt_number}`}
            </h3>
            <p className="text-[11px] text-slate-300">Browser Print / Save PDF / Shop Thermal Print Queue</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {(['58mm', '80mm', 'A4'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setDocMode(m)}
                className={`rounded-lg px-2.5 py-1.5 font-bold ${docMode === m ? 'bg-[#DB2777] text-white' : 'bg-white/10 text-slate-100'}`}
              >
                {m}
              </button>
            ))}
            <button
              type="button"
              onClick={() => printHtmlWindow(htmlContent)}
              className="inline-flex items-center gap-1 rounded-lg bg-white/15 hover:bg-white/25 px-3 py-1.5 font-bold"
            >
              <Printer className="h-3.5 w-3.5" /> Browser Print / Save PDF
            </button>
            <button
              type="button"
              onClick={() => {
                const blob = new Blob([htmlContent], { type: 'text/html;charset=utf-8' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `${sale?.invoice_number || sale?.bill_number || payment?.receipt_number || 'document'}.html`;
                a.click();
                URL.revokeObjectURL(url);
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/20 px-2.5 py-1.5 font-semibold"
              title="Download standalone HTML/Print document"
            >
              <Download className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void submitRemotePrint()}
              className="inline-flex items-center gap-1 rounded-lg bg-[#16A34A] hover:bg-[#15803d] px-3 py-1.5 font-bold disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" /> {submitting ? 'Queuing...' : 'Send to Shop Printer'}
            </button>
            <button type="button" onClick={onClose} className="rounded-lg bg-white/10 p-1.5 hover:bg-white/20" aria-label="Close">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {activeJob && (
          <div className="border-b bg-slate-50 px-4 py-2 text-xs flex flex-wrap items-center justify-between gap-2">
            <div>
              Remote Job <strong>{activeJob.id}</strong>: Status{' '}
              <span
                className={`font-extrabold ${
                  activeJob.status === 'SUBMITTED'
                    ? 'text-[#16A34A]'
                    : activeJob.status === 'FAILED' || activeJob.status === 'EXPIRED'
                    ? 'text-[#DC2626]'
                    : 'text-[#D97706]'
                }`}
              >
                {activeJob.status}
              </span>
              {activeJob.error_message && <span className="ml-2 text-[#DC2626]">({activeJob.error_message})</span>}
              {activeJob.status === 'SUBMITTED' && (
                <span className="ml-2 text-slate-500">Submitted to Windows print spooler (check physical printer paper if needed).</span>
              )}
            </div>
            {(activeJob.status === 'PENDING' || activeJob.status === 'FAILED') && (
              <button
                type="button"
                onClick={async () => {
                  await supabase.from('remote_print_jobs').update({ status: 'CANCELLED', updated_at: new Date().toISOString() }).eq('id', activeJob.id);
                  setActiveJob({ ...activeJob, status: 'CANCELLED' });
                }}
                className="rounded border border-slate-300 px-2 py-1 font-semibold text-slate-700"
              >
                Cancel Job
              </button>
            )}
          </div>
        )}

        <div className="flex-1 overflow-auto bg-slate-100 p-4 flex justify-center">
          <iframe
            title="Document Preview"
            srcDoc={htmlContent}
            className="min-h-[65vh] bg-white shadow-lg border border-slate-200 rounded-lg"
            style={{ width: docMode === 'A4' ? '100%' : docMode === '58mm' ? '320px' : '400px' }}
          />
        </div>
      </div>
    </div>
  );
};
