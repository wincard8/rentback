import { useId, useMemo, useState } from 'react';
import { useConnection, useWallet } from '@solana/wallet-adapter-react';
import {
  CircleCheck,
  CircleX,
  Coins,
  ExternalLink,
  Flame,
  Info,
  LoaderCircle,
  ShieldCheck,
  TriangleExclamationPoint,
  Wallet,
  X,
} from 'lucide-react';
import { executeBurnClose } from '../lib/execute';
import { errorDetail, friendlyError, sanitizeErrorText } from '../lib/errors';
import {
  formatSol,
  formatTokenAmount,
  formatUsd,
  shortenAddress,
  tokenUsdValue,
} from '../lib/format';
import { getExplorerUrl } from '../lib/rpc';
import { batchFeeLamports, planBatches } from '../lib/solana';
import { copyText, emitToast } from '../lib/toast';
import type {
  ClusterInfo,
  ExecutionOutcome,
  ExecutionProgress,
  TokenAccountRow,
} from '../lib/types';
import { Modal } from './Modal';

interface FlowModalProps {
  rows: TokenAccountRow[];
  clusterInfo: ClusterInfo;
  rpcUrl: string;
  priorityFeeMicroLamports: number;
  solBalance: number | null;
  onClose: () => void;
  onFinished: (outcome: ExecutionOutcome) => void;
}

type Phase = 'confirm' | 'running' | 'result';

function progressCopy(progress: ExecutionProgress): { title: string; detail: string } {
  switch (progress.stage) {
    case 'verifying':
      return { title: '正在核对链上状态', detail: '确认余额与账户状态没有发生变化。' };
    case 'signing':
      return {
        title: '请在钱包中确认签名',
        detail:
          progress.totalBatches > 0
            ? `第 ${progress.batchIndex + 1} / ${progress.totalBatches} 笔交易 · 本批 ${progress.currentBatchCount} 个账户`
            : '正在准备交易。',
      };
    case 'sending':
      return { title: '正在发送交易', detail: '交易正在广播到 Solana 网络。' };
    case 'confirming':
      return { title: '等待区块确认', detail: '交易已提交，正在等待网络确认。' };
    case 'confirmed':
      return { title: '本批已完成', detail: '继续处理下一批账户。' };
    case 'done':
      return { title: '全部完成', detail: '正在整理结果。' };
    case 'stopped':
      return { title: '操作已停止', detail: '正在整理结果。' };
    default:
      return { title: '正在处理', detail: '请稍候。' };
  }
}

