import React, { useCallback, useEffect, useState } from 'react';
import { formatLkr, toCents, type Customer, type Supplier } from '@frency/shared';
import { Plus } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Modal } from '../components/UiPrimitives';

export const CustomersSuppliersPage: React.FC = () => {
  const { session, notify } = useApp();
  const token = session?.token ?? '';
  const [tab, setTab] = useState<'CUSTOMERS' | 'SUPPLIERS'>('CUSTOMERS');
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [payCustomer, setPayCustomer] = useState<Customer | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [form, setForm] = useState({ name: '', phone: '', address: '', email: '', creditLimit: '0' });

  const load = useCallback(async () => {
    if (!token) return;
    const [c, s] = await Promise.all([
      window.frencyApi.ops.listCustomers(token),
      window.frencyApi.ops.listSuppliers(token),
    ]);
    setCustomers(c);
    setSuppliers(s);
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setTab('CUSTOMERS')}
            className={`rounded-lg px-4 py-2 text-xs font-bold ${tab === 'CUSTOMERS' ? 'bg-[#172554] text-white' : 'bg-white border border-slate-300'}`}
          >
            Customers ({customers.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('SUPPLIERS')}
            className={`rounded-lg px-4 py-2 text-xs font-bold ${tab === 'SUPPLIERS' ? 'bg-[#172554] text-white' : 'bg-white border border-slate-300'}`}
          >
            Suppliers ({suppliers.length})
          </button>
        </div>
        <button
          type="button"
          onClick={() => {
            setForm({ name: '', phone: '', address: '', email: '', creditLimit: '0' });
            setModalOpen(true);
          }}
          className="inline-flex items-center gap-1 rounded-lg bg-[#DB2777] px-3.5 py-2 text-xs font-bold text-white"
        >
          <Plus className="h-4 w-4" /> Add {tab === 'CUSTOMERS' ? 'Customer' : 'Supplier'}
        </button>
      </div>

      <div className="rounded-xl bg-white border border-slate-200 shadow-sm overflow-x-auto">
        {tab === 'CUSTOMERS' ? (
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-left text-slate-600">
              <tr>
                <th className="p-3">Customer Name</th>
                <th className="p-3">Phone</th>
                <th className="p-3">Address</th>
                <th className="p-3 text-right">Credit Due</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {customers.map((c) => (
                <tr key={c.id}>
                  <td className="p-3 font-bold">{c.name}</td>
                  <td className="p-3">{c.phone}</td>
                  <td className="p-3">{c.address || '-'}</td>
                  <td className="p-3 text-right font-bold text-[#DC2626] tabular-nums">{formatLkr(c.outstandingBalanceCents)}</td>
                  <td className="p-3 text-right">
                    {c.outstandingBalanceCents > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setPayCustomer(c);
                          setPayAmount((c.outstandingBalanceCents / 100).toFixed(2));
                        }}
                        className="rounded bg-[#16A34A] px-2.5 py-1 font-bold text-white"
                      >
                        Receive Payment
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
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
            <input type="number" placeholder="Credit Limit (LKR)" value={form.creditLimit} onChange={(e) => setForm({ ...form, creditLimit: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2" />
          )}
          <button type="submit" className="w-full rounded-lg bg-[#DB2777] py-2.5 font-bold text-white">Save</button>
        </form>
      </Modal>

      <Modal open={Boolean(payCustomer)} title={`Customer Payment — ${payCustomer?.name || ''}`} onClose={() => setPayCustomer(null)}>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!payCustomer) return;
            await window.frencyApi.ops.recordCustomerPayment(token, payCustomer.id, toCents(payAmount), 'CASH', 'POS Settlement');
            setPayCustomer(null);
            await load();
            notify('success', 'Customer payment recorded.');
          }}
          className="space-y-3 text-xs"
        >
          <input required type="number" step="0.01" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 font-bold" />
          <button type="submit" className="w-full rounded-lg bg-[#16A34A] py-2.5 font-bold text-white">Confirm Payment</button>
        </form>
      </Modal>
    </div>
  );
};
