import { useState } from 'react';
import {
  ChevronDown,
  CircleCheck,
  Coins,
  Copy,
  ExternalLink,
  Info,
  Layers,
  LoaderCircle,
  Lock,
  RefreshCw,
  Search,
  TriangleExclamationPoint,
  X,
} from 'lucide-react';
import {
  formatClock,
  formatInteger,
  formatSol,
  formatTokenAmount,
  formatUsd,
  shortenAddress,
  tokenUsdValue,
} from '../lib/format';
import { getExplorerUrl } from '../lib/rpc';
import { copyText, emitToast } from '../lib/toast';
import type {
  AccountFilter,
  AccountSort,
  ClusterInfo,
  FilterCounts,
  ScanStatus,
  TokenAccountRow,
} from '../lib/types';

interface AccountsPanelProps {
  status: ScanStatus;
  accounts: TokenAccountRow[];
  visibleAccounts: TokenAccountRow[];
  counts: FilterCounts;
  filter: AccountFilter;
  onFilterChange: (filter: AccountFilter) => void;
  search: string;
  onSearchChange: (value: string) => void;
  sort: AccountSort;
  onSortChange: (sort: AccountSort) => void;
  selectedIds: Set<string>;
  onToggle: (id: string) => void;
  onSelectEmpty: () => void;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onRefresh: () => void;
  onOpenSettings: () => void;
  error: string | null;
  errorDetail: string | null;
  scannedAt: number | null;
  metadataPending: boolean;
  clusterInfo: ClusterInfo;
  rpcUrl: string;
}

const FILTERS: ReadonlyArray<{ id: AccountFilter; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'empty', label: '空账户' },
  { id: 'balance', label: '含余额' },
  { id: 'wsol', label: 'wSOL' },
  { id: 'locked', label: '不可关闭' },
];

type StatusTone = 'ok' | 'teal' | 'danger' | 'muted';

interface RowStatus {
  label: string;
  tone: StatusTone;
  title: string;
}

function statusFor(row: TokenAccountRow): RowStatus {
  switch (row.lockedReason) {
    case 'owner':
      return {
        label: '所有者不匹配',
        tone: 'muted',
        title: '链上解析出的账户所有者与当前钱包不一致。',
      };
    case 'closeAuthority':
      return {
        label: '无关闭权限',
        tone: 'muted',
        title: '该账户的关闭权限不在当前钱包，需要由关闭权限持有人操作。',
      };
    case 'uninitialized':
      return {
        label: '未初始化',
        tone: 'muted',
        title: '账户尚未初始化，无法识别为可关闭的代币账户。',
      };
    case 'frozen':
      return {
        label: '已冻结',
        tone: 'danger',
        title: '账户已被冻结且仍有余额，需要代币发行方先解冻才能烧毁。',
      };
    default:
      break;
  }

  if (row.isNative && row.amountRaw > 0n) {
    return {
      label: '解包并关闭',
      tone: 'teal',
      title: '关闭 wSOL 账户会将包装的 SOL 解包并返还到当前钱包。',
    };
  }
  if (row.amountRaw > 0n) {
    return {
      label: '烧毁后关闭',
      tone: 'danger',
      title: '关闭前需要先烧毁该账户内的全部代币余额。',
    };
  }
  return {
    label: '可关闭',
    tone: 'ok',
    title: row.frozen
      ? '账户已被冻结，但余额为零，仍可直接关闭并回收租金。'
      : '余额为零，可直接关闭并回收租金。',
  };
}

function hashHue(value: string): number {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) % 360;
  }
  return Math.abs(hash);
}

function TokenIcon({ row }: { row: TokenAccountRow }) {
  const [failed, setFailed] = useState(false);
  const symbol = row.metadata.symbol.trim();
  const fallbackLetter =
    symbol && symbol !== '未知代币' ? symbol.slice(0, 1).toUpperCase() : '?';
  const hue = hashHue(row.mint);

  if (row.metadata.icon && !failed) {
    return (
      <span className="token-icon" title={row.metadata.name}>
        <img
          src={row.metadata.icon}
          alt=""
          width={36}
          height={36}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      </span>
    );
  }

  return (
    <span
      className="token-icon token-icon--fallback"
      title={row.metadata.name}
      style={{
        background: `linear-gradient(135deg, hsl(${hue} 62% 36%), hsl(${(hue + 48) % 360} 60% 22%))`,
      }}
      aria-hidden="true"
    >
      {fallbackLetter}
    </span>
  );
}

