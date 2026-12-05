import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { formatLkr, toCents, type SaleRecord } from '@frency/shared';
import { Eye, FileText, Printer, RotateCcw, Search } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { InvoicePreviewModal, Modal, PrintPreviewModal } from '../components/UiPrimitives';

type DatePreset =
  | 'TODAY'
  | 'YESTERDAY'
  | 'LAST_7'
  | 'LAST_30'
  | 'THIS_MONTH'
  | 'LAST_MONTH'
  | 'LAST_3_MONTHS'
  | 'ALL'
  | 'CUSTOM';

function computePresetRange(preset: DatePreset): { from?: string; to?: string } {
  const now = new Date();
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0).toISOString();
  const endOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999).toISOString();

  switch (preset) {
    case 'TODAY':
      return { from: startOfDay(now), to: endOfDay(now) };
    case 'YESTERDAY': {
      const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
      return { from: startOfDay(y), to: endOfDay(y) };
    }
    case 'LAST_7':
      return { from: startOfDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6)), to: endOfDay(now) };
    case 'LAST_30':
      return { from: startOfDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29)), to: endOfDay(now) };
    case 'THIS_MONTH':
      return { from: new Date(now.getFullYear(), now.getMonth(), 1).toISOString(), to: endOfDay(now) };
    case 'LAST_MONTH': {
      const first = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const last = new Date(now.getFullYear(), now.getMonth(), 0);
      return { from: first.toISOString(), to: endOfDay(last) };
    }
    case 'LAST_3_MONTHS':
      return { from: new Date(now.getFullYear(), now.getMonth() - 2, 1).toISOString(), to: endOfDay(now) };
    case 'ALL':
    default:
      return {};
  }
}

