import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatINR, formatReadableDate } from '../lib/formatters.ts';
import type { FinancialLedger } from '../types/domain.ts';

interface ProfitLossPageProps {
  ledgers: FinancialLedger[];
}

export function ProfitLossPage({ ledgers }: ProfitLossPageProps) {
  const [view, setView] = useState<'overview' | 'daily' | 'monthly' | 'customer' | 'safari' | 'resort'>('overview');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const filtered = useMemo(() => {
    return ledgers.filter((l) => {
      const d = l.tourStartDate || '';
      if (fromDate && d && d < fromDate) return false;
      if (toDate && d && d > toDate) return false;
      return true;
    });
  }, [ledgers, fromDate, toDate]);

  const totals = useMemo(() => {
    const selling = filtered.reduce((s, l) => s + Number(l.totalSellingPrice || 0), 0);
    const cost = filtered.reduce((s, l) => s + Number(l.totalInternalCost || 0), 0);
    const netProfit = selling - cost;
    const margin = selling > 0 ? Number(((netProfit / selling) * 100).toFixed(2)) : 0;
    const safariProfit = filtered.reduce((s, l) => s + (l.safariSellingPrice - l.safariInternalCost), 0);
    const resortProfit = filtered.reduce((s, l) => s + (l.resortSellingPrice - l.resortInternalCost), 0);
    const serviceProfit = filtered.reduce((s, l) => s + (l.serviceSellingPrice - l.serviceInternalCost), 0);
    return { selling, cost, netProfit, margin, safariProfit, resortProfit, serviceProfit };
  }, [filtered]);

  const monthlyData = useMemo(() => {
    const map = new Map<string, { month: string; selling: number; cost: number; profit: number }>();
    filtered.forEach((l) => {
      const key = (l.tourStartDate || 'Unknown').slice(0, 7);
      const cur = map.get(key) || { month: key, selling: 0, cost: 0, profit: 0 };
      cur.selling += l.totalSellingPrice;
      cur.cost += l.totalInternalCost;
      cur.profit += l.netProfit;
      map.set(key, cur);
    });
    return Array.from(map.values()).sort((a, b) => a.month.localeCompare(b.month));
  }, [filtered]);

  const dailyData = useMemo(() => {
    const map = new Map<string, { date: string; selling: number; cost: number; profit: number; count: number }>();
    filtered.forEach((l) => {
      const key = l.tourStartDate || 'Unscheduled';
      const cur = map.get(key) || { date: key, selling: 0, cost: 0, profit: 0, count: 0 };
      cur.selling += l.totalSellingPrice;
      cur.cost += l.totalInternalCost;
      cur.profit += l.netProfit;
      cur.count += 1;
      map.set(key, cur);
    });
    return Array.from(map.values()).sort((a, b) => b.date.localeCompare(a.date));
  }, [filtered]);

  const customerData = useMemo(() => {
    const map = new Map<string, { name: string; selling: number; cost: number; profit: number; count: number }>();
    filtered.forEach((l) => {
      const key = l.customerName || 'Guest';
      const cur = map.get(key) || { name: key, selling: 0, cost: 0, profit: 0, count: 0 };
      cur.selling += l.totalSellingPrice;
      cur.cost += l.totalInternalCost;
      cur.profit += l.netProfit;
      cur.count += 1;
      map.set(key, cur);
    });
    return Array.from(map.values()).sort((a, b) => b.profit - a.profit);
  }, [filtered]);

  const safariData = useMemo(() => {
    const map = new Map<string, { zone: string; selling: number; cost: number; profit: number; count: number }>();
    filtered.forEach((l) => {
      const key = l.safariZonesSummary || 'No Safari';
      const cur = map.get(key) || { zone: key, selling: 0, cost: 0, profit: 0, count: 0 };
      cur.selling += l.safariSellingPrice;
      cur.cost += l.safariInternalCost;
      cur.profit += l.safariSellingPrice - l.safariInternalCost;
      cur.count += 1;
      map.set(key, cur);
    });
    return Array.from(map.values()).sort((a, b) => b.profit - a.profit);
  }, [filtered]);

  const resortData = useMemo(() => {
    const map = new Map<string, { resort: string; selling: number; cost: number; profit: number; count: number }>();
    filtered.forEach((l) => {
      const key = l.resortsSummary || 'No Resort';
      const cur = map.get(key) || { resort: key, selling: 0, cost: 0, profit: 0, count: 0 };
      cur.selling += l.resortSellingPrice;
      cur.cost += l.resortInternalCost;
      cur.profit += l.resortSellingPrice - l.resortInternalCost;
      cur.count += 1;
      map.set(key, cur);
    });
    return Array.from(map.values()).sort((a, b) => b.profit - a.profit);
  }, [filtered]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Internal Cost &amp; Profit Analysis</h1>
          <p className="text-xs text-slate-500">
            Confidential Administrator-only financial margins across safaris, resorts, and tour packages.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
          />
          <span className="text-slate-400">to</span>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
          />
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Total Selling Price</div>
          <div className="text-xl font-semibold text-slate-900 font-mono tabular-nums mt-1">
            {formatINR(totals.selling)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Total Internal Cost</div>
          <div className="text-xl font-semibold text-[#7C5836] font-mono tabular-nums mt-1">
            {formatINR(totals.cost)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Net Business Profit</div>
          <div className="text-xl font-semibold text-[#16A34A] font-mono tabular-nums mt-1">
            {formatINR(totals.netProfit)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Overall Profit Margin</div>
          <div className="text-xl font-semibold text-[#1B4332] font-mono tabular-nums mt-1">
            {totals.margin}%
          </div>
        </div>
      </div>

      {/* View Switcher */}
      <div className="inline-flex flex-wrap gap-1 p-1 bg-slate-200/70 rounded-lg">
        {[
          { id: 'overview', label: 'Overall Performance' },
          { id: 'monthly', label: 'Monthly Profit' },
          { id: 'daily', label: 'Daily Profit' },
          { id: 'customer', label: 'Customer-Wise' },
          { id: 'safari', label: 'Safari-Wise' },
          { id: 'resort', label: 'Resort-Wise' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setView(t.id as typeof view)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              view === t.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {view === 'overview' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5">
            <h2 className="text-sm font-semibold text-slate-900 mb-3">Revenue vs Cost vs Net Profit</h2>
            <div className="h-64">
              {monthlyData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={monthlyData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey="month" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip formatter={(v: unknown) => formatINR(Number(v))} />
                    <Bar dataKey="selling" name="Selling Price" fill="#1B4332" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="cost" name="Internal Cost" fill="#8C6239" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="profit" name="Net Profit" fill="#16A34A" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-slate-500">
                  Save quotations to populate internal profit analytics.
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs">
            <h2 className="text-sm font-semibold text-slate-900 border-b border-slate-100 pb-2">
              Category Margin Split
            </h2>
            <div className="flex justify-between py-2 border-b border-slate-100">
              <span className="text-slate-600">Jungle Safari Profit</span>
              <span className="font-mono font-semibold text-[#16A34A]">{formatINR(totals.safariProfit)}</span>
            </div>
            <div className="flex justify-between py-2 border-b border-slate-100">
              <span className="text-slate-600">Resort &amp; Stay Profit</span>
              <span className="font-mono font-semibold text-[#16A34A]">{formatINR(totals.resortProfit)}</span>
            </div>
            <div className="flex justify-between py-2 border-b border-slate-100">
              <span className="text-slate-600">Additional Services Profit</span>
              <span className="font-mono font-semibold text-[#16A34A]">{formatINR(totals.serviceProfit)}</span>
            </div>
            <div className="pt-2 text-slate-500">
              Ledger Entries Tracked: <span className="font-mono text-slate-900">{filtered.length}</span>
            </div>
          </div>
        </div>
      )}

      {view !== 'overview' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2.5 px-4 font-medium">
                    {view === 'monthly'
                      ? 'Month'
                      : view === 'daily'
                        ? 'Tour Date'
                        : view === 'customer'
                          ? 'Customer'
                          : view === 'safari'
                            ? 'Safari Zones'
                            : 'Resorts'}
                  </th>
                  <th className="py-2.5 px-4 font-medium text-right">Selling Price</th>
                  <th className="py-2.5 px-4 font-medium text-right">Internal Cost</th>
                  <th className="py-2.5 px-4 font-medium text-right">Net Profit</th>
                  <th className="py-2.5 px-4 font-medium text-right">Margin %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {(view === 'monthly'
                  ? monthlyData.map((r) => ({ label: r.month, selling: r.selling, cost: r.cost, profit: r.profit }))
                  : view === 'daily'
                    ? dailyData.map((r) => ({ label: formatReadableDate(r.date), selling: r.selling, cost: r.cost, profit: r.profit }))
                    : view === 'customer'
                      ? customerData.map((r) => ({ label: r.name, selling: r.selling, cost: r.cost, profit: r.profit }))
                      : view === 'safari'
                        ? safariData.map((r) => ({ label: r.zone, selling: r.selling, cost: r.cost, profit: r.profit }))
                        : resortData.map((r) => ({ label: r.resort, selling: r.selling, cost: r.cost, profit: r.profit }))
                ).map((row) => {
                  const pct = row.selling > 0 ? ((row.profit / row.selling) * 100).toFixed(1) : '0.0';
                  return (
                    <tr key={row.label} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-medium text-slate-900">{row.label}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{formatINR(row.selling)}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-[#7C5836]">
                        {formatINR(row.cost)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#16A34A]">
                        {formatINR(row.profit)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{pct}%</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
