import React, { useCallback, useEffect, useState } from 'react';
import { formatLkr, toCents } from '@frency/shared';
import { ArrowDownLeft, ArrowUpRight, Lock, Unlock } from 'lucide-react';
import { useApp } from '../context/AppContext';

export const CashRegisterExpensesPage: React.FC = () => {
  const { session, settings, notify } = useApp();
  const token = session?.token ?? '';

  const [activeShift, setActiveShift] = useState<Record<string, unknown> | null>(null);
  const [shifts, setShifts] = useState<Record<string, unknown>[]>([]);
  const [expenses, setExpenses] = useState<Record<string, unknown>[]>([]);

  const [openingCash, setOpeningCash] = useState('5000');
  const [closingCash, setClosingCash] = useState('');
  const [moveType, setMoveType] = useState<'CASH_IN' | 'CASH_OUT'>('CASH_IN');
  const [moveAmt, setMoveAmt] = useState('');
  const [moveReason, setMoveReason] = useState('');

  const [expCat, setExpCat] = useState('Utilities');
  const [expDesc, setExpDesc] = useState('');
  const [expAmt, setExpAmt] = useState('');

  const load = useCallback(async () => {
    if (!token) return;
    const [cur, list, exps] = await Promise.all([
      window.frencyApi.ops.getActiveShift(token),
      window.frencyApi.ops.listShifts(token),
      window.frencyApi.ops.listExpenses(token),
    ]);
    setActiveShift(cur);
    setShifts(list);
    setExpenses(exps);
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-5">
      <h1 className="text-xl font-extrabold text-[#172554]">Cash Register Shifts &amp; Shop Expenses</h1>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Shift Card */}
        <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-4">
          <h2 className="text-sm font-bold text-[#172554]">Cashier Shift Control</h2>
          {!activeShift ? (
            <div className="space-y-3 text-xs">
              <p className="text-slate-600">No active shift is currently open for {session?.user.fullName}.</p>
              <label className="block font-semibold text-slate-600">Opening Cash Balance (LKR)</label>
              <input type="number" value={openingCash} onChange={(e) => setOpeningCash(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 font-bold" />
              <button
                type="button"
                onClick={async () => {
                  await window.frencyApi.ops.openShift(token, settings?.counterNumber || 'Counter 1', toCents(openingCash));
                  await load();
                  notify('success', 'Shift opened.');
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#16A34A] px-4 py-2.5 font-bold text-white"
              >
                <Unlock className="h-4 w-4" /> Open Cashier Shift
              </button>
            </div>
          ) : (
            <div className="space-y-4 text-xs">
              <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 flex justify-between items-center">
                <div>
                  <div className="font-bold text-[#16A34A]">SHIFT OPEN — {String(activeShift.counter_number)}</div>
                  <div className="text-slate-600">Opening Cash: {formatLkr(Number(activeShift.opening_cash_cents))}</div>
                </div>
                <div className="text-slate-500">{new Date(String(activeShift.opened_at)).toLocaleTimeString()}</div>
              </div>

              {/* Cash In / Out */}
              <div className="border-t border-slate-100 pt-3 space-y-2">
                <div className="font-bold text-slate-700">Record Cash In / Cash Out</div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setMoveType('CASH_IN')} className={`flex-1 py-1.5 rounded border font-bold ${moveType === 'CASH_IN' ? 'bg-[#172554] text-white' : 'bg-white'}`}>
                    <ArrowDownLeft className="h-3.5 w-3.5 inline mr-1" /> Cash In
                  </button>
                  <button type="button" onClick={() => setMoveType('CASH_OUT')} className={`flex-1 py-1.5 rounded border font-bold ${moveType === 'CASH_OUT' ? 'bg-[#DB2777] text-white' : 'bg-white'}`}>
                    <ArrowUpRight className="h-3.5 w-3.5 inline mr-1" /> Cash Out
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input type="number" placeholder="Amount LKR" value={moveAmt} onChange={(e) => setMoveAmt(e.target.value)} className="rounded border border-slate-300 px-2.5 py-1.5" />
                  <input placeholder="Reason" value={moveReason} onChange={(e) => setMoveReason(e.target.value)} className="rounded border border-slate-300 px-2.5 py-1.5" />
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    if (!moveAmt || !moveReason) return;
                    await window.frencyApi.ops.addCashMovement(token, String(activeShift.id), moveType, toCents(moveAmt), moveReason);
                    setMoveAmt('');
                    setMoveReason('');
                    notify('success', `${moveType} recorded.`);
                  }}
                  className="rounded bg-slate-800 px-3 py-1.5 font-bold text-white"
                >
                  Save Cash Movement
                </button>
              </div>

              {/* Close Shift */}
              <div className="border-t border-slate-100 pt-3 space-y-2">
                <div className="font-bold text-slate-700">Close Shift &amp; Reconcile</div>
                <div className="flex gap-2">
                  <input type="number" placeholder="Actual Counted Cash (LKR)" value={closingCash} onChange={(e) => setClosingCash(e.target.value)} className="flex-1 rounded border border-slate-300 px-3 py-2 font-bold" />
                  <button
                    type="button"
                    onClick={async () => {
                      const closed = await window.frencyApi.ops.closeShift(token, String(activeShift.id), toCents(closingCash || '0'), 'Daily shift close');
                      setClosingCash('');
                      await load();
                      notify('info', `Shift closed. Variance: ${formatLkr(Number(closed.variance_cents ?? 0))}`);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#DC2626] px-4 py-2 font-bold text-white"
                  >
                    <Lock className="h-3.5 w-3.5" /> Close Shift
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Expenses Card */}
        <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-3">
          <h2 className="text-sm font-bold text-[#172554]">Record Business Expense</h2>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await window.frencyApi.ops.addExpense(token, {
                shiftId: activeShift ? String(activeShift.id) : null,
                category: expCat,
                description: expDesc,
                amountCents: toCents(expAmt),
                paymentMethod: 'CASH',
                expenseDate: new Date().toISOString().slice(0, 10),
              });
              setExpDesc('');
              setExpAmt('');
              await load();
              notify('success', 'Expense recorded.');
            }}
            className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs"
          >
            <select value={expCat} onChange={(e) => setExpCat(e.target.value)} className="rounded-lg border border-slate-300 px-2.5 py-2">
              {['Utilities', 'Rent', 'Paper & Ink Supplies', 'Staff Tea/Meals', 'Transport', 'Maintenance', 'Other'].map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <input required placeholder="Description" value={expDesc} onChange={(e) => setExpDesc(e.target.value)} className="rounded-lg border border-slate-300 px-2.5 py-2" />
            <input required type="number" step="0.01" placeholder="Amount LKR" value={expAmt} onChange={(e) => setExpAmt(e.target.value)} className="rounded-lg border border-slate-300 px-2.5 py-2 font-bold" />
            <button type="submit" className="sm:col-span-3 rounded-lg bg-[#DB2777] py-2 font-bold text-white">Add Expense</button>
          </form>

          <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 text-xs pt-2">
            {expenses.map((ex) => (
              <div key={String(ex.id)} className="py-2 flex justify-between">
                <div>
                  <span className="font-bold text-[#172554]">{String(ex.category)}</span> — {String(ex.description)}
                  <div className="text-[11px] text-slate-400">{String(ex.expense_date)} · {String(ex.recorded_by)}</div>
                </div>
                <span className="font-bold text-[#DC2626] tabular-nums">{formatLkr(Number(ex.amount_cents))}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Shift History */}
      <div className="rounded-xl bg-white border border-slate-200 p-4">
        <h2 className="text-sm font-bold text-[#172554] mb-3">Shift &amp; Cash Reconciliation History</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-left text-slate-600">
              <tr>
                <th className="p-2.5">Cashier</th>
                <th className="p-2.5">Status</th>
                <th className="p-2.5 text-right">Opening</th>
                <th className="p-2.5 text-right">Expected</th>
                <th className="p-2.5 text-right">Actual</th>
                <th className="p-2.5 text-right">Variance</th>
                <th className="p-2.5 text-right">Opened</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shifts.map((sh) => (
                <tr key={String(sh.id)}>
                  <td className="p-2.5 font-bold">{String(sh.user_name)}</td>
                  <td className="p-2.5">{String(sh.status)}</td>
                  <td className="p-2.5 text-right tabular-nums">{formatLkr(Number(sh.opening_cash_cents))}</td>
                  <td className="p-2.5 text-right tabular-nums">{formatLkr(Number(sh.expected_cash_cents))}</td>
                  <td className="p-2.5 text-right tabular-nums">{sh.actual_cash_cents !== null ? formatLkr(Number(sh.actual_cash_cents)) : '-'}</td>
                  <td className="p-2.5 text-right font-bold tabular-nums">{sh.variance_cents !== null ? formatLkr(Number(sh.variance_cents)) : '-'}</td>
                  <td className="p-2.5 text-right">{new Date(String(sh.opened_at)).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
