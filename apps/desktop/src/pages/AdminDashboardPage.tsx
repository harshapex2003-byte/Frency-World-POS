import React, { useEffect, useState } from 'react';
import { formatLkr } from '@frency/shared';
import {
  AlertTriangle,
  Boxes,
  Cloud,
  HardDrive,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useApp } from '../context/AppContext';
import { StatCard } from '../components/UiPrimitives';

interface DashboardData {
  today: { salesCents: number; profitCents: number; cogsCents: number; discountsCents: number; txCount: number };
  yesterday: { salesCents: number; txCount: number };
  week: { salesCents: number; txCount: number };
  month: { salesCents: number; profitCents: number; txCount: number };
  netProfitMonthCents: number;
  expensesMonthCents: number;
  inventory: {
    totalProducts: number;
    stockCostValueCents: number;
    stockRetailValueCents: number;
    lowStockCount: number;
    outOfStockCount: number;
  };
  customerOutstandingCents: number;
  supplierOutstandingCents: number;
  bestProducts: Array<{ name: string; qtySold: number; revenueCents: number }>;
  serviceVsStationery: Array<{ item_type: string; revenueCents: number }>;
  cashierPerf: Array<{ cashier_name: string; txCount: number; salesCents: number; discountsCents: number }>;
  pendingApprovalsCount: number;
  pendingSyncCount: number;
  lastBackup: { created_at: string; status: string } | null;
  lastSyncAt: string | null;
  recentSales: Array<{ id: string; bill_number: string; cashier_name: string; grand_total_cents: number; payment_method: string; created_at: string }>;
}