export function FlowModal({
  rows,
  clusterInfo,
  rpcUrl,
  priorityFeeMicroLamports,
  solBalance,
  onClose,
  onFinished,
}: FlowModalProps) {
  const titleId = useId();
  const { connection } = useConnection();
  const { publicKey, signTransaction } = useWallet();
  const [phase, setPhase] = useState<Phase>('confirm');
  const [acknowledged, setAcknowledged] = useState(false);
  const [progress, setProgress] = useState<ExecutionProgress | null>(null);
  const [outcome, setOutcome] = useState<ExecutionOutcome | null>(null);

  const burnRows = useMemo(() => rows.filter((row) => row.needsBurn), [rows]);
  const wsolRows = useMemo(
    () => rows.filter((row) => row.isNative && row.amountRaw > 0n),
    [rows],
  );
  const hasBurn = burnRows.length > 0;
  const burnNftCount = burnRows.filter((row) => row.isNft).length;

  const totals = useMemo(() => {
    let grossLamports = 0;
    let rentLamports = 0;
    let wsolLamports = 0;
    let burnUsd = 0;
    for (const row of rows) {
      grossLamports += row.totalLamports;
      rentLamports += row.rentLamports;
      wsolLamports += row.nativeLamports;
      if (row.needsBurn) burnUsd += tokenUsdValue(row) ?? 0;
    }
    return { grossLamports, rentLamports, wsolLamports, burnUsd };
  }, [rows]);

  const planInfo = useMemo(() => {
    if (!publicKey) {
      return { count: 0, feeLamports: 0, firstBatchFee: 0, error: '钱包尚未连接。' };
    }
    try {
      const plans = planBatches(rows, publicKey, priorityFeeMicroLamports);
      const feeLamports = plans.reduce(
        (sum, plan) => sum + batchFeeLamports(plan, priorityFeeMicroLamports),
        0,
      );
      const firstBatchFee = plans[0]
        ? batchFeeLamports(plans[0], priorityFeeMicroLamports)
        : 0;
      return { count: plans.length, feeLamports, firstBatchFee, error: null };
    } catch (error) {
      return {
        count: 0,
        feeLamports: 0,
        firstBatchFee: 0,
        error: friendlyError(error, '无法预估网络费，请刷新后重试。'),
      };
    }
  }, [priorityFeeMicroLamports, publicKey, rows]);

  const netLamports = totals.grossLamports - planInfo.feeLamports;
  const lowBalance =
    solBalance !== null && planInfo.firstBatchFee > 0 && solBalance < planInfo.firstBatchFee;

  let blockingReason: string | null = planInfo.error;
  if (!blockingReason && !publicKey) blockingReason = '钱包尚未连接，请重新连接。';
  if (!blockingReason && !signTransaction) blockingReason = '当前钱包不支持签名交易。';
  if (!blockingReason && lowBalance) {
    blockingReason = `SOL 余额低于首批交易费用（约 ${formatSol(planInfo.firstBatchFee, {
      maxDecimals: 9,
    })} SOL），请先补充少量 SOL。`;
  }
  if (!blockingReason && netLamports <= 0) {
    blockingReason = '预估网络费高于可回收金额，请降低优先费或减少所选账户。';
  }
  if (!blockingReason && hasBurn && !acknowledged) {
    blockingReason = '请先勾选确认，同意烧毁上述代币余额。';
  }

  const cluster = clusterInfo.cluster ?? 'custom';
  const ownerAddress = publicKey?.toBase58() ?? '';

  const handleConfirm = async () => {
    if (!publicKey || !signTransaction || blockingReason || phase === 'running') return;

    setPhase('running');
    setProgress({
      stage: 'verifying',
      batchIndex: 0,
      totalBatches: 0,
      completedBatches: 0,
      totalAccounts: rows.length,
      completedAccounts: 0,
      currentBatchCount: 0,
      signatures: [],
    });

    let result: ExecutionOutcome;
    try {
      result = await executeBurnClose({
        rows,
        owner: publicKey,
        connection,
        signTransaction,
        priorityFeeMicroLamports,
        onProgress: setProgress,
      });
    } catch (error) {
      result = {
        status: 'error',
        completedIds: [],
        signatures: [],
        totalAccountCount: rows.length,
        error: friendlyError(error, '交易执行过程中出现异常。'),
        detail: sanitizeErrorText(errorDetail(error)),
      };
    }

    setOutcome(result);
    setPhase('result');
    onFinished(result);
  };

  if (phase === 'running') {
    const current = progress ?? {
      stage: 'verifying' as const,
      batchIndex: 0,
      totalBatches: 0,
      completedBatches: 0,
      totalAccounts: rows.length,
      completedAccounts: 0,
      currentBatchCount: 0,
      signatures: [],
    };
    const { title, detail } = progressCopy(current);
    const percent =
      current.totalAccounts > 0
        ? Math.min(100, Math.round((current.completedAccounts / current.totalAccounts) * 100))
        : 0;

    return (
      <Modal onClose={onClose} labelledBy={titleId} dismissible={false} className="modal--flow">
        <div className="modal-header">
          <div className="modal-icon modal-icon--teal" aria-hidden="true">
            <LoaderCircle size={21} className="spin" />
          </div>
          <div className="modal-heading">
            <h2 id={titleId}>{hasBurn ? '正在烧毁并关闭' : '正在回收租金'}</h2>
            <p>请不要关闭页面，每批交易都会请求你的钱包签名。</p>
          </div>
        </div>

        <div className="modal-body flow-progress" aria-live="polite">
          <div className="progress-headline">
            <strong>{title}</strong>
            <span>{detail}</span>
          </div>

          <div
            className={`progress-track ${current.totalBatches === 0 ? 'is-indeterminate' : ''}`}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
          >
            <span style={{ width: `${percent}%` }} />
          </div>

          <div className="progress-meta">
            <span>
              已处理 {current.completedAccounts} / {current.totalAccounts} 个账户
            </span>
            {current.totalBatches > 0 && (
              <span>
                交易 {Math.min(current.batchIndex + 1, current.totalBatches)} / {current.totalBatches}
              </span>
            )}
          </div>

          {current.signatures.length > 0 && (
            <div className="progress-confirmed">
              <CircleCheck size={15} aria-hidden="true" />
              已确认 {current.signatures.length} 笔交易
            </div>
          )}

          {hasBurn && (
            <div className="progress-warning">
              <Flame size={16} aria-hidden="true" />
              <span>正在执行烧毁操作。代币余额一旦烧毁将无法恢复。</span>
            </div>
          )}
        </div>
      </Modal>
    );
  }

  if (phase === 'result' && outcome) {
    const completedSet = new Set(outcome.completedIds);
    const completedRows = rows.filter((row) => completedSet.has(row.id));
    const completedBurnRows = completedRows.filter((row) => row.needsBurn);
    const completedWsolRows = completedRows.filter(
      (row) => row.isNative && row.amountRaw > 0n,
    );
    const completedGross = completedRows.reduce((sum, row) => sum + row.totalLamports, 0);
    const completedFees = outcome.signatures.reduce(
      (sum, signature) => sum + signature.plannedFeeLamports,
      0,
    );
    const completedNet = completedGross - completedFees;
    const remaining = rows.length - outcome.completedIds.length;

    const resultTone =
      outcome.status === 'success'
        ? 'success'
        : outcome.status === 'cancelled'
          ? 'warning'
          : outcome.status === 'stale'
            ? 'warning'
            : 'error';

    const resultTitle =
      outcome.status === 'success'
        ? '回收完成'
        : outcome.status === 'cancelled'
          ? '已取消签名'
          : outcome.status === 'stale'
            ? '账户状态已变化'
            : '操作未完成';

    const resultMessage =
      outcome.status === 'success'
        ? '交易已确认，租金已返还到你的钱包。'
        : outcome.error || '操作没有完成。';

    return (
      <Modal onClose={onClose} labelledBy={titleId} className="modal--flow">
        <div className="modal-header">
          <div className={`modal-icon modal-icon--${resultTone}`} aria-hidden="true">
            {resultTone === 'success' ? (
              <CircleCheck size={22} />
            ) : resultTone === 'warning' ? (
              <CircleX size={22} />
            ) : (
              <TriangleExclamationPoint size={22} />
            )}
          </div>
          <div className="modal-heading">
            <h2 id={titleId}>{resultTitle}</h2>
            <p>{resultMessage}</p>
          </div>
          <button type="button" className="modal-close" onClick={onClose} aria-label="关闭">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body flow-result">
          {completedRows.length > 0 && (
            <>
              <div className="result-stats">
                <div>
                  <span>已关闭账户</span>
                  <strong>{completedRows.length}</strong>
                  <small>本次完成后已移除</small>
                </div>
                <div>
                  <span>回收金额</span>
                  <strong>{formatSol(completedGross)} SOL</strong>
                  <small>
                    租金 {formatSol(completedRows.reduce((sum, row) => sum + row.rentLamports, 0))}
                    {completedWsolRows.length > 0
                      ? ` · wSOL 解包 ${formatSol(
                          completedRows.reduce((sum, row) => sum + row.nativeLamports, 0),
                        )}`
                      : ''}
                  </small>
                </div>
                <div>
                  <span>网络费（预估）</span>
                  <strong>{formatSol(completedFees)} SOL</strong>
                  <small>预计净回收 {formatSol(completedNet)} SOL</small>
                </div>
              </div>

              {completedBurnRows.length > 0 && (
                <div className="result-burned">
                  <Flame size={15} aria-hidden="true" />
                  已烧毁 {completedBurnRows.length} 个账户中的代币余额
                </div>
              )}

              {outcome.status !== 'success' && remaining > 0 && (
                <div className="result-remaining">
                  尚有 {remaining} 个账户未处理，你可以关闭窗口后重新选择。
                </div>
              )}
            </>
          )}

          {outcome.pendingSignature && (
            <div className="pending-box">
              <TriangleExclamationPoint size={18} aria-hidden="true" />
              <div>
                <strong>交易已提交，请核查状态</strong>
                <p>
                  这笔交易可能已经上链，也可能仍在等待确认。请先在区块浏览器查看结果，再决定是否重试。
                </p>
                <a
                  className="signature-link"
                  href={getExplorerUrl('tx', outcome.pendingSignature, cluster, rpcUrl)}
                  target="_blank"
                  rel="noreferrer"
                >
                  <span className="mono">{shortenAddress(outcome.pendingSignature, 7)}</span>
                  <ExternalLink size={13} aria-hidden="true" />
                </a>
              </div>
            </div>
          )}

          {outcome.signatures.length > 0 && (
            <div className="signature-list">
              <div className="signature-list-title">
                已确认交易 · {outcome.signatures.length} 笔
              </div>
              {outcome.signatures.map((signature) => (
                <a
                  key={signature.signature}
                  className="signature-row"
                  href={getExplorerUrl('tx', signature.signature, cluster, rpcUrl)}
                  target="_blank"
                  rel="noreferrer"
                >
                  <span className="mono">{shortenAddress(signature.signature, 7)}</span>
                  <span className="signature-row-meta">
                    {signature.accountCount} 个账户
                    {signature.burnedCount > 0 ? ` · 烧毁 ${signature.burnedCount}` : ''}
                  </span>
                  <ExternalLink size={13} aria-hidden="true" />
                </a>
              ))}
            </div>
          )}

          {outcome.detail && (
            <details className="result-detail">
              <summary>技术详情</summary>
              <pre>{outcome.detail}</pre>
            </details>
          )}

          {outcome.status === 'success' && ownerAddress && (
            <div className="result-destination">
              <Wallet size={15} aria-hidden="true" />
              <span>回收至</span>
              <button
                type="button"
                className="address-button"
                title="点击复制地址"
                onClick={async () => {
                  const copied = await copyText(ownerAddress);
                  emitToast(copied ? '钱包地址已复制。' : '复制失败，请手动复制。', copied ? 'success' : 'error');
                }}
              >
                <span className="mono">{shortenAddress(ownerAddress, 5)}</span>
              </button>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-primary" onClick={onClose}>
            {outcome.status === 'success' ? '完成' : '关闭'}
          </button>
        </div>
      </Modal>
    );
  }

  const confirmDisabled = Boolean(blockingReason) || (hasBurn && !acknowledged);
  const burnUsdText = totals.burnUsd > 0 ? formatUsd(totals.burnUsd) : null;

  return (
    <Modal onClose={onClose} labelledBy={titleId} className="modal--flow">
      <div className="modal-header">
        <div
          className={`modal-icon ${hasBurn ? 'modal-icon--danger' : 'modal-icon--teal'}`}
          aria-hidden="true"
        >
          {hasBurn ? <Flame size={21} /> : <Coins size={21} />}
        </div>
        <div className="modal-heading">
          <h2 id={titleId}>{hasBurn ? '确认烧毁并关闭' : '确认回收租金'}</h2>
          <p>请核对以下信息。所有交易都由你的钱包签名，操作不可撤销。</p>
        </div>
        <button type="button" className="modal-close" onClick={onClose} aria-label="关闭">
          <X size={18} />
        </button>
      </div>

      <div className="modal-body">
        <div className="flow-summary">
          <span className="flow-summary-label">预计净到账</span>
          <div className={`flow-summary-amount ${netLamports <= 0 ? 'is-negative' : ''}`}>
            {formatSol(netLamports)} <span>SOL</span>
          </div>
          <div className="flow-summary-sub">
            <Wallet size={14} aria-hidden="true" />
            回收至 <span className="mono">{shortenAddress(ownerAddress, 5)}</span>
            <span className="flow-summary-batches">共 {planInfo.count} 笔交易</span>
          </div>
        </div>

        <div className="flow-detail-list">
          <div>
            <span>关闭账户</span>
            <strong>{rows.length} 个</strong>
          </div>
          <div>
            <span>可回收租金</span>
            <strong>{formatSol(totals.rentLamports)} SOL</strong>
          </div>
          {totals.wsolLamports > 0 && (
            <div>
              <span>wSOL 解包</span>
              <strong>{formatSol(totals.wsolLamports)} SOL</strong>
            </div>
          )}
          <div>
            <span>网络费（预估）</span>
            <strong>{formatSol(planInfo.feeLamports)} SOL</strong>
          </div>
        </div>

        {hasBurn && (
          <div className="burn-block">
            <div className="burn-block-title">
              <Flame size={16} aria-hidden="true" />
              将永久烧毁以下 {burnRows.length} 个账户的代币余额
            </div>
            <div className="burn-list">
              {burnRows.map((row) => {
                const usd = tokenUsdValue(row);
                const usdText = usd === null ? null : formatUsd(usd);
                return (
                  <div className="burn-item" key={row.id}>
                    <div className="burn-item-name">
                      <strong>{row.metadata.symbol}</strong>
                      {row.isNft && <span className="tag tag--nft">NFT</span>}
                    </div>
                    <div className="burn-item-value">
                      <span>
                        {formatTokenAmount(row.amountRaw, row.decimals, 6)} {row.metadata.symbol}
                      </span>
                      {usdText && <small>≈ {usdText}</small>}
                    </div>
                  </div>
                );
              })}
            </div>
            {(burnUsdText || burnNftCount > 0) && (
              <div className="burn-block-meta">
                {burnUsdText && <span>参考价值 ≈ {burnUsdText}</span>}
                {burnNftCount > 0 && <span>其中包含 {burnNftCount} 个疑似 NFT，请务必确认。</span>}
              </div>
            )}
            <label className={`confirm-check ${acknowledged ? 'is-checked' : ''}`}>
              <input
                type="checkbox"
                checked={acknowledged}
                onChange={(event) => setAcknowledged(event.target.checked)}
              />
              <span>
                我确认烧毁上述 {burnRows.length} 个账户中的代币余额，并理解该操作不可逆、无法恢复。
              </span>
            </label>
          </div>
        )}

        {!hasBurn && (
          <div className="modal-note modal-note--teal">
            <Info size={16} aria-hidden="true" />
            <span>
              本次不会烧毁任何代币余额。空账户将直接关闭，租金返还到当前钱包。
              {wsolRows.length > 0 &&
                ` ${wsolRows.length} 个 wSOL 账户会被解包为 SOL 并关闭。`}
            </span>
          </div>
        )}

        {hasBurn && wsolRows.length > 0 && (
          <div className="modal-note">
            <Info size={16} aria-hidden="true" />
            <span>
              另有 {wsolRows.length} 个 wSOL 账户不会被烧毁，关闭时会自动解包为 SOL 并返还。
            </span>
          </div>
        )}

        {blockingReason && (
          <div className="warning-box">
            <TriangleExclamationPoint size={16} aria-hidden="true" />
            <span>{blockingReason}</span>
          </div>
        )}

        <div className="flow-footnote">
          <ShieldCheck size={15} aria-hidden="true" />
          <span>
            交易会按大小分批发送，每批都需要你在钱包中确认。执行前会再次核对链上状态，若余额发生变化将暂停。
          </span>
        </div>
      </div>

      <div className="modal-footer">
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          取消
        </button>
        <button
          type="button"
          className={`btn ${hasBurn ? 'btn-danger' : 'btn-primary'}`}
          onClick={handleConfirm}
          disabled={confirmDisabled}
          title={blockingReason ?? undefined}
        >
          {hasBurn ? <Flame size={17} aria-hidden="true" /> : <Coins size={17} aria-hidden="true" />}
          {hasBurn ? `签名并烧毁 ${rows.length} 个账户` : `签名并回收 ${rows.length} 个账户`}
        </button>
      </div>
    </Modal>
  );
}