export const SalesHistoryPage: React.FC = () => {
  const { session, settings, language, syncRevision, can, notify } = useApp();
  const token = session?.token ?? '';

  const [preset, setPreset] = useState<DatePreset>('LAST_3_MONTHS');
  const [customFrom, setCustomFrom] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth() - 2, 1).toISOString().slice(0, 10));
  const [customTo, setCustomTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [search, setSearch] = useState('');
  const [payMethodFilter, setPayMethodFilter] = useState('');
  const [page, setPage] = useState(0);
  const pageSize = 40;

  const [sales, setSales] = useState<SaleRecord[]>([]);
  const [totalCount, setTotalCount] = useState(0);

  const [activeSale, setActiveSale] = useState<SaleRecord | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [auditLogs, setAuditLogs] = useState<Record<string, unknown>[]>([]);
  const [thermalOpen, setThermalOpen] = useState(false);
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [returnModalOpen, setReturnModalOpen] = useState(false);
  const [returnReason, setReturnReason] = useState('');
  const [repayAmount, setRepayAmount] = useState('');
  const [repayOpen, setRepayOpen] = useState(false);

  const range = useMemo(() => {
    if (preset === 'CUSTOM') {
      return {
        from: new Date(`${customFrom}T00:00:00.000Z`).toISOString(),
        to: new Date(`${customTo}T23:59:59.999Z`).toISOString(),
      };
    }
    return computePresetRange(preset);
  }, [preset, customFrom, customTo]);

  const loadSales = useCallback(async () => {
    if (!token) return;
    const res = await window.frencyApi.pos.listSales(token, {
      from: range.from,
      to: range.to,
      search,
      paymentMethod: payMethodFilter || undefined,
      limit: pageSize,
      offset: page * pageSize,
    });
    setSales(res.rows);
    setTotalCount(res.total);
  }, [token, range.from, range.to, search, payMethodFilter, page]);

  useEffect(() => {
    void loadSales();
  }, [loadSales, syncRevision]);

  const handleOpenInvoice = async (s: SaleRecord) => {
    const updated = await window.frencyApi.pos.ensureInvoice(token, s.id);
    setActiveSale(updated);
    setInvoiceOpen(true);
    void loadSales();
  };

  const handleViewDetail = async (s: SaleRecord) => {
    setActiveSale(s);
    setDetailOpen(true);
    const logs = await window.frencyApi.pos.getSaleAuditHistory(token, s.id);
    setAuditLogs(logs);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-extrabold text-[#172554]">Sales History &amp; Invoices (Permanent Ledger)</h1>
          <p className="text-xs text-slate-500">Showing {sales.length} of {totalCount} records · Historical records are never auto-deleted</p>
        </div>
      </div>

      {/* Quick Date Presets (Default Last 3 Months) */}
      <div className="bg-white p-3 rounded-xl border border-slate-200 space-y-2.5 text-xs">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['TODAY', 'Today'],
              ['YESTERDAY', 'Yesterday'],
              ['LAST_7', 'Last 7 Days'],
              ['LAST_30', 'Last 30 Days'],
              ['THIS_MONTH', 'This Month'],
              ['LAST_MONTH', 'Last Month'],
              ['LAST_3_MONTHS', 'Last 3 Months'],
              ['CUSTOM', 'Custom Range'],
              ['ALL', 'All Time'],
            ] as Array<[DatePreset, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setPreset(id);
                setPage(0);
              }}
              className={`rounded-lg px-2.5 py-1.5 font-bold ${preset === id ? 'bg-[#172554] text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-2 items-center">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(0);
              }}
              placeholder="Search bill no, invoice, customer, phone, product, barcode, cashier..."
              className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-xs"
            />
          </div>
          <select
            value={payMethodFilter}
            onChange={(e) => {
              setPayMethodFilter(e.target.value);
              setPage(0);
            }}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold"
          >
            <option value="">All Methods</option>
            <option value="CASH">Cash</option>
            <option value="CARD">Card</option>
            <option value="BANK_TRANSFER">Bank Transfer</option>
            <option value="CREDIT">Full Credit</option>
            <option value="SPLIT">Cash + Credit / Split</option>
          </select>
          {preset === 'CUSTOM' && (
            <>
              <input type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} className="rounded-lg border border-slate-300 px-2.5 py-1.5" />
              <span>to</span>
              <input type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} className="rounded-lg border border-slate-300 px-2.5 py-1.5" />
            </>
          )}
        </div>
      </div>

      <div className="rounded-xl bg-white border border-slate-200 shadow-sm overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-slate-50 border-b border-slate-200 text-left text-slate-600">
            <tr>
              <th className="p-3">Bill / Invoice</th>
              <th className="p-3">Date &amp; Time</th>
              <th className="p-3">Customer / Cashier</th>
              <th className="p-3 text-right">Items</th>
              <th className="p-3 text-right">Discount</th>
              <th className="p-3 text-right">Total / Paid</th>
              <th className="p-3 text-right">Credit Due</th>
              <th className="p-3">Print / Sync</th>
              <th className="p-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {sales.map((s) => (
              <tr key={s.id} className="hover:bg-slate-50">
                <td className="p-3">
                  <div className="font-bold text-[#172554]">{s.billNumber}</div>
                  {s.invoiceNumber && <div className="text-[11px] text-[#DB2777] font-semibold">{s.invoiceNumber}</div>}
                </td>
                <td className="p-3 whitespace-nowrap">{new Date(s.createdAt).toLocaleString()}</td>
                <td className="p-3">
                  <div className="font-semibold">{s.customerName || 'Walk-in'}</div>
                  <div className="text-[11px] text-slate-500">By {s.cashierName} · {s.paymentMethod}</div>
                </td>
                <td className="p-3 text-right tabular-nums">{s.items.length}</td>
                <td className="p-3 text-right text-[#DB2777] tabular-nums">{s.totalDiscountCents > 0 ? `-${formatLkr(s.totalDiscountCents)}` : '-'}</td>
                <td className="p-3 text-right tabular-nums">
                  <div className="font-extrabold">{formatLkr(s.grandTotalCents)}</div>
                  <div className="text-[11px] text-[#16A34A]">Paid: {formatLkr(s.paidAmountCents)}</div>
                </td>
                <td className={`p-3 text-right font-bold tabular-nums ${s.outstandingCents > 0 ? 'text-[#DC2626]' : 'text-slate-400'}`}>
                  {s.outstandingCents > 0 ? formatLkr(s.outstandingCents) : '-'}
                </td>
                <td className="p-3 text-[10px]">
                  <div>{s.printStatus || 'NOT_PRINTED'}</div>
                  <div className={s.syncStatus === 'SYNCED' ? 'text-[#16A34A]' : 'text-amber-600'}>{s.syncStatus || 'PENDING'}</div>
                </td>
                <td className="p-3 text-right space-x-1 whitespace-nowrap">
                  <button type="button" onClick={() => void handleViewDetail(s)} className="rounded border border-slate-300 px-2 py-1 font-semibold">
                    <Eye className="h-3 w-3 inline" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveSale(s);
                      setThermalOpen(true);
                    }}
                    className="rounded border border-slate-300 px-2 py-1 font-semibold"
                    title="Reprint Thermal Copy"
                  >
                    <Printer className="h-3 w-3 inline" />
                  </button>
                  {can('pos.invoice.generate') && (
                    <button
                      type="button"
                      onClick={() => void handleOpenInvoice(s)}
                      className="rounded border border-[#172554] px-2 py-1 font-semibold text-[#172554]"
                      title="A4 Invoice"
                    >
                      <FileText className="h-3 w-3 inline" />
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
                      className="rounded border border-red-200 px-2 py-1 font-semibold text-[#DC2626]"
                      title="Return"
                    >
                      <RotateCcw className="h-3 w-3 inline" />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {totalCount > pageSize && (
        <div className="flex justify-between items-center text-xs">
          <button type="button" disabled={page === 0} onClick={() => setPage((p) => p - 1)} className="rounded border bg-white px-3 py-1.5 font-bold disabled:opacity-40">
            Previous
          </button>
          <span>Page {page + 1} of {Math.ceil(totalCount / pageSize)}</span>
          <button type="button" disabled={(page + 1) * pageSize >= totalCount} onClick={() => setPage((p) => p + 1)} className="rounded border bg-white px-3 py-1.5 font-bold disabled:opacity-40">
            Next
          </button>
        </div>
      )}

      {/* Sale Detail Modal */}
      <Modal open={detailOpen} title={`Sale Details — ${activeSale?.billNumber || ''}`} onClose={() => setDetailOpen(false)} maxWidthClass="max-w-3xl">
        {activeSale && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 bg-slate-50 p-3 rounded-lg border">
              <div><span className="text-slate-500">Customer:</span><br /><strong>{activeSale.customerName || 'Walk-in'}</strong></div>
              <div><span className="text-slate-500">Payment Status:</span><br /><strong>{activeSale.paymentStatus}</strong></div>
              <div><span className="text-slate-500">Grand Total:</span><br /><strong>{formatLkr(activeSale.grandTotalCents)}</strong></div>
              <div><span className="text-slate-500">Outstanding:</span><br /><strong className="text-[#DC2626]">{formatLkr(activeSale.outstandingCents)}</strong></div>
            </div>

            {activeSale.outstandingCents > 0 && activeSale.customerId && can('customers.manage') && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setRepayAmount((activeSale.outstandingCents / 100).toFixed(2));
                    setRepayOpen(true);
                  }}
                  className="rounded-lg bg-[#16A34A] px-3 py-1.5 font-bold text-white"
                >
                  Record Credit Repayment for This Bill
                </button>
              </div>
            )}

            <table className="w-full border rounded-lg">
              <thead className="bg-slate-50 border-b text-left">
                <tr>
                  <th className="p-2">Item</th>
                  <th className="p-2 text-right">Qty</th>
                  <th className="p-2 text-right">Unit</th>
                  <th className="p-2 text-right">Discount</th>
                  <th className="p-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {activeSale.items.map((it) => (
                  <tr key={it.id}>
                    <td className="p-2 font-semibold">{it.name}</td>
                    <td className="p-2 text-right">{it.qty}</td>
                    <td className="p-2 text-right">{formatLkr(it.unitPriceCents)}</td>
                    <td className="p-2 text-right text-[#DB2777]">-{formatLkr(it.discountCents)}</td>
                    <td className="p-2 text-right font-bold">{formatLkr(it.finalAmountCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            {auditLogs.length > 0 && (
              <div>
                <h3 className="font-bold text-[#172554] mb-1">Audit Trail</h3>
                <div className="max-h-32 overflow-y-auto border rounded p-2 space-y-1 bg-slate-50">
                  {auditLogs.map((a) => (
                    <div key={String(a.id)} className="flex justify-between">
                      <span><strong>{String(a.action)}</strong> by {String(a.user_name)}</span>
                      <span className="text-slate-500">{new Date(String(a.created_at)).toLocaleString()}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal open={repayOpen} title="Record Credit Repayment" onClose={() => setRepayOpen(false)}>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!activeSale?.customerId) return;
            await window.frencyApi.ops.recordCustomerPayment(
              token,
              activeSale.customerId,
              toCents(repayAmount),
              'CASH',
              `Bill ${activeSale.billNumber}`,
              activeSale.id
            );
            setRepayOpen(false);
            const refreshed = await window.frencyApi.pos.getSale(token, activeSale.id);
            setActiveSale(refreshed);
            await loadSales();
            notify('success', 'Credit repayment recorded & bill updated.');
          }}
          className="space-y-3 text-xs"
        >
          <input required type="number" step="0.01" value={repayAmount} onChange={(e) => setRepayAmount(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 font-bold" />
          <button type="submit" className="w-full rounded-lg bg-[#16A34A] py-2 font-bold text-white">Save Repayment</button>
        </form>
      </Modal>

      <PrintPreviewModal open={thermalOpen} sale={activeSale} settings={settings} language={language} isReprint={true} onClose={() => setThermalOpen(false)} />
      <InvoicePreviewModal open={invoiceOpen} sale={activeSale} settings={settings} language={language} onClose={() => setInvoiceOpen(false)} />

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
          <input required placeholder="Reason for return..." value={returnReason} onChange={(e) => setReturnReason(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
          <button type="submit" className="w-full rounded-lg bg-[#DC2626] py-2.5 font-bold text-white">Confirm Return &amp; Restore Stock</button>
        </form>
      </Modal>
    </div>
  );
};
