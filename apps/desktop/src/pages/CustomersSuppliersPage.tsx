import React, { useCallback, useEffect, useState } from 'react';
import {
  formatLkr,
  renderCustomerPaymentThermalHtml,
  toCents,
  type Customer,
  type CustomerPaymentRecord,
  type Supplier,
} from '@frency/shared';
import { FileText, MessageCircle, Plus, Printer } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Modal } from '../components/UiPrimitives';

export const CustomersSuppliersPage: React.FC = () => {
  const { session, settings, syncRevision, notify } = useApp();
  const token = session?.token ?? '';
  const [tab, setTab] = useState<'CUSTOMERS' | 'CREDIT_AGING' | 'PAYMENTS' | 'SUPPLIERS'>('CUSTOMERS');
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [aging, setAging] = useState<Record<string, unknown>[]>([]);
  const [payments, setPayments] = useState<CustomerPaymentRecord[]>([]);

  const [modalOpen, setModalOpen] = useState(false);
  const [payCustomer, setPayCustomer] = useState<Customer | null>(null);
  const [paySaleId, setPaySaleId] = useState<string>('');
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'CASH' | 'CARD' | 'BANK_TRANSFER'>('CASH');
  const [payRef, setPayRef] = useState('');
  const [statementOpen, setStatementOpen] = useState<{
    customer: Customer;
    openBills: Record<string, unknown>[];
    payments: CustomerPaymentRecord[];
  } | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<CustomerPaymentRecord | null>(null);

  const [form, setForm] = useState({ name: '', phone: '', address: '', email: '', creditLimit: '25000', creditPeriodDays: '30' });

  const load = useCallback(async () => {
    if (!token) return;
    const [c, s, p, ag] = await Promise.all([
      window.frencyApi.ops.listCustomers(token),
      window.frencyApi.ops.listSuppliers(token),
      window.frencyApi.ops.listCustomerPayments(token),
      window.frencyApi.ops.getCreditAging(token).catch(() => []),
    ]);
    setCustomers(c);
    setSuppliers(s);
    setPayments(p);
    setAging(ag);
  }, [token]);

  useEffect(() => {
    void load();
  }, [load, syncRevision]);

  const openStatement = async (c: Customer) => {
    const st = await window.frencyApi.ops.getCustomerStatement(token, c.id);
    setStatementOpen(st);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: 'CUSTOMERS', label: `Customers (${customers.length})` },
              { id: 'CREDIT_AGING', label: `Credit Aging & Overdue (${aging.length})` },
              { id: 'PAYMENTS', label: `Repayments Ledger (${payments.length})` },
              { id: 'SUPPLIERS', label: `Suppliers (${suppliers.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`rounded-lg px-3.5 py-2 text-xs font-bold ${tab === t.id ? 'bg-[#172554] text-white' : 'bg-white border border-slate-300'}`}
            >
              {t.label}
            </button>
          ))}
        </div>
        {(tab === 'CUSTOMERS' || tab === 'SUPPLIERS') && (
          <button
            type="button"
            onClick={() => {
              setForm({ name: '', phone: '', address: '', email: '', creditLimit: '25000', creditPeriodDays: '30' });
              setModalOpen(true);
            }}
            className="inline-flex items-center gap-1 rounded-lg bg-[#DB2777] px-3.5 py-2 text-xs font-bold text-white"
          >
            <Plus className="h-4 w-4" /> Add {tab === 'CUSTOMERS' ? 'Customer' : 'Supplier'}
          </button>
        )}
      </div>

      <div className="rounded-xl bg-white border border-slate-200 shadow-sm overflow-x-auto">
        {tab === 'CUSTOMERS' && (
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-left text-slate-600">
              <tr>
                <th className="p-3">Customer Name</th>
                <th className="p-3">Phone</th>
                <th className="p-3 text-right">Credit Limit</th>
                <th className="p-3 text-right">Term</th>
                <th className="p-3 text-right">Outstanding</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {customers.map((c) => (
                <tr key={c.id}>
                  <td className="p-3 font-bold">{c.name}</td>
                  <td className="p-3">{c.phone || '-'}</td>
                  <td className="p-3 text-right tabular-nums">{c.creditLimitCents > 0 ? formatLkr(c.creditLimitCents) : 'Unlimited'}</td>
                  <td className="p-3 text-right">{c.creditPeriodDays}d</td>
                  <td className={`p-3 text-right font-bold tabular-nums ${c.outstandingBalanceCents > 0 ? 'text-[#DC2626]' : 'text-[#16A34A]'}`}>
                    {formatLkr(c.outstandingBalanceCents)}
                  </td>
                  <td className="p-3 text-right space-x-1.5">
                    <button type="button" onClick={() => void openStatement(c)} className="rounded border border-slate-300 px-2 py-1 font-semibold">
                      Statement
                    </button>
                    {c.outstandingBalanceCents > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={async () => {
                            await openStatement(c);
                            setPayCustomer(c);
                            setPaySaleId('');
                            setPayAmount((c.outstandingBalanceCents / 100).toFixed(2));
                          }}
                          className="rounded bg-[#16A34A] px-2.5 py-1 font-bold text-white"
                        >
                          Repay
                        </button>
                        {c.phone && (
                          <a
                            href={`https://wa.me/${c.phone.replace(/\D/g, '').replace(/^0/, '94')}?text=${encodeURIComponent(
                              `Hello ${c.name}, friendly reminder from ${settings?.businessName || 'Frency World'}: your current outstanding balance is ${formatLkr(c.outstandingBalanceCents)}. Thank you!`
                            )}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded border border-emerald-300 px-2 py-1 font-semibold text-[#16A34A]"
                          >
                            <MessageCircle className="h-3 w-3" /> WA
                          </a>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tab === 'CREDIT_AGING' && (
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b text-left text-slate-600">
              <tr>
                <th className="p-3">Bill / Invoice</th>
                <th className="p-3">Customer</th>
                <th className="p-3">Due Date</th>
                <th className="p-3 text-right">Bill Total</th>
                <th className="p-3 text-right">Paid</th>
                <th className="p-3 text-right">Outstanding</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {aging.map((a) => (
                <tr key={String(a.id)} className={Number(a.is_overdue) === 1 ? 'bg-red-50/50' : ''}>
                  <td className="p-3 font-bold text-[#172554]">{String(a.bill_number)}</td>
                  <td className="p-3">{String(a.customer_name)} ({String(a.customer_phone || '-')})</td>
                  <td className="p-3">
                    {String(a.due_date || '-')}
                    {Number(a.is_overdue) === 1 && <span className="ml-1.5 rounded bg-[#DC2626] px-1.5 py-0.5 text-[10px] font-bold text-white">OVERDUE</span>}
                  </td>
                  <td className="p-3 text-right tabular-nums">{formatLkr(Number(a.grand_total_cents))}</td>
                  <td className="p-3 text-right tabular-nums">{formatLkr(Number(a.paid_amount_cents))}</td>
                  <td className="p-3 text-right font-bold text-[#DC2626] tabular-nums">{formatLkr(Number(a.outstanding_cents))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tab === 'PAYMENTS' && (
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b text-left text-slate-600">
              <tr>
                <th className="p-3">Receipt No</th>
                <th className="p-3">Customer</th>
                <th className="p-3">Bill Ref</th>
                <th className="p-3">Method</th>
                <th className="p-3 text-right">Amount Paid</th>
                <th className="p-3 text-right">Remaining</th>
                <th className="p-3 text-right">Receipt Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {payments.map((p) => (
                <tr key={p.id}>
                  <td className="p-3 font-bold text-[#172554]">{p.receiptNumber}</td>
                  <td className="p-3">{p.customerName}</td>
                  <td className="p-3">{p.billNumber || 'FIFO Allocation'}</td>
                  <td className="p-3">{p.method}</td>
                  <td className="p-3 text-right font-bold text-[#16A34A] tabular-nums">{formatLkr(p.amountCents)}</td>
                  <td className="p-3 text-right tabular-nums">{formatLkr(p.newBalanceCents)}</td>
                  <td className="p-3 text-right space-x-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await window.frencyApi.hardware.printCustomerPaymentThermal(token, p);
                        if (res.success) notify('success', 'Payment receipt printed.');
                        else notify('warning', res.error || 'Printer unavailable.');
                      }}
                      className="rounded border border-slate-300 px-2 py-1 font-semibold"
                    >
                      <Printer className="h-3 w-3 inline mr-1" /> Thermal
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await window.frencyApi.hardware.generateCustomerPaymentPdf(token, p, true);
                        if (res) notify('success', `Saved PDF: ${res.pdfPath}`);
                      }}
                      className="rounded border border-[#172554] px-2 py-1 font-semibold text-[#172554]"
                    >
                      <FileText className="h-3 w-3 inline mr-1" /> A4 PDF
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tab === 'SUPPLIERS' && (
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-left text-slate-600">
              <tr>
                <th className="p-3">Supplier Name</th>
                <th className="p-3">Phone</th>
                <th className="p-3">Address</th>
                <th className="p-3 text-right">Outstanding</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {suppliers.map((s) => (
                <tr key={s.id}>
                  <td className="p-3 font-bold">{s.name}</td>
                  <td className="p-3">{s.phone}</td>
                  <td className="p-3">{s.address || '-'}</td>
                  <td className="p-3 text-right font-bold tabular-nums">{formatLkr(s.outstandingBalanceCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Add Customer / Supplier Modal */}
      <Modal open={modalOpen} title={`Add ${tab === 'CUSTOMERS' ? 'Customer' : 'Supplier'}`} onClose={() => setModalOpen(false)}>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (tab === 'CUSTOMERS') {
              await window.frencyApi.ops.upsertCustomer(token, {
                name: form.name,
                phone: form.phone,
                address: form.address,
                email: form.email,
                creditLimitCents: toCents(form.creditLimit),
                creditPeriodDays: Number(form.creditPeriodDays || 30),
                outstandingBalanceCents: 0,
                notes: '',
                isActive: true,
              });
            } else {
              await window.frencyApi.ops.upsertSupplier(token, {
                name: form.name,
                phone: form.phone,
                address: form.address,
                email: form.email,
                outstandingBalanceCents: 0,
                notes: '',
                isActive: true,
              });
            }
            setModalOpen(false);
            await load();
            notify('success', 'Saved.');
          }}
          className="space-y-3 text-xs"
        >
          <input required placeholder="Full Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
          <input placeholder="Phone Number" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
          <input placeholder="Address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
          {tab === 'CUSTOMERS' && (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="font-semibold text-slate-600">Credit Limit (LKR)</label>
                <input type="number" value={form.creditLimit} onChange={(e) => setForm({ ...form, creditLimit: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1" />
              </div>
              <div>
                <label className="font-semibold text-slate-600">Credit Period (Days)</label>
                <input type="number" value={form.creditPeriodDays} onChange={(e) => setForm({ ...form, creditPeriodDays: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1" />
              </div>
            </div>
          )}
          <button type="submit" className="w-full rounded-lg bg-[#DB2777] py-2.5 font-bold text-white">Save</button>
        </form>
      </Modal>

      {/* Record Repayment Modal */}
      <Modal open={Boolean(payCustomer)} title={`Record Credit Repayment — ${payCustomer?.name || ''}`} onClose={() => setPayCustomer(null)}>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!payCustomer) return;
            const rec = await window.frencyApi.ops.recordCustomerPayment(
              token,
              payCustomer.id,
              toCents(payAmount),
              payMethod,
              payRef,
              paySaleId || null
            );
            setPayCustomer(null);
            setReceiptPreview(rec);
            await load();
            notify('success', `Repayment ${rec.receiptNumber} recorded!`);
          }}
          className="space-y-3 text-xs"
        >
          <div className="rounded bg-slate-50 p-2.5 border border-slate-200 flex justify-between">
            <span>Current Outstanding:</span>
            <strong className="text-[#DC2626]">{formatLkr(payCustomer?.outstandingBalanceCents ?? 0)}</strong>
          </div>
          {statementOpen && statementOpen.openBills.filter((b) => Number(b.outstanding_cents) > 0).length > 0 && (
            <div>
              <label className="font-semibold text-slate-600">Allocate to Invoice / Bill (Optional)</label>
              <select value={paySaleId} onChange={(e) => setPaySaleId(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1">
                <option value="">Auto FIFO (Oldest Bills First)</option>
                {statementOpen.openBills
                  .filter((b) => Number(b.outstanding_cents) > 0)
                  .map((b) => (
                    <option key={String(b.id)} value={String(b.id)}>
                      {String(b.bill_number)} — Due {formatLkr(Number(b.outstanding_cents))}
                    </option>
                  ))}
              </select>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="font-semibold text-slate-600">Amount (LKR)</label>
              <input required type="number" step="0.01" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1 font-bold" />
            </div>
            <div>
              <label className="font-semibold text-slate-600">Method</label>
              <select value={payMethod} onChange={(e) => setPayMethod(e.target.value as typeof payMethod)} className="w-full rounded-lg border border-slate-300 px-3 py-2 mt-1">
                <option value="CASH">Cash</option>
                <option value="CARD">Card</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
              </select>
            </div>
          </div>
          <input placeholder="Reference / Note (optional)" value={payRef} onChange={(e) => setPayRef(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
          <button type="submit" className="w-full rounded-lg bg-[#16A34A] py-2.5 font-bold text-white">Confirm Credit Repayment</button>
        </form>
      </Modal>

      {/* Customer Statement Modal */}
      <Modal open={Boolean(statementOpen) && !payCustomer} title={`Customer Account Statement — ${statementOpen?.customer.name || ''}`} onClose={() => setStatementOpen(null)} maxWidthClass="max-w-3xl">
        {statementOpen && (
          <div className="space-y-4 text-xs">
            <div className="flex justify-between items-center bg-slate-50 p-3 rounded-lg border">
              <div>
                <div className="font-bold text-sm">{statementOpen.customer.name}</div>
                <div className="text-slate-500">{statementOpen.customer.phone} · {statementOpen.customer.address}</div>
              </div>
              <div className="text-right">
                <div className="text-slate-500">Outstanding Balance</div>
                <div className="text-lg font-extrabold text-[#DC2626]">{formatLkr(statementOpen.customer.outstandingBalanceCents)}</div>
              </div>
            </div>

            <div>
              <h3 className="font-bold text-[#172554] mb-1.5">Bills &amp; Credit History</h3>
              <table className="w-full border rounded-lg">
                <thead className="bg-slate-50 border-b text-left">
                  <tr>
                    <th className="p-2">Bill No</th>
                    <th className="p-2">Date</th>
                    <th className="p-2">Status</th>
                    <th className="p-2 text-right">Total</th>
                    <th className="p-2 text-right">Due</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {statementOpen.openBills.map((b) => (
                    <tr key={String(b.id)}>
                      <td className="p-2 font-bold">{String(b.bill_number)}</td>
                      <td className="p-2">{new Date(String(b.created_at)).toLocaleDateString()}</td>
                      <td className="p-2">{String(b.payment_status)}</td>
                      <td className="p-2 text-right">{formatLkr(Number(b.grand_total_cents))}</td>
                      <td className="p-2 text-right font-bold text-[#DC2626]">{formatLkr(Number(b.outstanding_cents))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>

      {/* Repayment Thermal/PDF Receipt Modal */}
      <Modal open={Boolean(receiptPreview)} title={`Payment Receipt — ${receiptPreview?.receiptNumber || ''}`} onClose={() => setReceiptPreview(null)}>
        {receiptPreview && settings && (
          <div className="space-y-3">
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={async () => {
                  const res = await window.frencyApi.hardware.printCustomerPaymentThermal(token, receiptPreview);
                  if (res.success) notify('success', 'Printed.');
                  else notify('warning', res.error || 'Printer error.');
                }}
                className="rounded-lg bg-[#DB2777] px-3 py-1.5 text-xs font-bold text-white"
              >
                Print Thermal
              </button>
              <button
                type="button"
                onClick={async () => {
                  const res = await window.frencyApi.hardware.generateCustomerPaymentPdf(token, receiptPreview, true);
                  if (res) notify('success', `Saved: ${res.pdfPath}`);
                }}
                className="rounded-lg bg-[#172554] px-3 py-1.5 text-xs font-bold text-white"
              >
                Save A4 PDF
              </button>
            </div>
            <iframe
              title="Repayment Receipt"
              srcDoc={renderCustomerPaymentThermalHtml({ settings, payment: receiptPreview }, settings.defaultPaperSize)}
              className="w-full h-80 border rounded bg-white"
            />
          </div>
        )}
      </Modal>
    </div>
  );
};