function SkeletonTable() {
  return (
    <>
      <div className="skeleton-table" aria-hidden="true">
        {Array.from({ length: 5 }, (_, index) => (
          <div className="skeleton-row" key={index}>
            <span className="skeleton skeleton--check" />
            <span className="skeleton skeleton--token" />
            <span className="skeleton skeleton--short" />
            <span className="skeleton skeleton--short" />
            <span className="skeleton skeleton--short" />
            <span className="skeleton skeleton--badge" />
          </div>
        ))}
      </div>
      <div className="sr-only" role="status">
        正在扫描代币子账户…
      </div>
    </>
  );
}

export function AccountsPanel({
  status,
  accounts,
  visibleAccounts,
  counts,
  filter,
  onFilterChange,
  search,
  onSearchChange,
  sort,
  onSortChange,
  selectedIds,
  onToggle,
  onSelectEmpty,
  onSelectAll,
  onClearSelection,
  onRefresh,
  onOpenSettings,
  error,
  errorDetail,
  scannedAt,
  metadataPending,
  clusterInfo,
  rpcUrl,
}: AccountsPanelProps) {
  const loading = status === 'scanning' || status === 'idle';
  const ready = status === 'success';
  const failed = status === 'error';
  const cluster = clusterInfo.cluster ?? 'custom';

  const handleCopy = async (text: string, label: string) => {
    const copied = await copyText(text);
    emitToast(
      copied ? `${label}已复制。` : '复制失败，请手动选择并复制。',
      copied ? 'success' : 'error',
    );
  };

  const subtitle = failed
    ? '未能完成扫描'
    : loading
      ? '正在扫描 SPL Token 与 Token-2022 账户…'
      : accounts.length > 0
        ? `扫描到 ${formatInteger(accounts.length)} 个代币子账户`
        : '当前钱包没有代币子账户';

  return (
    <section className="panel accounts-panel" id="accounts" aria-labelledby="accounts-title">
      <div className="panel-head">
        <div>
          <div className="panel-title-row">
            <h2 id="accounts-title">代币子账户</h2>
            {ready && <span className="count-pill">{formatInteger(accounts.length)}</span>}
            {metadataPending && (
              <span className="metadata-pending">
                <LoaderCircle size={13} className="spin" aria-hidden="true" />
                识别代币信息…
              </span>
            )}
          </div>
          <p className="panel-sub">{subtitle}</p>
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={onRefresh}
          disabled={loading}
        >
          <RefreshCw
            size={15}
            className={loading ? 'spin' : ''}
            aria-hidden="true"
          />
          {loading ? '扫描中…' : '刷新'}
        </button>
      </div>

      {failed && (
        <div className="error-state">
          <div className="state-icon state-icon--error" aria-hidden="true">
            <TriangleExclamationPoint size={26} />
          </div>
          <h3>扫描失败</h3>
          <p>{error || '无法读取代币子账户，请检查 RPC 节点后重试。'}</p>
          <div className="state-actions">
            <button type="button" className="btn btn-primary btn-sm" onClick={onRefresh}>
              <RefreshCw size={15} aria-hidden="true" /> 重试
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenSettings}>
              打开 RPC 设置
            </button>
          </div>
          {errorDetail && (
            <details className="error-detail">
              <summary>技术详情</summary>
              <pre>{errorDetail}</pre>
            </details>
          )}
        </div>
      )}

      {loading && (
        <div className="accounts-loading">
          <SkeletonTable />
        </div>
      )}

      {ready && accounts.length === 0 && (
        <div className="empty-state">
          <div className="state-icon state-icon--teal" aria-hidden="true">
            <Coins size={28} />
          </div>
          <h3>没有找到代币子账户</h3>
          <p>
            当前钱包没有 SPL Token 或 Token-2022 代币账户。你的 SOL 没有被锁在子账户租金里。
          </p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onRefresh}>
            <RefreshCw size={15} aria-hidden="true" /> 重新扫描
          </button>
        </div>
      )}

      {ready && accounts.length > 0 && (
        <>
          {counts.locked > 0 && (
            <div className="notice notice--muted">
              <Lock size={15} aria-hidden="true" />
              <span>
                有 {formatInteger(counts.locked)} 个账户暂时无法处理：关闭权限不在当前钱包，或账户被冻结且仍有余额。
              </span>
            </div>
          )}

          <div className="accounts-toolbar">
            <div className="filter-tabs" role="group" aria-label="账户筛选">
              {FILTERS.map((entry) => (
                <button
                  type="button"
                  key={entry.id}
                  className={`filter-tab ${filter === entry.id ? 'is-active' : ''}`}
                  aria-pressed={filter === entry.id}
                  onClick={() => onFilterChange(entry.id)}
                >
                  {entry.label}
                  <span>{formatInteger(counts[entry.id])}</span>
                </button>
              ))}
            </div>

            <div className="search-field">
              <Search size={16} aria-hidden="true" />
              <input
                value={search}
                onChange={(event) => onSearchChange(event.target.value)}
                placeholder="搜索代币、Mint 或账户地址"
                aria-label="搜索代币、Mint 或账户地址"
                spellCheck={false}
              />
              {search && (
                <button
                  type="button"
                  className="search-clear"
                  onClick={() => onSearchChange('')}
                  aria-label="清空搜索"
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>

          <div className="accounts-toolbar accounts-toolbar--secondary">
            <div className="selection-actions">
              <button
                type="button"
                className="mini-action"
                onClick={onSelectEmpty}
                title="只选择余额为零、可立即关闭的账户"
              >
                <Coins size={14} aria-hidden="true" /> 选择空账户
              </button>
              <button
                type="button"
                className="mini-action"
                onClick={onSelectAll}
                title="选择所有可关闭账户。选择有余额账户后，执行时会要求确认烧毁。"
              >
                <Layers size={14} aria-hidden="true" /> 全选可关闭
              </button>
              <button
                type="button"
                className="mini-action mini-action--ghost"
                onClick={onClearSelection}
                disabled={selectedIds.size === 0}
              >
                清空
              </button>
              {selectedIds.size > 0 && (
                <span className="selected-count">已选 {formatInteger(selectedIds.size)}</span>
              )}
            </div>

            <label className="sort-field">
              <span>排序</span>
              <span className="sort-select-wrap">
                <select
                  value={sort}
                  onChange={(event) => onSortChange(event.target.value as AccountSort)}
                  aria-label="账户排序方式"
                >
                  <option value="rent">可回收 SOL</option>
                  <option value="value">余额价值</option>
                  <option value="name">代币名称</option>
                </select>
                <ChevronDown size={14} aria-hidden="true" />
              </span>
            </label>
          </div>

          <div className="table-hint">
            <Info size={14} aria-hidden="true" />
            <span>
              默认只选中空账户。勾选含余额账户后，必须在确认窗口中确认烧毁，交易才会继续。
            </span>
          </div>

          {visibleAccounts.length === 0 ? (
            <div className="no-results">
              <div className="state-icon state-icon--muted" aria-hidden="true">
                <Search size={22} />
              </div>
              <h3>没有匹配的账户</h3>
              <p>换一个关键词，或清除当前筛选条件。</p>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  onSearchChange('');
                  onFilterChange('all');
                }}
              >
                清除筛选
              </button>
            </div>
          ) : (
            <>
              <div className="mobile-table-hint">
                <Info size={13} aria-hidden="true" />
                左右滑动表格，查看完整余额与状态
              </div>
              <div className="table-wrap">
                <table className="accounts-table">
                <thead>
                  <tr>
                    <th className="col-check">
                      <span className="sr-only">选择</span>
                    </th>
                    <th>代币</th>
                    <th>余额</th>
                    <th>可回收 SOL</th>
                    <th>账户</th>
                    <th>状态</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleAccounts.map((row) => {
                    const selected = selectedIds.has(row.id);
                    const rowStatus = statusFor(row);
                    const usdValue = tokenUsdValue(row);
                    const usdText = usdValue === null ? null : formatUsd(usdValue);
                    const rowClass = [
                      'account-row',
                      selected ? 'is-selected' : '',
                      !row.canClose ? 'is-locked' : '',
                      selected && row.needsBurn ? 'is-burn-selected' : '',
                    ]
                      .filter(Boolean)
                      .join(' ');

                    return (
                      <tr key={row.id} className={rowClass}>
                        <td className="col-check">
                          <input
                            type="checkbox"
                            className={`row-check ${row.needsBurn ? 'row-check--burn' : ''}`}
                            checked={selected}
                            disabled={!row.canClose}
                            onChange={() => onToggle(row.id)}
                            aria-label={
                              row.canClose
                                ? `${selected ? '取消选择' : '选择'} ${row.metadata.symbol} 账户`
                                : `${row.metadata.symbol} 账户不可关闭`
                            }
                            title={
                              row.canClose
                                ? row.needsBurn
                                  ? '选择后将烧毁该账户的代币余额'
                                  : '选择该账户'
                                : '该账户当前不可关闭'
                            }
                          />
                        </td>

                        <td>
                          <div className="token-cell">
                            <TokenIcon row={row} />
                            <div className="token-copy">
                              <div className="token-name-line">
                                <span className="token-symbol">{row.metadata.symbol}</span>
                                {row.isNft && <span className="tag tag--nft">NFT</span>}
                                {row.isWsol && <span className="tag tag--wsol">wSOL</span>}
                                <span
                                  className={`tag ${row.programKind === 'spl' ? 'tag--spl' : 'tag--t22'}`}
                                >
                                  {row.programKind === 'spl' ? 'SPL' : 'Token-2022'}
                                </span>
                              </div>
                              <div className="token-subline" title={row.mint}>
                                {row.metadata.name}
                              </div>
                            </div>
                          </div>
                        </td>

                        <td>
                          <div className={`balance-amount ${row.amountRaw === 0n ? 'is-zero' : ''}`}>
                            {formatTokenAmount(row.amountRaw, row.decimals, 6)}
                          </div>
                          {row.amountRaw > 0n && usdText && (
                            <div className="balance-usd">≈ {usdText}</div>
                          )}
                        </td>

                        <td>
                          <div
                            className={`reclaim-value ${!row.canClose ? 'is-locked' : ''}`}
                            title={`${row.totalLamports.toLocaleString('en-US')} lamports`}
                          >
                            {formatSol(row.totalLamports)} <span>SOL</span>
                          </div>
                          {row.isNative && row.nativeLamports > 0 && (
                            <div className="reclaim-sub">
                              租金 {formatSol(row.rentLamports)} + 解包 {formatSol(row.nativeLamports)}
                            </div>
                          )}
                        </td>

                        <td>
                          <div className="account-cell">
                            <button
                              type="button"
                              className="address-button"
                              onClick={() => handleCopy(row.pubkey, '账户地址')}
                              title={`点击复制账户地址\n${row.pubkey}`}
                            >
                              <span className="mono">{shortenAddress(row.pubkey, 4)}</span>
                              <Copy size={13} aria-hidden="true" />
                            </button>
                            <a
                              className="explorer-link"
                              href={getExplorerUrl('address', row.pubkey, cluster, rpcUrl)}
                              target="_blank"
                              rel="noreferrer"
                              title="在区块浏览器中查看"
                              aria-label="在区块浏览器中查看该账户"
                              onClick={(event) => event.stopPropagation()}
                            >
                              <ExternalLink size={14} />
                            </a>
                          </div>
                        </td>

                        <td>
                          <span
                            className={`status-badge status-badge--${rowStatus.tone}`}
                            title={rowStatus.title}
                          >
                            <span className="status-dot" aria-hidden="true" />
                            {rowStatus.label}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                </table>
              </div>
            </>
          )}

          <div className="panel-foot">
            <span>
              {scannedAt ? (
                <>
                  <CircleCheck size={13} aria-hidden="true" /> 扫描于 {formatClock(scannedAt)}
                </>
              ) : (
                '已扫描'
              )}
            </span>
            <span>租金退回当前钱包，网络费在确认时扣除。</span>
          </div>
        </>
      )}
    </section>
  );
}
