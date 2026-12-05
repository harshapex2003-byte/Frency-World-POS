import React, { useCallback, useEffect, useState } from 'react';
import { formatLkr, type SaleRecord } from '@frency/shared';
import { FileText, Printer, RotateCcw, Search } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { InvoicePreviewModal, Modal, PrintPreviewModal } from '../components/UiPrimitives';

export const SalesHistoryPage: React.FC = () => {
  const { session, settings, language, can, notify } = useApp();
  const token = session?.token ?? '';

  const [sales, setSales] = useState<SaleRecord[]>([]);
  const [search, setSearch] = useState('');
  const [activeSale, setActiveSale] = useState<SaleRecord | null>(null);
  const [thermalOpen, setThermalOpen] = useState(false);
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [returnModalOpen, setReturnModalOpen] = useState(false);
  const [returnReason, setReturnReason] = useState('');

  const loadSales = useCallback(async () => {
    if (!token) return;
    const res = await window.frencyApi.pos.listSales(token, { search, limit: 100 });
    setSales(res.rows);
  }, [token, search]);

  useEffect(() => {
    void loadSales();
  }, [loadSales]);

  const handleOpenInvoice = async (s: SaleRecord) => {
    const updated = await window.frencyApi.pos.ensureInvoice(token, s.id);
    setActiveSale(updated);
    setInvoiceOpen(true);
    void loadSales();
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-extrabold text-[#172554]">Sales &amp; Invoice History</h1>
          <p className="text-xs text-slate-500">Reprint thermal bills, generate A4 PDF invoices, and process authorized returns</p>
        </div>
      </div>

      <div className="bg-white p-3 rounded-xl border border-slate-200">
        <div className="relative max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search bill no, invoice no, customer, or cashier..."
            className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm"
          />
        </div>
      </div>

      <div className="rounded-xl bg-white border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-slate-50 border-b border-slate-200 text-left text-slate-600">
            <tr>
              <th className="p-3">Bill / Invoice No</th>
              <th className="p-3">Date &amp; Time</th>
              <th className="p-3">Cashier</th>
              <th className="p-3">Customer</th>
              <th className="p-3">Status</th>
              <th className="p-3 text-right">Discount</th>
              <th className="p-3 text-right">Total</th>
              <th className="p-3 text-right">Documents &amp; Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {sales.map((s) => (
              <tr key={s.id} className="hover:bg-slate-50">
                <td className="p-3">
                  <div className="font-bold text-[#172554]">{s.billNumber}</div>
                  {s.invoiceNumber && <div className="text-[11px] text-[#DB2777] font-semibold">{s.invoiceNumber}</div>}
                </td>
                <td className="p-3">{new Date(s.createdAt).toLocaleString()}</td>
                <td className="p-3">{s.cashierName}</td>
                <td className="p-3">{s.customerName || 'Walk-in'}</td>
                <td className="p-3">
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${s.paymentStatus === 'PAID' ? 'bg-emerald-100 text-[#16A34A]' : 'bg-amber-100 text-[#D97706]'}`}>
                    {s.paymentStatus} · {s.status}
                  </span>
                </td>
                <td className="p-3 text-right text-[#DB2777] tabular-nums">
                  {s.totalDiscountCents > 0 ? `-${formatLkr(s.totalDiscountCents)}` : '-'}
                </td>
                <td className="p-3 text-right font-extrabold tabular-nums">{formatLkr(s.grandTotalCents)}</td>
                <td className="p-3 text-right space-x-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveSale(s);
                      setThermalOpen(true);
                    }}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1 font-semibold hover:bg-slate-100"
                  >
                    <Printer className="h-3 w-3" /> Thermal Copy
                  </button>
                  {can('pos.invoice.generate') && (
                    <button
                      type="button"
                      onClick={() => void handleOpenInvoice(s)}
                      className="inline-flex items-center gap-1 rounded border border-[#172554] px-2 py-1 font-semibold text-[#172554] hover:bg-slate-100"
                    >
                      <FileText className="h-3 w-3" /> A4 Invoice
                    </button>
                  )}
                  {can('pos.return.process') && s.status === 'COMPLETED' && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveSale(s);
                        setReturnReason('');
                        setReturnModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1 rounded border border-red-200 px-2 py-1 font-semibold text-[#DC2626] hover:bg-red-50"
                    >
                      <RotateCcw className="h-3 w-3" /> Return
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <PrintPreviewModal
        open={thermalOpen}
        sale={activeSale}
        settings={settings}
        language={language}
        isReprint={true}
        onClose={() => setThermalOpen(false)}
      />
      <InvoicePreviewModal
        open={invoiceOpen}
        sale={activeSale}
        settings={settings}
        language={language}
        onClose={() => setInvoiceOpen(false)}
      />

      <Modal open={returnModalOpen} title={`Process Full Return — ${activeSale?.billNumber || ''}`} onClose={() => setReturnModalOpen(false)}>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!activeSale) return;
            await window.frencyApi.pos.processReturn(token, {
              saleId: activeSale.id,
              items: activeSale.items.map((i) => ({ saleItemId: i.id, qty: i.qty, restoreStock: true })),
              refundMethod: 'CASH',
              reason: returnReason,
            });
            setReturnModalOpen(false);
            await loadSales();
            notify('success', 'Return processed and stock restored.');
          }}
          className="space-y-3 text-xs"
        >
          <p className="text-slate-600">This will issue an auditable return record and restore product stock quantities.</p>
          <input required placeholder="Reason for return..." value={returnReason} onChange={(e) => setReturnReason(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
          <button type="submit" className="w-full rounded-lg bg-[#DC2626] py-2.5 font-bold text-white">Confirm Return &amp; Restore Stock</button>
        </form>
      </Modal>
    </div>
  );
};
