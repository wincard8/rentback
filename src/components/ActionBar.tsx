import {
  Coins,
  Flame,
  TriangleExclamationPoint,
} from 'lucide-react';
import { formatInteger, formatSol, formatUsd } from '../lib/format';

interface ActionBarProps {
  selectedCount: number;
  burnCount: number;
  nftCount: number;
  wsolCount: number;
  feeLamports: number;
  netLamports: number;
  burnUsd: number;
  disabledReason: string | null;
  onClear: () => void;
  onExecute: () => void;
}

export function ActionBar({
  selectedCount,
  burnCount,
  nftCount,
  wsolCount,
  feeLamports,
  netLamports,
  burnUsd,
  disabledReason,
  onClear,
  onExecute,
}: ActionBarProps) {
  if (selectedCount === 0) return null;

  const hasBurn = burnCount > 0;
  const burnUsdText = burnCount > 0 ? formatUsd(burnUsd) : null;
  const actionLabel = hasBurn ? '烧毁并关闭' : wsolCount > 0 ? '解包并回收' : '回收租金';

  return (
    <div className="action-bar" role="region" aria-label="回收操作">
      <div className="shell action-bar-inner">
        <div className="action-summary">
          <div className="action-title">
            已选 <strong>{formatInteger(selectedCount)}</strong> 个账户
          </div>
          <div className="action-meta">
            {hasBurn && (
              <span className="meta-badge meta-badge--danger">
                <Flame size={13} aria-hidden="true" /> 烧毁 {formatInteger(burnCount)} 个余额
              </span>
            )}
            {wsolCount > 0 && (
              <span className="meta-badge meta-badge--teal">解包 {formatInteger(wsolCount)} 个 wSOL</span>
            )}
            {burnUsdText && <span className="meta-text">参考价值 ≈ {burnUsdText}</span>}
            {nftCount > 0 && (
              <span className="meta-badge meta-badge--danger">含 {formatInteger(nftCount)} 个疑似 NFT</span>
            )}
          </div>
          {disabledReason && (
            <div className="action-warning">
              <TriangleExclamationPoint size={14} aria-hidden="true" />
              <span>{disabledReason}</span>
            </div>
          )}
        </div>

        <div className="action-amount">
          <span className="action-amount-label">预计净回收</span>
          <strong className={netLamports <= 0 ? 'is-negative' : ''}>
            {formatSol(netLamports)} <span>SOL</span>
          </strong>
          <span className="action-fee">网络费 ≈ {formatSol(feeLamports)} SOL</span>
        </div>

        <div className="action-buttons">
          <button type="button" className="btn btn-ghost" onClick={onClear}>
            取消选择
          </button>
          <button
            type="button"
            className={`btn ${hasBurn ? 'btn-danger' : 'btn-primary'}`}
            onClick={onExecute}
            disabled={Boolean(disabledReason)}
            title={disabledReason ?? undefined}
          >
            {hasBurn ? (
              <Flame size={17} aria-hidden="true" />
            ) : (
              <Coins size={17} aria-hidden="true" />
            )}
            {actionLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
