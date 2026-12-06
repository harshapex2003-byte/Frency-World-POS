'use client';

import React, { useMemo, useState } from 'react';
import { formatLkr, toCents, type Role } from '@frency/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  AlertTriangle, ArrowDownLeft, ArrowUpRight, CheckCircle2, Download, FileText, HardDrive,
  Lock, MessageCircle, Printer, Shield, Unlock, Upload, Users, Wallet,
} from 'lucide-react';
import {
  WEB_PERMISSIONS,
  exportRowsToFile,
  printHtmlWindow,
  type WebAuditRow,
  type WebBackupRow,
  type WebCashMovementRow,
  type WebCashShiftRow,
  type WebCategoryRow,
  type WebConflictRow,
  type WebCustomerPaymentRow,
  type WebCustomerRow,
  type WebDeviceRow,
  type WebExpenseRow,
  type WebProductRow,
  type WebRemotePrintJobRow,
  type WebReturnRow,
  type WebSaleRow,
  type WebSettingsRow,
  type WebStaffRow,
  type WebStockMovementRow,
  type WebSupplierRow,
} from '@/lib/webTypes';

interface PartBProps {
  section: 'CUSTOMERS_CREDIT' | 'SUPPLIERS' | 'EXPENSES' | 'REPORTS' | 'STAFF' | 'SETTINGS' | 'OPERATIONS';
  supabase: SupabaseClient;
  customers: WebCustomerRow[];
  creditPayments: WebCustomerPaymentRow[];
  suppliers: WebSupplierRow[];
  expenses: WebExpenseRow[];
  cashShifts?: WebCashShiftRow[];
  cashMovements?: WebCashMovementRow[];
  hideConfidentialProfit?: boolean;
  currentUserLabel?: string;
  sales: WebSaleRow[];
  products: WebProductRow[];
  categories: WebCategoryRow[];
  movements: WebStockMovementRow[];
  returnsList: WebReturnRow[];
  staff: WebStaffRow[];
  settings: WebSettingsRow | null;
  devices: WebDeviceRow[];
  printJobs: WebRemotePrintJobRow[];
  backups: WebBackupRow[];
  conflicts: WebConflictRow[];
  audits: WebAuditRow[];
  onRefresh: () => Promise<void>;
  onOpenPaymentDoc: (pay: WebCustomerPaymentRow) => void;
  onStatus: (msg: string) => void;
}