export const AdminDashboardPage: React.FC = () => {
  const { session, isOnline, setActiveRoute } = useApp();
  const [data, setData] = useState<DashboardData | null>(null);

  useEffect(() => {
    if (!session?.token) return;
    void window.frencyApi.ops.getDashboard(session.token).then((d) => setData(d as unknown as DashboardData));
  }, [session?.token]);

  if (!data) {
    return <div className="p-8 text-sm text-slate-500">Loading Frency World business metrics...</div>;
  }

  const chartData = data.bestProducts.map((b) => ({
    name: b.name.slice(0, 14),
    Revenue: Math.round(b.revenueCents / 100),
  }));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-[#172554]">Admin Business Overview</h1>
          <p className="text-xs text-slate-500">Real-time figures from local primary SQLite database</p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setActiveRoute('pos')}
            className="rounded-lg bg-[#DB2777] px-4 py-2 text-xs font-bold text-white"
          >
            Open POS Terminal
          </button>
          <button
            type="button"
            onClick={() => setActiveRoute('reports')}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-[#172554]"
          >
            View All Reports
          </button>
        </div>
      </div>

      {/* Primary Financial KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          label="Today's Sales"
          value={formatLkr(data.today.salesCents)}
          sub={`${data.today.txCount} bills · Yesterday: ${formatLkr(data.yesterday.salesCents)}`}
          tone="navy"
          icon={<TrendingUp className="h-5 w-5" />}
        />
        <StatCard
          label="Monthly Sales & Gross Profit"
          value={formatLkr(data.month.salesCents)}
          sub={`Gross: ${formatLkr(data.month.profitCents)} · Net: ${formatLkr(data.netProfitMonthCents)}`}
          tone="success"
          icon={<Wallet className="h-5 w-5" />}
        />
        <StatCard
          label="Stock Value (Cost / Retail)"
          value={formatLkr(data.inventory.stockCostValueCents)}
          sub={`${data.inventory.totalProducts} items · Retail: ${formatLkr(data.inventory.stockRetailValueCents)}`}
          tone="magenta"
          icon={<Boxes className="h-5 w-5" />}
        />
        <StatCard
          label="Stock Alerts & Approvals"
          value={`${data.inventory.lowStockCount + data.inventory.outOfStockCount} Alerts`}
          sub={`Out of stock: ${data.inventory.outOfStockCount} · Pending counts: ${data.pendingApprovalsCount}`}
          tone={data.inventory.outOfStockCount > 0 ? 'danger' : 'warning'}
          icon={<AlertTriangle className="h-5 w-5" />}
        />
      </div>

      {/* Secondary Operational KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="rounded-xl bg-white p-3.5 border border-slate-200">
          <div className="text-[11px] font-semibold text-slate-500">Weekly Sales</div>
          <div className="text-base font-bold text-slate-900 mt-0.5 tabular-nums">{formatLkr(data.week.salesCents)}</div>
        </div>
        <div className="rounded-xl bg-white p-3.5 border border-slate-200">
          <div className="text-[11px] font-semibold text-slate-500">Month Expenses</div>
          <div className="text-base font-bold text-[#DC2626] mt-0.5 tabular-nums">{formatLkr(data.expensesMonthCents)}</div>
        </div>
        <div className="rounded-xl bg-white p-3.5 border border-slate-200">
          <div className="text-[11px] font-semibold text-slate-500">Customer Credit Due</div>
          <div className="text-base font-bold text-[#D97706] mt-0.5 tabular-nums">{formatLkr(data.customerOutstandingCents)}</div>
        </div>
        <div className="rounded-xl bg-white p-3.5 border border-slate-200">
          <div className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
            <HardDrive className="h-3.5 w-3.5" /> Last Backup
          </div>
          <div className="text-xs font-bold text-slate-800 mt-1">
            {data.lastBackup ? new Date(data.lastBackup.created_at).toLocaleString() : 'No backup yet'}
          </div>
        </div>
        <div className="rounded-xl bg-white p-3.5 border border-slate-200">
          <div className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
            <Cloud className="h-3.5 w-3.5" /> Cloud Sync
          </div>
          <div className="text-xs font-bold text-slate-800 mt-1">
            {isOnline ? 'PC Online' : 'PC Offline'} · {data.pendingSyncCount} pending
          </div>
        </div>
      </div>

      {/* Charts & Tables */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl bg-white p-4 border border-slate-200 shadow-sm">
          <h2 className="text-sm font-bold text-[#172554] mb-3">Best-Selling Products (LKR)</h2>
          {chartData.length === 0 ? (
            <p className="text-xs text-slate-400 py-12 text-center">Complete sales to see top products.</p>
          ) : (
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="Revenue" fill="#172554" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="rounded-xl bg-white p-4 border border-slate-200 shadow-sm">
          <h2 className="text-sm font-bold text-[#172554] mb-3">Recent Sales</h2>
          {data.recentSales.length === 0 ? (
            <p className="text-xs text-slate-400 py-12 text-center">No sales recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 text-left">
                    <th className="py-2">Bill No</th>
                    <th className="py-2">Cashier</th>
                    <th className="py-2">Method</th>
                    <th className="py-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.recentSales.map((s) => (
                    <tr key={s.id}>
                      <td className="py-2 font-bold text-[#172554]">{s.bill_number}</td>
                      <td className="py-2">{s.cashier_name}</td>
                      <td className="py-2">{s.payment_method}</td>
                      <td className="py-2 text-right font-bold tabular-nums">{formatLkr(s.grand_total_cents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Cashier Performance */}
      <div className="rounded-xl bg-white p-4 border border-slate-200 shadow-sm">
        <h2 className="text-sm font-bold text-[#172554] mb-3">Monthly Cashier Performance</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 text-left">
                <th className="py-2">Staff Member</th>
                <th className="py-2 text-right">Bills</th>
                <th className="py-2 text-right">Total Sales</th>
                <th className="py-2 text-right">Discounts Given</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.cashierPerf.map((c) => (
                <tr key={c.cashier_name}>
                  <td className="py-2 font-semibold">{c.cashier_name}</td>
                  <td className="py-2 text-right">{c.txCount}</td>
                  <td className="py-2 text-right font-bold tabular-nums">{formatLkr(c.salesCents)}</td>
                  <td className="py-2 text-right text-[#DB2777] tabular-nums">{formatLkr(c.discountsCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
