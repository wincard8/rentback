import type { ReactNode } from 'react';
import {
  Coins,
  Flame,
  Layers,
  Wallet,
} from 'lucide-react';
import { formatInteger, formatSol } from '../lib/format';

interface StatsGridProps {
  loading: boolean;
  error: boolean;
  total: number;
  emptyClosable: number;
  balanceCount: number;
  solBalance: number | null;
}

interface StatCardProps {
  icon: ReactNode;
  label: string;
  hint: string;
  value: string;
  loading: boolean;
  tone: 'purple' | 'teal' | 'amber' | 'blue';
}

function StatCard({ icon, label, hint, value, loading, tone }: StatCardProps) {
  return (
    <article className={`stat-card stat-card--${tone}`}>
      <div className="stat-icon" aria-hidden="true">
        {icon}
      </div>
      <div className="stat-copy">
        <span className="stat-label">{label}</span>
        {loading ? (
          <span className="stat-skeleton" aria-hidden="true" />
        ) : (
          <strong className="stat-value">{value}</strong>
        )}
        <span className="stat-hint">{hint}</span>
      </div>
    </article>
  );
}

export function StatsGrid({
  loading,
  error,
  total,
  emptyClosable,
  balanceCount,
  solBalance,
}: StatsGridProps) {
  const dash = error ? '—' : '';
  const solValue =
    error || solBalance === null
      ? '—'
      : `${formatSol(solBalance, { maxDecimals: 4 })} SOL`;

  return (
    <section className="stats-grid" aria-label="账户概览">
      <StatCard
        tone="purple"
        icon={<Layers size={19} />}
        label="子账户总数"
        hint="SPL Token + Token-2022"
        value={dash || formatInteger(total)}
        loading={loading}
      />
      <StatCard
        tone="teal"
        icon={<Coins size={19} />}
        label="可立即回收"
        hint="空账户 · 直接关闭"
        value={dash || formatInteger(emptyClosable)}
        loading={loading}
      />
      <StatCard
        tone="amber"
        icon={<Flame size={19} />}
        label="含余额账户"
        hint="关闭前烧毁或解包"
        value={dash || formatInteger(balanceCount)}
        loading={loading}
      />
      <StatCard
        tone="blue"
        icon={<Wallet size={19} />}
        label="钱包 SOL"
        hint="当前可用余额"
        value={solValue}
        loading={loading}
      />
    </section>
  );
}