export const ErpModulesPartB: React.FC<PartBProps> = ({
  section,
  supabase,
  customers,
  creditPayments,
  suppliers,
  expenses,
  cashShifts = [],
  cashMovements = [],
  hideConfidentialProfit = false,
  currentUserLabel = 'Web Admin',
  sales,
  products,
  categories,
  movements,
  returnsList,
  staff,
  settings,
  devices,
  printJobs,
  backups,
  conflicts,
  audits,
  onRefresh,
  onOpenPaymentDoc,
  onStatus,
}) => {
  const [busy, setBusy] = useState(false);

  // Customer & Credit states
  const [custForm, setCustForm] = useState({ id: '', name: '', phone: '', address: '', limitStr: '25000', periodDays: '30', notes: '' });
  const [custOpen, setCustOpen] = useState(false);
  const [repayCust, setRepayCust] = useState<WebCustomerRow | null>(null);
  const [repayAmtStr, setRepayAmtStr] = useState('');
  const [repayMethod, setRepayMethod] = useState<'CASH' | 'CARD' | 'BANK_TRANSFER'>('CASH');
  const [repayRef, setRepayRef] = useState('');

  // Supplier state
  const [supForm, setSupForm] = useState({ id: '', name: '', phone: '', address: '', email: '', notes: '' });

  // Expense & Cash Register state
  const [expForm, setExpForm] = useState({
    category: 'Utilities',
    description: '',
    amountStr: '',
    payment_method: 'CASH',
    expense_date: new Date().toISOString().slice(0, 10),
  });
  const [openingCash, setOpeningCash] = useState('5000');
  const [closingCash, setClosingCash] = useState('');
  const [moveType, setMoveType] = useState<'CASH_IN' | 'CASH_OUT'>('CASH_IN');
  const [moveAmt, setMoveAmt] = useState('');
  const [moveReason, setMoveReason] = useState('');

  // Reports state
  const [repType, setRepType] = useState('MONTHLY_COMPARISON');
  const [repFrom, setRepFrom] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth() - 2, 1).toISOString().slice(0, 10));
  const [repTo, setRepTo] = useState(() => new Date().toISOString().slice(0, 10));

  // Settings local draft
  const [setDraft, setSetDraft] = useState<Partial<WebSettingsRow> | null>(null);
  const effectiveSettings = setDraft ?? settings;

  // MFA state
  const [mfaFactorId, setMfaFactorId] = useState<string | null>(null);
  const [mfaQr, setMfaQr] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [supaUsage, setSupaUsage] = useState<{
    db_bytes: number;
    storage_bytes: number;
    storage_object_count: number;
    db_quota_bytes: number;
    storage_quota_bytes: number;
    sales_count: number;
    products_count: number;
    measured_at: string;
  } | null>(null);

  // Report computations
  const reportData = useMemo(() => {
    const fromIso = `${repFrom}T00:00:00.000Z`;
    const toIso = `${repTo}T23:59:59.999Z`;
    const rangeSales = sales.filter((s) => s.created_at >= fromIso && s.created_at <= toIso && s.status !== 'VOIDED');
    const rangePayments = creditPayments.filter((p) => p.created_at >= fromIso && p.created_at <= toIso);
    const rangeExpenses = expenses.filter((e) => e.expense_date >= repFrom && e.expense_date <= repTo);
    const rangeReturns = returnsList.filter((r) => r.created_at >= fromIso && r.created_at <= toIso);

    const summary = {
      bills: rangeSales.length,
      salesCents: rangeSales.reduce((a, s) => a + Number(s.grand_total_cents), 0),
      discountsCents: rangeSales.reduce((a, s) => a + Number(s.total_discount_cents), 0),
      profitCents: rangeSales.reduce((a, s) => a + Number(s.gross_profit_cents), 0),
      creditCollectedCents: rangePayments.reduce((a, p) => a + Number(p.amount_cents), 0),
      expensesCents: rangeExpenses.reduce((a, e) => a + Number(e.amount_cents), 0),
      refundsCents: rangeReturns.reduce((a, r) => a + Number(r.refund_amount_cents), 0),
    };

    let rows: Array<Record<string, unknown>> = [];
    if (repType === 'MONTHLY_COMPARISON') {
      const byMonth = new Map<string, { month: string; bills: number; total_sales_cents: number; discounts_cents: number; profit_cents: number }>();
      for (const s of rangeSales) {
        const m = s.created_at.slice(0, 7);
        const cur = byMonth.get(m) || { month: m, bills: 0, total_sales_cents: 0, discounts_cents: 0, profit_cents: 0 };
        cur.bills += 1;
        cur.total_sales_cents += Number(s.grand_total_cents);
        cur.discounts_cents += Number(s.total_discount_cents);
        cur.profit_cents += Number(s.gross_profit_cents);
        byMonth.set(m, cur);
      }
      rows = Array.from(byMonth.values());
    } else if (repType === 'SALES_SUMMARY') {
      rows = rangeSales.map((s) => ({
        bill_number: s.bill_number,
        invoice_number: s.invoice_number || '-',
        customer: s.customer_name || 'Walk-in',
        method: s.payment_method,
        total_cents: Number(s.grand_total_cents),
        discount_cents: Number(s.total_discount_cents),
        profit_cents: Number(s.gross_profit_cents),
        outstanding_cents: Number(s.outstanding_cents),
        date: s.created_at.slice(0, 10),
      }));
    } else if (repType === 'CATEGORY_SALES') {
      const byCat = new Map<string, { category: string; qty: number; revenue_cents: number; profit_cents: number }>();
      for (const s of rangeSales) {
        for (const it of s.items_json || []) {
          const prod = products.find((p) => p.id === (it.productId || it.product_id));
          const cat = prod?.category_name || 'Uncategorized / Services';
          const q = Number(it.qty ?? it.quantity ?? 1);
          const rev = Number(it.finalAmountCents ?? it.line_total_cents ?? 0);
          const cost = Number(it.costPriceCents ?? prod?.purchase_price_cents ?? 0) * q;
          const cur = byCat.get(cat) || { category: cat, qty: 0, revenue_cents: 0, profit_cents: 0 };
          cur.qty += q;
          cur.revenue_cents += rev;
          cur.profit_cents += rev - cost;
          byCat.set(cat, cur);
        }
      }
      rows = Array.from(byCat.values());
    } else if (repType === 'CREDIT_PAYMENTS') {
      rows = rangePayments.map((p) => ({
        receipt: p.receipt_number,
        customer: p.customer_name,
        method: p.method,
        amount_cents: Number(p.amount_cents),
        new_balance_cents: Number(p.new_balance_cents),
        date: p.created_at.slice(0, 10),
      }));
    } else if (repType === 'CREDIT_AGING') {
      rows = customers
        .filter((c) => Number(c.outstanding_balance_cents) > 0)
        .map((c) => ({
          customer: c.name,
          phone: c.phone,
          credit_limit_cents: Number(c.credit_limit_cents),
          outstanding_cents: Number(c.outstanding_balance_cents),
          period_days: c.credit_period_days,
        }));
    } else if (repType === 'STOCK_VALUATION') {
      rows = products.map((p) => ({
        name: p.name,
        sku: p.sku,
        category: p.category_name || '-',
        stock_qty: p.stock_qty,
        cost_value_cents: Math.round(p.stock_qty * p.purchase_price_cents),
        retail_value_cents: Math.round(p.stock_qty * p.retail_price_cents),
      }));
    } else if (repType === 'EXPENSES') {
      rows = rangeExpenses.map((e) => ({
        date: e.expense_date,
        category: e.category,
        description: e.description,
        method: e.payment_method,
        amount_cents: Number(e.amount_cents),
      }));
    } else if (repType === 'STOCK_MOVEMENTS') {
      rows = movements
        .filter((m) => m.created_at >= fromIso && m.created_at <= toIso)
        .map((m) => ({ type: m.movement_type, qty_change: m.qty_change, reason: m.reason, origin: m.source_origin, date: m.created_at.slice(0, 10) }));
    }
    return { summary, rows };
  }, [repType, repFrom, repTo, sales, creditPayments, expenses, returnsList, products, customers, movements, categories]);

  if (section === 'CUSTOMERS_CREDIT') {
    const overdueCount = sales.filter((s) => s.outstanding_cents > 0 && s.due_date && s.due_date < new Date().toISOString().slice(0, 10)).length;
    return (
      <div className="space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 bg-white p-3 rounded-xl border border-slate-200">
          <div>
            <h3 className="text-sm font-extrabold text-[#172554]">Customers &amp; Credit Ledger</h3>
            <p className="text-slate-500">Overdue Credit Bills: <strong className="text-[#DC2626]">{overdueCount}</strong></p>
          </div>
          <button
            type="button"
            onClick={() => {
              setCustForm({ id: '', name: '', phone: '', address: '', limitStr: '25000', periodDays: '30', notes: '' });
              setCustOpen(true);
            }}
            className="rounded-lg bg-[#DB2777] px-3 py-2 font-bold text-white"
          >
            + Add Customer
          </button>
        </div>

        <div className="rounded-xl bg-white border border-slate-200 overflow-x-auto">
          <table className="w-full">
            <thead className="bg-slate-50 border-b text-left">
              <tr><th className="p-2.5">Customer</th><th className="p-2.5">Phone / Period</th><th className="p-2.5 text-right">Limit</th><th className="p-2.5 text-right">Outstanding</th><th className="p-2.5 text-right">Actions</th></tr>
            </thead>
            <tbody className="divide-y">
              {customers.map((c) => {
                const phoneClean = (c.phone || '').replace(/[^\d+]/g, '').replace(/^0/, '94');
                const waUrl = phoneClean
                  ? `https://wa.me/${phoneClean}?text=${encodeURIComponent(`Hello ${c.name}, Frency World reminder: your current credit balance is ${formatLkr(c.outstanding_balance_cents)}. Thank you!`)}`
                  : '';
                return (
                  <tr key={c.id}>
                    <td className="p-2.5 font-bold text-[#172554]">{c.name}<div className="text-[11px] font-normal text-slate-500">{c.address}</div></td>
                    <td className="p-2.5">{c.phone || '-'} · {c.credit_period_days}d</td>
                    <td className="p-2.5 text-right">{formatLkr(c.credit_limit_cents)}</td>
                    <td className={`p-2.5 text-right font-extrabold ${c.outstanding_balance_cents > 0 ? 'text-[#DC2626]' : 'text-[#16A34A]'}`}>{formatLkr(c.outstanding_balance_cents)}</td>
                    <td className="p-2.5 text-right space-x-1.5 whitespace-nowrap">
                      <button type="button" onClick={() => { setCustForm({ id: c.id, name: c.name, phone: c.phone, address: c.address, limitStr: (c.credit_limit_cents / 100).toFixed(2), periodDays: String(c.credit_period_days), notes: c.notes || '' }); setCustOpen(true); }} className="rounded border px-2 py-1 font-semibold">Edit</button>
                      {c.outstanding_balance_cents > 0 && (
                        <>
                          <button type="button" onClick={() => { setRepayCust(c); setRepayAmtStr((c.outstanding_balance_cents / 100).toFixed(2)); setRepayRef(''); }} className="rounded bg-[#16A34A] px-2.5 py-1 font-bold text-white">Record Repayment</button>
                          {waUrl && <a href={waUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded bg-emerald-50 border border-emerald-200 px-2 py-1 font-bold text-emerald-700"><MessageCircle className="h-3 w-3" /> WA</a>}
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="rounded-xl bg-white border border-slate-200 p-4 overflow-x-auto">
          <h3 className="font-bold text-[#172554] mb-2">Recent Credit Repayments (Tracked Separately from Sales Revenue)</h3>
          <table className="w-full">
            <thead className="bg-slate-50 border-b text-left"><tr><th className="p-2">Receipt</th><th className="p-2">Customer</th><th className="p-2">Method</th><th className="p-2 text-right">Amount</th><th className="p-2 text-right">New Balance</th><th className="p-2 text-right">Receipt Print</th></tr></thead>
            <tbody className="divide-y">
              {creditPayments.map((p) => (
                <tr key={p.id}>
                  <td className="p-2 font-bold text-[#172554]">{p.receipt_number}</td>
                  <td className="p-2">{p.customer_name}</td>
                  <td className="p-2">{p.method}</td>
                  <td className="p-2 text-right font-bold text-[#16A34A]">{formatLkr(p.amount_cents)}</td>
                  <td className="p-2 text-right">{formatLkr(p.new_balance_cents)}</td>
                  <td className="p-2 text-right"><button type="button" onClick={() => onOpenPaymentDoc(p)} className="inline-flex items-center gap-1 rounded bg-[#172554] px-2.5 py-1 font-bold text-white"><FileText className="h-3 w-3" /> Receipt / Print</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {custOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const id = custForm.id || `cust-${crypto.randomUUID()}`;
                const now = new Date().toISOString();
                const { error } = await supabase.from('customers_sync').upsert({
                  id, name: custForm.name.trim(), phone: custForm.phone.trim(), address: custForm.address.trim(),
                  notes: custForm.notes.trim(), credit_limit_cents: toCents(custForm.limitStr),
                  credit_period_days: Number(custForm.periodDays || 30), is_active: true, updated_at: now,
                });
                if (error) onStatus(error.message);
                else {
                  setCustOpen(false);
                  onStatus(`Customer "${custForm.name}" saved & syncing.`);
                  await onRefresh();
                }
              }}
              className="w-full max-w-md rounded-2xl bg-white p-5 space-y-3 shadow-2xl"
            >
              <h3 className="text-sm font-extrabold text-[#172554]">{custForm.id ? 'Edit Customer' : 'Add Customer'}</h3>
              <input required placeholder="Customer Name" value={custForm.name} onChange={(e) => setCustForm({ ...custForm, name: e.target.value })} className="w-full rounded-lg border px-3 py-2" />
              <input placeholder="Phone / WhatsApp" value={custForm.phone} onChange={(e) => setCustForm({ ...custForm, phone: e.target.value })} className="w-full rounded-lg border px-3 py-2" />
              <input placeholder="Address" value={custForm.address} onChange={(e) => setCustForm({ ...custForm, address: e.target.value })} className="w-full rounded-lg border px-3 py-2" />
              <div className="grid grid-cols-2 gap-2">
                <div><label className="font-semibold">Credit Limit (LKR)</label><input type="number" step="0.01" value={custForm.limitStr} onChange={(e) => setCustForm({ ...custForm, limitStr: e.target.value })} className="w-full rounded-lg border px-2.5 py-2 mt-1" /></div>
                <div><label className="font-semibold">Period (Days)</label><input type="number" value={custForm.periodDays} onChange={(e) => setCustForm({ ...custForm, periodDays: e.target.value })} className="w-full rounded-lg border px-2.5 py-2 mt-1" /></div>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setCustOpen(false)} className="rounded-lg border px-4 py-2">Cancel</button>
                <button type="submit" className="rounded-lg bg-[#DB2777] px-4 py-2 font-bold text-white">Save Customer</button>
              </div>
            </form>
          </div>
        )}

        {repayCust && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                try {
                  const { error } = await supabase.rpc('record_web_customer_payment_v9', {
                    p_customer_id: repayCust.id,
                    p_amount_cents: toCents(repayAmtStr),
                    p_method: repayMethod,
                    p_reference: repayRef,
                    p_sale_id: null,
                    p_notes: 'Web Admin Credit Repayment',
                    p_idempotency_key: `cp-${repayCust.id}-${Date.now()}`,
                  });
                  if (error) throw error;
                  setRepayCust(null);
                  onStatus('Credit repayment recorded & synced.');
                  await onRefresh();
                } catch (err) {
                  onStatus(err instanceof Error ? err.message : 'Repayment failed');
                } finally {
                  setBusy(false);
                }
              }}
              className="w-full max-w-md rounded-2xl bg-white p-5 space-y-3 shadow-2xl"
            >
              <h3 className="text-sm font-extrabold text-[#172554]">Record Credit Repayment — {repayCust.name}</h3>
              <p className="text-slate-500">Outstanding: <strong className="text-[#DC2626]">{formatLkr(repayCust.outstanding_balance_cents)}</strong></p>
              <input required type="number" step="0.01" min="0.01" value={repayAmtStr} onChange={(e) => setRepayAmtStr(e.target.value)} className="w-full rounded-lg border px-3 py-2 font-bold" />
              <div className="grid grid-cols-2 gap-2">
                <select value={repayMethod} onChange={(e) => setRepayMethod(e.target.value as typeof repayMethod)} className="rounded-lg border px-2.5 py-2">
                  <option value="CASH">Cash</option>
                  <option value="CARD">Card</option>
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                </select>
                <input placeholder="Reference" value={repayRef} onChange={(e) => setRepayRef(e.target.value)} className="rounded-lg border px-2.5 py-2" />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setRepayCust(null)} className="rounded-lg border px-4 py-2">Cancel</button>
                <button type="submit" disabled={busy} className="rounded-lg bg-[#16A34A] px-4 py-2 font-bold text-white">Confirm Payment</button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  if (section === 'SUPPLIERS') {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const id = supForm.id || `sup-${crypto.randomUUID()}`;
            const now = new Date().toISOString();
            const { error } = await supabase.from('suppliers_sync').upsert({
              id, name: supForm.name.trim(), phone: supForm.phone.trim(), address: supForm.address.trim(),
              email: supForm.email.trim(), notes: supForm.notes.trim(), is_active: true, updated_at: now,
            });
            if (error) onStatus(error.message);
            else {
              setSupForm({ id: '', name: '', phone: '', address: '', email: '', notes: '' });
              onStatus(`Supplier "${supForm.name}" saved & syncing.`);
              await onRefresh();
            }
          }}
          className="rounded-xl bg-white border border-slate-200 p-4 space-y-2.5 h-fit"
        >
          <h3 className="text-sm font-extrabold text-[#172554]">{supForm.id ? 'Edit Supplier' : 'Add Supplier'}</h3>
          <input required placeholder="Supplier Name" value={supForm.name} onChange={(e) => setSupForm({ ...supForm, name: e.target.value })} className="w-full rounded-lg border px-3 py-2" />
          <input placeholder="Phone" value={supForm.phone} onChange={(e) => setSupForm({ ...supForm, phone: e.target.value })} className="w-full rounded-lg border px-3 py-2" />
          <input placeholder="Address" value={supForm.address} onChange={(e) => setSupForm({ ...supForm, address: e.target.value })} className="w-full rounded-lg border px-3 py-2" />
          <input placeholder="Email" value={supForm.email} onChange={(e) => setSupForm({ ...supForm, email: e.target.value })} className="w-full rounded-lg border px-3 py-2" />
          <button type="submit" className="rounded-lg bg-[#DB2777] px-4 py-2 font-bold text-white">Save Supplier</button>
        </form>
        <div className="rounded-xl bg-white border border-slate-200 p-4">
          <h3 className="text-sm font-extrabold text-[#172554] mb-2">Suppliers ({suppliers.length})</h3>
          <div className="divide-y">
            {suppliers.map((s) => (
              <div key={s.id} className="py-2 flex items-center justify-between">
                <div><strong>{s.name}</strong> · {s.phone || '-'}<div className="text-slate-500">{s.address}</div></div>
                <button type="button" onClick={() => setSupForm({ id: s.id, name: s.name, phone: s.phone, address: s.address, email: s.email, notes: s.notes })} className="rounded border px-2 py-1 font-semibold">Edit</button>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (section === 'EXPENSES') {
    const activeShift = cashShifts.find((s) => s.status === 'OPEN') || null;
    const shiftMoves = activeShift ? cashMovements.filter((m) => m.shift_id === activeShift.id) : [];
    const shiftIn = shiftMoves.filter((m) => m.type === 'CASH_IN').reduce((a, m) => a + Number(m.amount_cents || 0), 0);
    const shiftOut = shiftMoves.filter((m) => m.type === 'CASH_OUT').reduce((a, m) => a + Number(m.amount_cents || 0), 0);
    const shiftStartIso = activeShift ? activeShift.opened_at : '';
    const cashSalesToday = activeShift
      ? sales
          .filter((s) => s.created_at >= shiftStartIso && s.status !== 'VOIDED' && (s.payment_method === 'CASH' || s.payment_method === 'SPLIT'))
          .reduce((a, s) => a + Number(s.paid_amount_cents || 0), 0)
      : 0;
    const estExpectedCash = activeShift ? Number(activeShift.opening_cash_cents) + cashSalesToday + shiftIn - shiftOut : 0;

    return (
      <div className="space-y-4 text-xs">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-3">
            <h3 className="text-sm font-extrabold text-[#172554]">Cash Register Shift Control</h3>
            {!activeShift ? (
              <div className="space-y-2.5">
                <p className="text-slate-500">No open shift synced. Open a cashier shift below:</p>
                <div className="flex gap-2">
                  <input type="number" value={openingCash} onChange={(e) => setOpeningCash(e.target.value)} placeholder="Opening Cash LKR" className="flex-1 rounded-lg border px-3 py-2 font-bold" />
                  <button
                    type="button"
                    onClick={async () => {
                      const now = new Date().toISOString();
                      const openCents = toCents(openingCash || '0');
                      const { error } = await supabase.from('cash_shifts_sync').insert({
                        id: `sh-${crypto.randomUUID()}`,
                        user_id: currentUserLabel,
                        user_name: currentUserLabel,
                        counter_number: settings?.counter_number || 'Counter 1',
                        status: 'OPEN',
                        opening_cash_cents: openCents,
                        expected_cash_cents: openCents,
                        opened_at: now,
                        updated_at: now,
                      });
                      if (error) onStatus(error.message.includes('PGRST205') ? 'Run migration 007 in Supabase SQL Editor first to sync Cash Shifts.' : error.message);
                      else {
                        onStatus('Cashier shift opened & syncing to Shop PC.');
                        await onRefresh();
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#16A34A] px-4 py-2 font-bold text-white"
                  >
                    <Unlock className="h-3.5 w-3.5" /> Open Shift
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 flex justify-between items-center">
                  <div>
                    <div className="font-bold text-[#16A34A]">SHIFT OPEN — {activeShift.counter_number} ({activeShift.user_name})</div>
                    <div className="text-slate-600">Opening: {formatLkr(activeShift.opening_cash_cents)} · Expected: {formatLkr(estExpectedCash)}</div>
                  </div>
                  <div className="text-slate-500">{new Date(activeShift.opened_at).toLocaleTimeString()}</div>
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setMoveType('CASH_IN')} className={`flex-1 py-1.5 rounded border font-bold ${moveType === 'CASH_IN' ? 'bg-[#172554] text-white' : 'bg-white'}`}>
                    <ArrowDownLeft className="h-3.5 w-3.5 inline mr-1" /> Cash In
                  </button>
                  <button type="button" onClick={() => setMoveType('CASH_OUT')} className={`flex-1 py-1.5 rounded border font-bold ${moveType === 'CASH_OUT' ? 'bg-[#DB2777] text-white' : 'bg-white'}`}>
                    <ArrowUpRight className="h-3.5 w-3.5 inline mr-1" /> Cash Out
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <input type="number" placeholder="Amount LKR" value={moveAmt} onChange={(e) => setMoveAmt(e.target.value)} className="rounded border px-2.5 py-1.5" />
                  <input placeholder="Reason" value={moveReason} onChange={(e) => setMoveReason(e.target.value)} className="rounded border px-2.5 py-1.5" />
                  <button
                    type="button"
                    onClick={async () => {
                      if (!moveAmt || !moveReason) return;
                      const { error } = await supabase.from('cash_movements_sync').insert({
                        id: `cm-${crypto.randomUUID()}`,
                        shift_id: activeShift.id,
                        type: moveType,
                        amount_cents: toCents(moveAmt),
                        reason: moveReason.trim(),
                        recorded_by: currentUserLabel,
                        created_at: new Date().toISOString(),
                      });
                      if (error) onStatus(error.message);
                      else {
                        setMoveAmt('');
                        setMoveReason('');
                        onStatus(`${moveType} recorded cleanly.`);
                        await onRefresh();
                      }
                    }}
                    className="rounded bg-slate-800 px-3 py-1.5 font-bold text-white"
                  >
                    Save Movement
                  </button>
                </div>
                <div className="flex gap-2 pt-2 border-t border-slate-100">
                  <input type="number" placeholder="Actual Counted Cash LKR" value={closingCash} onChange={(e) => setClosingCash(e.target.value)} className="flex-1 rounded border px-3 py-2 font-bold" />
                  <button
                    type="button"
                    onClick={async () => {
                      const actual = toCents(closingCash || '0');
                      const now = new Date().toISOString();
                      const { error } = await supabase
                        .from('cash_shifts_sync')
                        .update({
                          status: 'CLOSED',
                          expected_cash_cents: estExpectedCash,
                          actual_cash_cents: actual,
                          variance_cents: actual - estExpectedCash,
                          closed_at: now,
                          version: (activeShift.version || 1) + 1,
                          updated_at: now,
                        })
                        .eq('id', activeShift.id);
                      if (error) onStatus(error.message);
                      else {
                        setClosingCash('');
                        onStatus(`Shift closed. Variance: ${formatLkr(actual - estExpectedCash)}`);
                        await onRefresh();
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#DC2626] px-4 py-2 font-bold text-white"
                  >
                    <Lock className="h-3.5 w-3.5" /> Close Shift
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="rounded-xl bg-white border border-slate-200 p-4 overflow-x-auto">
            <h3 className="text-sm font-extrabold text-[#172554] mb-2">Recent Shift History ({cashShifts.length})</h3>
            <table className="w-full">
              <thead className="bg-slate-50 border-b text-left">
                <tr><th className="p-2">Staff</th><th className="p-2">Status</th><th className="p-2 text-right">Opening</th><th className="p-2 text-right">Variance</th></tr>
              </thead>
              <tbody className="divide-y">
                {cashShifts.slice(0, 8).map((sh) => (
                  <tr key={sh.id}>
                    <td className="p-2 font-semibold">{sh.user_name} ({sh.counter_number})</td>
                    <td className="p-2 font-bold">{sh.status}</td>
                    <td className="p-2 text-right">{formatLkr(sh.opening_cash_cents)}</td>
                    <td className={`p-2 text-right font-bold ${(sh.variance_cents ?? 0) < 0 ? 'text-[#DC2626]' : 'text-[#16A34A]'}`}>
                      {sh.variance_cents !== null && sh.variance_cents !== undefined ? formatLkr(sh.variance_cents) : '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const now = new Date().toISOString();
            const { error } = await supabase.from('expenses_sync').insert({
              id: `exp-${crypto.randomUUID()}`,
              category: expForm.category,
              description: expForm.description.trim(),
              amount_cents: toCents(expForm.amountStr),
              payment_method: expForm.payment_method,
              recorded_by: currentUserLabel,
              expense_date: expForm.expense_date,
              created_at: now,
              updated_at: now,
            });
            if (error) onStatus(error.message);
            else {
              setExpForm({ ...expForm, description: '', amountStr: '' });
              onStatus('Expense recorded & syncing to Shop PC.');
              await onRefresh();
            }
          }}
          className="rounded-xl bg-white border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-5 gap-2 items-end"
        >
          <div>
            <label className="font-semibold">Category</label>
            <select value={expForm.category} onChange={(e) => setExpForm({ ...expForm, category: e.target.value })} className="w-full rounded-lg border px-2 py-2 mt-1">
              {['Utilities', 'Rent', 'Paper & Ink', 'Transport', 'Maintenance', 'Staff Welfare', 'Other'].map((c) => <option key={c}>{c}</option>)}
            </select>
          </div>
          <div className="sm:col-span-2"><label className="font-semibold">Description</label><input required value={expForm.description} onChange={(e) => setExpForm({ ...expForm, description: e.target.value })} className="w-full rounded-lg border px-2.5 py-2 mt-1" /></div>
          <div><label className="font-semibold">Amount (LKR)</label><input required type="number" step="0.01" min="1" value={expForm.amountStr} onChange={(e) => setExpForm({ ...expForm, amountStr: e.target.value })} className="w-full rounded-lg border px-2.5 py-2 mt-1" /></div>
          <button type="submit" className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#DB2777] py-2 font-bold text-white"><Wallet className="h-3.5 w-3.5" /> Add Expense</button>
        </form>

        <div className="rounded-xl bg-white border border-slate-200 overflow-x-auto">
          <table className="w-full">
            <thead className="bg-slate-50 border-b text-left"><tr><th className="p-2.5">Date</th><th className="p-2.5">Category</th><th className="p-2.5">Description</th><th className="p-2.5">By</th><th className="p-2.5 text-right">Amount</th></tr></thead>
            <tbody className="divide-y">
              {expenses.map((ex) => (
                <tr key={ex.id}><td className="p-2.5">{ex.expense_date}</td><td className="p-2.5 font-bold">{ex.category}</td><td className="p-2.5">{ex.description}</td><td className="p-2.5">{ex.recorded_by}</td><td className="p-2.5 text-right font-bold text-[#DC2626]">{formatLkr(ex.amount_cents)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (section === 'REPORTS') {
    const rawCols = reportData.rows.length > 0 ? Object.keys(reportData.rows[0]!) : [];
    const cols = rawCols.filter((c) => !hideConfidentialProfit || !['profit_cents', 'gross_profit_cents', 'cost_value_cents'].includes(c));
    const safeRows = !hideConfidentialProfit
      ? reportData.rows
      : reportData.rows.map((r) => {
          const copy: Record<string, unknown> = {};
          for (const c of cols) copy[c] = r[c];
          return copy;
        });
    const applyRangePreset = (type: 'TODAY' | 'WEEK' | 'MONTH' | '3M') => {
      const now = new Date();
      const today = now.toISOString().slice(0, 10);
      setRepTo(today);
      if (type === 'TODAY') setRepFrom(today);
      else if (type === 'WEEK') setRepFrom(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6).toISOString().slice(0, 10));
      else if (type === 'MONTH') setRepFrom(new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10));
      else setRepFrom(new Date(now.getFullYear(), now.getMonth() - 2, 1).toISOString().slice(0, 10));
    };

    return (
      <div className="space-y-4 text-xs">
        <div className="rounded-xl bg-white border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2 items-center">
            <select value={repType} onChange={(e) => setRepType(e.target.value)} className="rounded-lg border px-2.5 py-2 font-bold text-[#172554]">
              <option value="MONTHLY_COMPARISON">Last 3 Months / Monthly Comparison</option>
              <option value="SALES_SUMMARY">Sales &amp; Profit Summary</option>
              <option value="CATEGORY_SALES">Category-wise Sales &amp; Profit</option>
              <option value="CREDIT_AGING">Customer Credit Aging</option>
              <option value="CREDIT_PAYMENTS">Credit Repayments Collected</option>
              <option value="STOCK_VALUATION">Stock Valuation</option>
              <option value="STOCK_MOVEMENTS">Stock Movements</option>
              <option value="EXPENSES">Expenses</option>
            </select>
            {(['TODAY', 'WEEK', 'MONTH', '3M'] as const).map((p) => (
              <button key={p} type="button" onClick={() => applyRangePreset(p)} className="rounded-lg bg-slate-100 px-2.5 py-1.5 font-bold hover:bg-slate-200">{p}</button>
            ))}
            <input type="date" value={repFrom} onChange={(e) => setRepFrom(e.target.value)} className="rounded-lg border px-2 py-1.5" />
            <input type="date" value={repTo} onChange={(e) => setRepTo(e.target.value)} className="rounded-lg border px-2 py-1.5" />
          </div>
          <div className="flex gap-1.5">
            <button type="button" onClick={() => exportRowsToFile(`Frency-${repType}`, safeRows, 'csv')} className="inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 font-bold"><Download className="h-3.5 w-3.5" /> CSV</button>
            <button type="button" onClick={() => exportRowsToFile(`Frency-${repType}`, safeRows, 'xlsx')} className="inline-flex items-center gap-1 rounded-lg bg-[#16A34A] px-3 py-1.5 font-bold text-white"><Download className="h-3.5 w-3.5" /> Excel</button>
            <button
              type="button"
              onClick={() => printHtmlWindow(`<html><head><title>${repType}</title><style>body{font-family:sans-serif;padding:24px}table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #cbd5e1;padding:6px;text-align:left}</style></head><body><h2>Frency World — ${repType}</h2><p>${repFrom} to ${repTo}</p><table><thead><tr>${cols.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${safeRows.map((r) => `<tr>${cols.map((c) => `<td>${c.endsWith('_cents') ? formatLkr(Number(r[c])) : String(r[c] ?? '-')}</td>`).join('')}</tr>`).join('')}</tbody></table></body></html>`)}
              className="inline-flex items-center gap-1 rounded-lg bg-[#172554] px-3 py-1.5 font-bold text-white"
            >
              <Printer className="h-3.5 w-3.5" /> PDF / Print
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          <div className="rounded-lg bg-white border p-3"><div className="text-slate-500">Sales ({reportData.summary.bills})</div><div className="text-sm font-extrabold">{formatLkr(reportData.summary.salesCents)}</div></div>
          <div className="rounded-lg bg-white border p-3"><div className="text-slate-500">Discounts</div><div className="text-sm font-extrabold text-[#DB2777]">{formatLkr(reportData.summary.discountsCents)}</div></div>
          {!hideConfidentialProfit && <div className="rounded-lg bg-white border p-3"><div className="text-slate-500">Gross Profit</div><div className="text-sm font-extrabold text-[#16A34A]">{formatLkr(reportData.summary.profitCents)}</div></div>}
          <div className="rounded-lg bg-white border p-3"><div className="text-slate-500">Expenses</div><div className="text-sm font-extrabold text-[#DC2626]">{formatLkr(reportData.summary.expensesCents)}</div></div>
          {!hideConfidentialProfit && <div className="rounded-lg bg-white border p-3"><div className="text-slate-500">Net Profit</div><div className="text-sm font-extrabold text-[#172554]">{formatLkr(reportData.summary.profitCents - reportData.summary.expensesCents)}</div></div>}
          <div className="rounded-lg bg-white border p-3"><div className="text-slate-500">Credit Collected</div><div className="text-sm font-extrabold text-[#16A34A]">{formatLkr(reportData.summary.creditCollectedCents)}</div></div>
        </div>

        <div className="rounded-xl bg-white border border-slate-200 overflow-x-auto">
          <table className="w-full">
            <thead className="bg-slate-50 border-b text-left">
              <tr>{cols.map((c) => <th key={c} className="p-2.5">{c.replace(/_cents$/, '').replace(/_/g, ' ').toUpperCase()}</th>)}</tr>
            </thead>
            <tbody className="divide-y">
              {safeRows.map((r, i) => (
                <tr key={i}>
                  {cols.map((c) => <td key={c} className="p-2.5">{c.endsWith('_cents') ? formatLkr(Number(r[c])) : String(r[c] ?? '-')}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (section === 'STAFF') {
    return (
      <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-4 text-xs">
        <h3 className="text-sm font-extrabold text-[#172554] flex items-center gap-2"><Users className="h-4 w-4 text-[#DB2777]" /> Remote Staff Accounts &amp; Permissions Control</h3>
        {staff.map((st) => (
          <div key={st.id} className="rounded-xl border border-slate-200 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-extrabold text-sm text-[#172554]">{st.full_name} ({st.username})</div>
                <div className="text-slate-500">Last Login: {st.last_login_at ? new Date(st.last_login_at).toLocaleString() : 'Never'}</div>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={st.role}
                  onChange={async (e) => {
                    await supabase.from('staff_accounts_sync').update({ role: e.target.value as Role, version: (st.version || 1) + 1, updated_at: new Date().toISOString() }).eq('id', st.id);
                    onStatus(`Updated role for ${st.full_name}. Syncing to Shop PC.`);
                    await onRefresh();
                  }}
                  className="rounded-lg border px-2 py-1 font-bold"
                >
                  <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                  <option value="SUPERVISOR">SUPERVISOR</option>
                  <option value="CASHIER">CASHIER</option>
                </select>
                <button
                  type="button"
                  onClick={async () => {
                    await supabase.from('staff_accounts_sync').update({ is_active: !st.is_active, version: (st.version || 1) + 1, updated_at: new Date().toISOString() }).eq('id', st.id);
                    onStatus(`${st.full_name} ${!st.is_active ? 'enabled' : 'disabled'}. Shop PC will enforce on next sync.`);
                    await onRefresh();
                  }}
                  className={`rounded-lg px-3 py-1.5 font-bold text-white ${st.is_active ? 'bg-[#16A34A]' : 'bg-[#DC2626]'}`}
                >
                  {st.is_active ? 'Active' : 'Disabled'}
                </button>
              </div>
            </div>
            {st.role !== 'SUPER_ADMIN' && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-2 border-t">
                {WEB_PERMISSIONS.map((perm) => {
                  const has = (st.permissions_json || []).includes(perm);
                  return (
                    <label key={perm} className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={has}
                        onChange={async (e) => {
                          const nextPerms = e.target.checked
                            ? Array.from(new Set([...(st.permissions_json || []), perm]))
                            : (st.permissions_json || []).filter((x) => x !== perm);
                          await supabase.from('staff_accounts_sync').update({ permissions_json: nextPerms, version: (st.version || 1) + 1, updated_at: new Date().toISOString() }).eq('id', st.id);
                          await onRefresh();
                        }}
                      />
                      <span className="truncate">{perm}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        ))}
      </div>
    );
  }

  if (section === 'SETTINGS' && effectiveSettings) {
    const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => setSetDraft({ ...effectiveSettings, logo_data_url: String(reader.result) });
      reader.readAsDataURL(file);
    };

    return (
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const now = new Date().toISOString();
          const payload: Record<string, unknown> = {
            ...effectiveSettings,
            id: 'default',
            version: (effectiveSettings.version || 1) + 1,
            updated_at: now,
          };
          let { error } = await supabase.from('business_settings_sync').upsert(payload);
          if (error && (error.message.includes('PGRST204') || error.code === 'PGRST204')) {
            for (const k of [
              'counter_number', 'default_receipt_printer', 'default_a4_printer', 'default_label_printer',
              'open_cash_drawer_on_cash', 'auto_cut_receipt', 'backup_retention_daily', 'backup_retention_weekly',
              'backup_retention_monthly', 'storage_warning_threshold_percent',
            ]) {
              delete payload[k];
            }
            ({ error } = await supabase.from('business_settings_sync').upsert(payload));
          }
          if (error) onStatus(error.message);
          else {
            setSetDraft(null);
            onStatus('Business & Template Settings saved & syncing back to Shop PC.');
            await onRefresh();
          }
        }}
        className="rounded-xl bg-white border border-slate-200 p-5 space-y-4 text-xs max-w-4xl"
      >
        <h3 className="text-sm font-extrabold text-[#172554]">Remote Business Settings, Branding &amp; Document Templates</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div><label className="font-semibold">Business Name</label><input value={effectiveSettings.business_name} onChange={(e) => setSetDraft({ ...effectiveSettings, business_name: e.target.value })} className="w-full rounded-lg border px-2.5 py-2 mt-1" /></div>
          <div><label className="font-semibold">Business Category</label><input value={effectiveSettings.business_category} onChange={(e) => setSetDraft({ ...effectiveSettings, business_category: e.target.value })} className="w-full rounded-lg border px-2.5 py-2 mt-1" /></div>
          <div className="sm:col-span-2"><label className="font-semibold">Address</label><input value={effectiveSettings.address} onChange={(e) => setSetDraft({ ...effectiveSettings, address: e.target.value })} className="w-full rounded-lg border px-2.5 py-2 mt-1" /></div>
          <div><label className="font-semibold">Phone</label><input value={effectiveSettings.phone} onChange={(e) => setSetDraft({ ...effectiveSettings, phone: e.target.value })} className="w-full rounded-lg border px-2.5 py-2 mt-1" /></div>
          <div><label className="font-semibold">WhatsApp</label><input value={effectiveSettings.whatsapp} onChange={(e) => setSetDraft({ ...effectiveSettings, whatsapp: e.target.value })} className="w-full rounded-lg border px-2.5 py-2 mt-1" /></div>
          <div>
            <label className="font-semibold">Shop Logo Upload</label>
            <label className="mt-1 flex items-center gap-2 rounded-lg border border-dashed border-slate-300 px-3 py-2 cursor-pointer hover:bg-slate-50">
              <Upload className="h-4 w-4 text-[#DB2777]" />
              <span>{effectiveSettings.logo_data_url ? 'Logo Uploaded (Replace)' : 'Upload Shop Logo (PNG/JPG)'}</span>
              <input type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
            </label>
          </div>
          <div><label className="font-semibold">Counter Number</label><input value={effectiveSettings.counter_number || 'Counter 1'} onChange={(e) => setSetDraft({ ...effectiveSettings, counter_number: e.target.value })} className="w-full rounded-lg border px-2.5 py-2 mt-1" /></div>
          <div><label className="font-semibold">Cashier Max Discount (%)</label><input type="number" value={effectiveSettings.cashier_max_discount_percent} onChange={(e) => setSetDraft({ ...effectiveSettings, cashier_max_discount_percent: Number(e.target.value) })} className="w-full rounded-lg border px-2.5 py-2 mt-1" /></div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className="font-semibold">Receipt Prefix</label><input value={effectiveSettings.receipt_prefix || 'FW'} onChange={(e) => setSetDraft({ ...effectiveSettings, receipt_prefix: e.target.value })} className="w-full rounded-lg border px-2.5 py-2 mt-1" /></div>
            <div><label className="font-semibold">Invoice Prefix</label><input value={effectiveSettings.invoice_prefix || 'INV'} onChange={(e) => setSetDraft({ ...effectiveSettings, invoice_prefix: e.target.value })} className="w-full rounded-lg border px-2.5 py-2 mt-1" /></div>
          </div>
          <div>
            <label className="font-semibold">Default Receipt Paper</label>
            <select value={effectiveSettings.default_paper_size || '80mm'} onChange={(e) => setSetDraft({ ...effectiveSettings, default_paper_size: e.target.value as '58mm' | '80mm' })} className="w-full rounded-lg border px-2.5 py-2 mt-1">
              <option value="80mm">80mm Thermal</option>
              <option value="58mm">58mm Thermal</option>
            </select>
          </div>
          <div><label className="font-semibold">Receipt Footer</label><input value={effectiveSettings.receipt_footer_message || ''} onChange={(e) => setSetDraft({ ...effectiveSettings, receipt_footer_message: e.target.value })} className="w-full rounded-lg border px-2.5 py-2 mt-1" /></div>
          <div className="sm:col-span-2"><label className="font-semibold">Return Policy</label><input value={effectiveSettings.return_policy_text || ''} onChange={(e) => setSetDraft({ ...effectiveSettings, return_policy_text: e.target.value })} className="w-full rounded-lg border px-2.5 py-2 mt-1" /></div>
          <div className="sm:col-span-2"><label className="font-semibold">Invoice Terms</label><input value={effectiveSettings.invoice_terms_text || ''} onChange={(e) => setSetDraft({ ...effectiveSettings, invoice_terms_text: e.target.value })} className="w-full rounded-lg border px-2.5 py-2 mt-1" /></div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
          <div><label className="font-semibold">Daily Backups Kept</label><input type="number" min={1} value={effectiveSettings.backup_retention_daily ?? 7} onChange={(e) => setSetDraft({ ...effectiveSettings, backup_retention_daily: Number(e.target.value || 7) })} className="w-full rounded-lg border px-2.5 py-1.5 mt-1" /></div>
          <div><label className="font-semibold">Weekly Backups Kept</label><input type="number" min={1} value={effectiveSettings.backup_retention_weekly ?? 4} onChange={(e) => setSetDraft({ ...effectiveSettings, backup_retention_weekly: Number(e.target.value || 4) })} className="w-full rounded-lg border px-2.5 py-1.5 mt-1" /></div>
          <div><label className="font-semibold">Monthly Backups Kept</label><input type="number" min={1} value={effectiveSettings.backup_retention_monthly ?? 3} onChange={(e) => setSetDraft({ ...effectiveSettings, backup_retention_monthly: Number(e.target.value || 3) })} className="w-full rounded-lg border px-2.5 py-1.5 mt-1" /></div>
          <div><label className="font-semibold">Storage Alert (%)</label><input type="number" min={50} max={98} value={effectiveSettings.storage_warning_threshold_percent ?? 85} onChange={(e) => setSetDraft({ ...effectiveSettings, storage_warning_threshold_percent: Number(e.target.value || 85) })} className="w-full rounded-lg border px-2.5 py-1.5 mt-1" /></div>
        </div>
        <div className="flex flex-wrap gap-4">
          <label className="inline-flex items-center gap-2 font-semibold"><input type="checkbox" checked={Boolean(effectiveSettings.enable_credit_sales)} onChange={(e) => setSetDraft({ ...effectiveSettings, enable_credit_sales: e.target.checked })} /> Enable Credit Sales</label>
          <label className="inline-flex items-center gap-2 font-semibold"><input type="checkbox" checked={Boolean(effectiveSettings.enable_split_payments)} onChange={(e) => setSetDraft({ ...effectiveSettings, enable_split_payments: e.target.checked })} /> Enable Split Payments</label>
          <label className="inline-flex items-center gap-2 font-semibold"><input type="checkbox" checked={effectiveSettings.print_receipt_logo !== false} onChange={(e) => setSetDraft({ ...effectiveSettings, print_receipt_logo: e.target.checked })} /> Print Logo on Thermal Receipt</label>
        </div>
        <button type="submit" className="rounded-lg bg-[#DB2777] px-5 py-2.5 font-bold text-white">Save &amp; Push to Shop PC</button>
      </form>
    );
  }

  // OPERATIONS (Remote Print Queue, Conflicts, Devices, Backups, Supabase Usage, Audits, 2FA MFA)
  const fetchSupaUsage = async () => {
    const { data, error } = await supabase.rpc('get_supabase_storage_stats');
    if (error) onStatus(error.message);
    else setSupaUsage(data as typeof supaUsage);
  };
  const dbPct = supaUsage ? Math.round((supaUsage.db_bytes / Math.max(1, supaUsage.db_quota_bytes)) * 100) : 0;
  const stPct = supaUsage ? Math.round((supaUsage.storage_bytes / Math.max(1, supaUsage.storage_quota_bytes)) * 100) : 0;
  const maxPct = Math.max(dbPct, stPct);

  return (
    <div className="space-y-4 text-xs">
      <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-[#172554]">Supabase Usage &amp; Storage Policy Monitor</h3>
            <p className="text-slate-500">Full SQLite backups remain compressed locally; Supabase stores structured sync data + compressed WebP thumbnails only.</p>
          </div>
          <button type="button" onClick={() => void fetchSupaUsage()} className="rounded-lg bg-[#172554] px-3 py-1.5 font-bold text-white">
            Measure Cloud Usage
          </button>
        </div>
        {supaUsage && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
            <div className="rounded-lg bg-slate-50 p-2.5 border">
              <div className="text-slate-500">PostgreSQL Database</div>
              <div className="font-extrabold text-[#172554]">{(supaUsage.db_bytes / (1024 * 1024)).toFixed(2)} MB / 500 MB</div>
              <div className="text-[11px]">{dbPct}% of reference tier</div>
            </div>
            <div className="rounded-lg bg-slate-50 p-2.5 border">
              <div className="text-slate-500">Thumbnail Bucket</div>
              <div className="font-extrabold text-[#172554]">{(supaUsage.storage_bytes / 1024).toFixed(1)} KB ({supaUsage.storage_object_count} WebP)</div>
              <div className="text-[11px]">{stPct}% of 1 GB limit</div>
            </div>
            <div className="rounded-lg bg-slate-50 p-2.5 border">
              <div className="text-slate-500">Synced Business Rows</div>
              <div className="font-extrabold text-[#172554]">{supaUsage.sales_count} sales · {supaUsage.products_count} prods</div>
            </div>
            <div className={`rounded-lg p-2.5 border font-bold ${maxPct >= 95 ? 'bg-red-50 text-[#DC2626]' : maxPct >= 85 ? 'bg-amber-50 text-[#D97706]' : maxPct >= 70 ? 'bg-yellow-50 text-amber-800' : 'bg-emerald-50 text-[#16A34A]'}`}>
              Threshold Alert: {maxPct >= 95 ? 'CRITICAL (>=95%)' : maxPct >= 85 ? 'WARNING (>=85%)' : maxPct >= 70 ? 'NOTICE (>=70%)' : `OK (${maxPct}%)`}
            </div>
          </div>
        )}
      </div>

      {conflicts.filter((c) => c.resolution_status === 'OPEN').length > 0 && (
        <div className="rounded-xl bg-amber-50 border border-amber-300 p-4 space-y-2">
          <h3 className="text-sm font-extrabold text-amber-900 flex items-center gap-2"><AlertTriangle className="h-4 w-4 text-[#D97706]" /> Bidirectional Sync Conflicts</h3>
          {conflicts.filter((c) => c.resolution_status === 'OPEN').map((c) => (
            <div key={c.id} className="rounded-lg bg-white border p-3 flex flex-wrap justify-between gap-2">
              <div><strong>{c.entity_type}: {c.entity_label}</strong> (Shop v{c.local_version} vs Web v{c.remote_version})</div>
              <div className="flex gap-2">
                <button type="button" onClick={async () => { await supabase.from('sync_conflicts_sync').update({ resolution_status: 'RESOLVED_REMOTE', resolved_by: 'Web Admin', resolved_at: new Date().toISOString() }).eq('id', c.id); await onRefresh(); }} className="rounded bg-[#DB2777] px-2.5 py-1 font-bold text-white">Keep Web Admin</button>
                <button type="button" onClick={async () => { await supabase.from('sync_conflicts_sync').update({ resolution_status: 'RESOLVED_LOCAL', resolved_by: 'Web Admin', resolved_at: new Date().toISOString() }).eq('id', c.id); await onRefresh(); }} className="rounded bg-[#172554] px-2.5 py-1 font-bold text-white">Keep Shop PC</button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-2">
          <h3 className="text-sm font-extrabold text-[#172554] flex items-center gap-2"><Printer className="h-4 w-4 text-[#DB2777]" /> Remote Shop Print Queue ({printJobs.length})</h3>
          <div className="divide-y max-h-64 overflow-auto">
            {printJobs.map((j) => (
              <div key={j.id} className="py-2 flex items-center justify-between gap-2">
                <div><strong>{j.doc_type}</strong> · {j.status} · {new Date(j.created_at).toLocaleString()}{j.error_message && <div className="text-[#DC2626]">{j.error_message}</div>}</div>
                <div className="flex gap-1">
                  {j.status === 'PENDING' && <button type="button" onClick={async () => { await supabase.from('remote_print_jobs').update({ status: 'CANCELLED', updated_at: new Date().toISOString() }).eq('id', j.id); await onRefresh(); }} className="rounded border px-2 py-1">Cancel</button>}
                  {(j.status === 'EXPIRED' || j.status === 'FAILED') && <button type="button" onClick={async () => { await supabase.from('remote_print_jobs').update({ status: 'PENDING', error_message: null, expires_at: new Date(Date.now() + 30 * 60_000).toISOString(), updated_at: new Date().toISOString() }).eq('id', j.id); await onRefresh(); }} className="rounded bg-[#16A34A] px-2 py-1 font-bold text-white">Re-queue</button>}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-2">
          <h3 className="text-sm font-extrabold text-[#172554] flex items-center gap-2"><HardDrive className="h-4 w-4 text-[#16A34A]" /> Connected Devices &amp; Backups</h3>
          {devices.map((d) => (
            <div key={d.id} className="rounded-lg bg-slate-50 p-2.5 border">
              <strong>{d.name}</strong> ({d.counter_number}) · App v{d.app_version} · {d.update_available ? `Update v${d.latest_version} (${d.download_status})` : 'Up to date'} · Pending: {d.pending_sync_count}
            </div>
          ))}
          <div className="divide-y max-h-40 overflow-auto">
            {backups.slice(0, 10).map((b) => (
              <div key={b.id} className="py-1.5 flex justify-between">
                <span><CheckCircle2 className="inline h-3.5 w-3.5 text-[#16A34A]" /> {b.trigger_type} · {(b.size_bytes / 1024).toFixed(0)} KB</span>
                <span>{new Date(b.created_at).toLocaleString()}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-xl bg-white border border-slate-200 p-4 overflow-x-auto">
          <h3 className="text-sm font-extrabold text-[#172554] mb-2">Security &amp; Sync Audit Logs</h3>
          <table className="w-full">
            <thead className="bg-slate-50 border-b text-left"><tr><th className="p-2">Action</th><th className="p-2">Entity</th><th className="p-2">User / Device</th><th className="p-2">Date</th></tr></thead>
            <tbody className="divide-y">
              {audits.slice(0, 30).map((a) => (
                <tr key={a.id}><td className="p-2 font-bold">{a.action}</td><td className="p-2">{a.entity_type} {a.reason ? `· ${a.reason}` : ''}</td><td className="p-2">{a.user_name} ({a.device_id})</td><td className="p-2">{new Date(a.created_at).toLocaleString()}</td></tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-3 h-fit">
          <h3 className="text-sm font-extrabold text-[#172554] flex items-center gap-2"><Shield className="h-4 w-4 text-[#DB2777]" /> Admin 2FA TOTP Security</h3>
          {!mfaQr ? (
            <button
              type="button"
              onClick={async () => {
                const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Owner Authenticator' });
                if (error) onStatus(error.message);
                else {
                  setMfaFactorId(data.id);
                  setMfaQr(data.totp.qr_code);
                }
              }}
              className="rounded-lg bg-[#172554] px-4 py-2 font-bold text-white"
            >
              Enroll 2FA Authenticator
            </button>
          ) : (
            <div className="space-y-2">
              <img src={mfaQr} alt="2FA QR Code" className="w-40 h-40 border rounded-lg" />
              <div className="flex gap-2">
                <input maxLength={6} value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} placeholder="6-digit code" className="flex-1 rounded border px-2 py-1.5" />
                <button
                  type="button"
                  onClick={async () => {
                    if (!mfaFactorId) return;
                    const { data: ch } = await supabase.auth.mfa.challenge({ factorId: mfaFactorId });
                    if (ch) {
                      const { error } = await supabase.auth.mfa.verify({ factorId: mfaFactorId, challengeId: ch.id, code: mfaCode });
                      onStatus(error ? error.message : '2FA activated!');
                      if (!error) setMfaQr(null);
                    }
                  }}
                  className="rounded-lg bg-[#16A34A] px-3 py-1.5 font-bold text-white"
                >
                  Verify
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
