import React, { useEffect, useState } from 'react';
import { formatLkr } from '@frency/shared';
import { ClipboardCheck, PackageOpen, ShoppingBag } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { StatCard } from '../components/UiPrimitives';

export const SupervisorDashboardPage: React.FC = () => {
  const { session, setActiveRoute } = useApp();
  const [data, setData] = useState<Record<string, unknown> | null>(null);

  useEffect(() => {
    if (!session?.token) return;
    void window.frencyApi.ops.getDashboard(session.token).then(setData);
  }, [session?.token]);

  if (!data) return <div className="p-6 text-sm text-slate-500">Loading daily operations...</div>;
  const today = data.today as { salesCents: number; txCount: number; discountsCents: number };
  const inv = data.inventory as { lowStockCount: number; outOfStockCount: number };
  const recentSales = (data.recentSales as Array<Record<string, unknown>>) || [];

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-extrabold text-[#172554]">Supervisor Operations Dashboard</h1>
          <p className="text-xs text-slate-500">Daily sales, stock alerts, approvals, and cash register oversight</p>
        </div>
        <button
          type="button"
          onClick={() => setActiveRoute('stock_count')}
          className="rounded-lg bg-[#172554] px-4 py-2 text-xs font-bold text-white"
        >
          Review Stock Counts ({String(data.pendingApprovalsCount ?? 0)})
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <StatCard
          label="Today's Shop Sales"
          value={formatLkr(today.salesCents)}
          sub={`${today.txCount} transactions · Discounts: ${formatLkr(today.discountsCents)}`}
          tone="navy"
          icon={<ShoppingBag className="h-5 w-5" />}
        />
        <StatCard
          label="Low & Out-of-Stock Items"
          value={`${inv.lowStockCount + inv.outOfStockCount}`}
          sub={`Low: ${inv.lowStockCount} · Out of stock: ${inv.outOfStockCount}`}
          tone="warning"
          icon={<PackageOpen className="h-5 w-5" />}
        />
        <StatCard
          label="Pending Stock Count Approvals"
          value={String(data.pendingApprovalsCount ?? 0)}
          sub="Awaiting Supervisor / Admin review"
          tone="magenta"
          icon={<ClipboardCheck className="h-5 w-5" />}
        />
      </div>

      <div className="rounded-xl bg-white p-4 border border-slate-200 shadow-sm">
        <h2 className="text-sm font-bold text-[#172554] mb-3">Recent Cashier Transactions</h2>
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-slate-200 text-left text-slate-500">
              <th className="py-2">Bill No</th>
              <th className="py-2">Cashier</th>
              <th className="py-2">Payment</th>
              <th className="py-2 text-right">Amount</th>
              <th className="py-2 text-right">Time</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {recentSales.map((s) => (
              <tr key={String(s.id)}>
                <td className="py-2 font-bold text-[#172554]">{String(s.bill_number)}</td>
                <td className="py-2">{String(s.cashier_name)}</td>
                <td className="py-2">{String(s.payment_method)}</td>
                <td className="py-2 text-right font-bold tabular-nums">{formatLkr(Number(s.grand_total_cents))}</td>
                <td className="py-2 text-right text-slate-500">{new Date(String(s.created_at)).toLocaleTimeString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
