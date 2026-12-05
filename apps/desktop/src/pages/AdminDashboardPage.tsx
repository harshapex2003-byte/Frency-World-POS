import React, { useEffect, useState } from 'react';
import { formatLkr } from '@frency/shared';
import { AlertTriangle, Boxes, Cloud, HardDrive, History, TrendingUp, Wallet } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useApp } from '../context/AppContext';
import { StatCard } from '../components/UiPrimitives';

interface DashboardData {
  today: { salesCents: number; profitCents: number; cogsCents: number; discountsCents: number; txCount: number };
  yesterday: { salesCents: number; txCount: number };
  week: { salesCents: number; txCount: number };
  month: { salesCents: number; profitCents: number; txCount: number };
  last3Months: {
    totalBills: number;
    totalSalesCents: number;
    grossProfitCents: number | null;
    monthly: Array<{ month: string; salesCents: number; grossProfitCents: number | null }>;
  };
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
  overdueCreditCount: number;
  creditCollectedMonthCents: number;
  bestProducts: Array<{ name: string; qtySold: number; revenueCents: number }>;
  cashierPerf: Array<{ cashier_name: string; txCount: number; salesCents: number; discountsCents: number }>;
  pendingApprovalsCount: number;
  pendingSyncCount: number;
  lastBackup: { created_at: string; status: string } | null;
  lastSyncAt: string | null;
  recentSales: Array<{ id: string; bill_number: string; cashier_name: string; grand_total_cents: number; payment_method: string; payment_status: string; created_at: string }>;
}

export const AdminDashboardPage: React.FC = () => {
  const { session, isOnline, syncRevision, setActiveRoute } = useApp();
  const [data, setData] = useState<DashboardData | null>(null);

  useEffect(() => {
    if (!session?.token) return;
    void window.frencyApi.ops.getDashboard(session.token).then((d) => setData(d as unknown as DashboardData));
  }, [session?.token, syncRevision]);

  if (!data) return <div className="p-8 text-sm text-slate-500">Loading Frency World business metrics...</div>;

  const monthlyChartData = (data.last3Months?.monthly || []).map((m) => ({
    month: m.month,
    Sales: Math.round(m.salesCents / 100),
    Profit: m.grossProfitCents !== null ? Math.round(m.grossProfitCents / 100) : 0,
  }));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-[#172554]">Admin Business Overview</h1>
          <p className="text-xs text-slate-500">Real-time figures from local primary SQLite database</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setActiveRoute('pos')} className="rounded-lg bg-[#DB2777] px-4 py-2 text-xs font-bold text-white">
            Open POS Terminal
          </button>
          <button type="button" onClick={() => setActiveRoute('sales_history')} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-[#172554]">
            <History className="h-3.5 w-3.5" /> Sales History (3M)
          </button>
          <button type="button" onClick={() => setActiveRoute('reports')} className="rounded-lg bg-[#172554] px-4 py-2 text-xs font-bold text-white">
            3-Month Reports
          </button>
        </div>
      </div>

      {/* Primary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          label="Today's Sales"
          value={formatLkr(data.today.salesCents)}
          sub={`${data.today.txCount} bills · Yesterday: ${formatLkr(data.yesterday.salesCents)}`}
          tone="navy"
          icon={<TrendingUp className="h-5 w-5" />}
        />
        <StatCard
          label="This Month / Last 3 Months"
          value={formatLkr(data.month.salesCents)}
          sub={`3-Month Total: ${formatLkr(data.last3Months?.totalSalesCents ?? 0)} (${data.last3Months?.totalBills ?? 0} bills)`}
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
          label="Alerts & Overdue Credit"
          value={`${data.inventory.lowStockCount + data.inventory.outOfStockCount} Stock · ${data.overdueCreditCount} Overdue`}
          sub={`Out: ${data.inventory.outOfStockCount} · Credit Due: ${formatLkr(data.customerOutstandingCents)}`}
          tone={data.inventory.outOfStockCount > 0 || data.overdueCreditCount > 0 ? 'danger' : 'warning'}
          icon={<AlertTriangle className="h-5 w-5" />}
        />
      </div>

      {/* Secondary KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="rounded-xl bg-white p-3.5 border border-slate-200">
          <div className="text-[11px] font-semibold text-slate-500">Month Net Profit</div>
          <div className="text-base font-bold text-[#16A34A] mt-0.5 tabular-nums">{formatLkr(data.netProfitMonthCents)}</div>
        </div>
        <div className="rounded-xl bg-white p-3.5 border border-slate-200">
          <div className="text-[11px] font-semibold text-slate-500">Month Expenses</div>
          <div className="text-base font-bold text-[#DC2626] mt-0.5 tabular-nums">{formatLkr(data.expensesMonthCents)}</div>
        </div>
        <div className="rounded-xl bg-white p-3.5 border border-slate-200">
          <div className="text-[11px] font-semibold text-slate-500">Month Credit Collected</div>
          <div className="text-base font-bold text-[#172554] mt-0.5 tabular-nums">{formatLkr(data.creditCollectedMonthCents)}</div>
        </div>
        <div className="rounded-xl bg-white p-3.5 border border-slate-200">
          <div className="text-[11px] font-semibold text-slate-500 flex items-center gap-1"><HardDrive className="h-3.5 w-3.5" /> Last Backup</div>
          <div className="text-xs font-bold text-slate-800 mt-1">{data.lastBackup ? new Date(data.lastBackup.created_at).toLocaleString() : 'No backup yet'}</div>
        </div>
        <div className="rounded-xl bg-white p-3.5 border border-slate-200">
          <div className="text-[11px] font-semibold text-slate-500 flex items-center gap-1"><Cloud className="h-3.5 w-3.5" /> Cloud Sync</div>
          <div className="text-xs font-bold text-slate-800 mt-1">{isOnline ? 'PC Online' : 'PC Offline'} · {data.pendingSyncCount} pending</div>
        </div>
      </div>

      {/* Charts & Recent Sales */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl bg-white p-4 border border-slate-200 shadow-sm">
          <h2 className="text-sm font-bold text-[#172554] mb-3">Last 3 Months Sales vs Gross Profit (LKR)</h2>
          {monthlyChartData.length === 0 ? (
            <p className="text-xs text-slate-400 py-12 text-center">Complete sales to view monthly comparison.</p>
          ) : (
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlyChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="Sales" fill="#172554" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Profit" fill="#DB2777" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="rounded-xl bg-white p-4 border border-slate-200 shadow-sm">
          <h2 className="text-sm font-bold text-[#172554] mb-3">Recent Sales</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 text-left">
                  <th className="py-2">Bill No</th>
                  <th className="py-2">Cashier</th>
                  <th className="py-2">Payment</th>
                  <th className="py-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.recentSales.map((s) => (
                  <tr key={s.id}>
                    <td className="py-2 font-bold text-[#172554]">{s.bill_number}</td>
                    <td className="py-2">{s.cashier_name}</td>
                    <td className="py-2">{s.payment_method} ({s.payment_status})</td>
                    <td className="py-2 text-right font-bold tabular-nums">{formatLkr(s.grand_total_cents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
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
