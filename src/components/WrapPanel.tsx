import { useEffect, useMemo, useState } from 'react';
import { useConnection, useWallet } from '@solana/wallet-adapter-react';
import {
  ArrowLeftRight,
  ArrowRight,
  Info,
  LoaderCircle,
  RefreshCw,
  TriangleExclamationPoint,
} from 'lucide-react';
import { friendlyError } from '../lib/errors';
import { formatSol } from '../lib/format';
import { emitToast } from '../lib/toast';
import {
  TOKEN_ACCOUNT_SIZE,
  getWsolAta,
  unwrapFeeLamports,
  unwrapWsol,
  wrapFeeLamports,
  wrapSol,
} from '../lib/wrap';
import type { ScanStatus, TokenAccountRow } from '../lib/types';

const LAMPORTS_PER_SOL = 1_000_000_000;
const DEFAULT_TOKEN_ACCOUNT_RENT_LAMPORTS = 754_475;
const WRAP_MAX_BUFFER_LAMPORTS = 10_000;

interface WrapPanelProps {
  status: ScanStatus;
  accounts: TokenAccountRow[];
  solBalance: number | null;
  priorityFeeMicroLamports: number;
  onRefresh: () => void;
}

interface WrapSnapshot {
  solBalance: number;
  wsolLamports: number;
  wsolAtaExists: boolean;
  wsolRentLamports: number | null;
  wsolCanClose: boolean;
  extraWsolCount: number;
}

function parseSolToLamports(value: string): bigint | null {
  const text = value.trim();
  if (!text || !/^\d{0,12}(\.\d{0,9})?$/.test(text) || !/\d/.test(text)) return null;
  const [wholePart, fractionPart = ''] = text.split('.');
  const whole = wholePart ? BigInt(wholePart) : 0n;
  const fraction = BigInt((fractionPart + '000000000').slice(0, 9));
  return whole * BigInt(LAMPORTS_PER_SOL) + fraction;
}

function lamportsToSolInput(lamports: bigint): string {
  const whole = lamports / BigInt(LAMPORTS_PER_SOL);
  const fraction = (lamports % BigInt(LAMPORTS_PER_SOL))
    .toString()
    .padStart(9, '0')
    .replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

export function WrapPanel({
  status,
  accounts,
  solBalance,
  priorityFeeMicroLamports,
  onRefresh,
}: WrapPanelProps) {
  const { connection } = useConnection();
  const { publicKey, signTransaction } = useWallet();
  const ownerAddress = publicKey?.toBase58() ?? null;
  const wsolAta = useMemo(() => (publicKey ? getWsolAta(publicKey) : null), [publicKey]);

  const [snapshot, setSnapshot] = useState<WrapSnapshot | null>(null);
  const [amountText, setAmountText] = useState('');
  const [busy, setBusy] = useState<'wrap' | 'unwrap' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [missingAtaRentLamports, setMissingAtaRentLamports] = useState<number | null>(null);

  useEffect(() => {
    setSnapshot(null);
    setAmountText('');
    setBusy(null);
    setActionError(null);
    setMissingAtaRentLamports(null);
  }, [ownerAddress]);

  useEffect(() => {
    if (status !== 'success' || !ownerAddress || solBalance === null || !wsolAta) return;

    const ataAddress = wsolAta.toBase58();
    const wsolRows = accounts.filter((row) => row.isWsol);
    const ataRow = wsolRows.find((row) => row.pubkey === ataAddress);

    setSnapshot({
      solBalance,
      wsolLamports: ataRow?.nativeLamports ?? 0,
      wsolAtaExists: Boolean(ataRow),
      wsolRentLamports: ataRow?.rentLamports ?? null,
      wsolCanClose: ataRow?.canClose ?? false,
      extraWsolCount: wsolRows.filter((row) => row.pubkey !== ataAddress).length,
    });
  }, [accounts, ownerAddress, solBalance, status, wsolAta]);

  useEffect(() => {
    if (!ownerAddress || !snapshot || snapshot.wsolAtaExists) return;

    let cancelled = false;
    void connection
      .getMinimumBalanceForRentExemption(TOKEN_ACCOUNT_SIZE, 'confirmed')
      .then((value) => {
        if (!cancelled) setMissingAtaRentLamports(value);
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [connection, ownerAddress, snapshot]);

  const feeWrap = wrapFeeLamports(priorityFeeMicroLamports);
  const feeUnwrap = unwrapFeeLamports(priorityFeeMicroLamports);
  const rentForWrap = snapshot?.wsolAtaExists
    ? 0
    : (missingAtaRentLamports ?? DEFAULT_TOKEN_ACCOUNT_RENT_LAMPORTS);
  const unwrapRent = snapshot?.wsolRentLamports ?? 0;
  const maxWrapLamports = snapshot
    ? Math.max(0, snapshot.solBalance - feeWrap - rentForWrap - WRAP_MAX_BUFFER_LAMPORTS)
    : 0;

  const amountLamports = parseSolToLamports(amountText);
  let amountError: string | null = null;
  if (status === 'success' && snapshot && amountText.trim()) {
    if (amountLamports === null) {
      amountError = '请输入有效的 SOL 数量（最多 9 位小数）。';
    } else if (amountLamports <= 0n) {
      amountError = '金额必须大于 0。';
    } else if (amountLamports > BigInt(maxWrapLamports)) {
      amountError = `超过可用余额（最多可包装 ${formatSol(maxWrapLamports, {
        maxDecimals: 9,
      })} SOL）。`;
    }
  }

  const wrapBalanceBlocked =
    snapshot !== null && snapshot.solBalance <= feeWrap + rentForWrap;
  const wrapDisabled =
    busy !== null ||
    status !== 'success' ||
    !snapshot ||
    !signTransaction ||
    amountLamports === null ||
    amountLamports <= 0n ||
    amountError !== null ||
    wrapBalanceBlocked ||
    (snapshot !== null &&
      BigInt(snapshot.solBalance) <
        amountLamports + BigInt(feeWrap + rentForWrap));

  let unwrapDisabledReason: string | null = null;
  if (status === 'error') unwrapDisabledReason = '余额刷新失败，暂时无法解包。';
  else if (status !== 'success') unwrapDisabledReason = '正在更新链上余额。';
  else if (!snapshot) unwrapDisabledReason = '正在读取钱包余额。';
  else if (!signTransaction) unwrapDisabledReason = '当前钱包不支持签名交易。';
  else if (!snapshot.wsolAtaExists) unwrapDisabledReason = '还没有 wSOL 关联账户。';
  else if (snapshot.wsolLamports <= 0) unwrapDisabledReason = '当前没有可解包的 wSOL。';
  else if (!snapshot.wsolCanClose) unwrapDisabledReason = '该 wSOL 账户的关闭权限不在当前钱包。';
  else if (snapshot.solBalance < feeUnwrap) {
    unwrapDisabledReason = 'SOL 余额不足以支付解包网络费，请先充入少量 SOL。';
  }

  const unwrapDisabled = busy !== null || unwrapDisabledReason !== null;

  const handleMax = () => {
    if (maxWrapLamports <= 0) return;
    setAmountText(lamportsToSolInput(BigInt(Math.floor(maxWrapLamports))));
    setActionError(null);
  };

  const handleAmountChange = (value: string) => {
    const normalized = value.replace(/,/g, '.');
    if (normalized === '' || /^\d{0,12}(\.\d{0,9})?$/.test(normalized)) {
      setAmountText(normalized);
      setActionError(null);
    }
  };

  const handleWrap = async () => {
    if (
      !publicKey ||
      !signTransaction ||
      !snapshot ||
      amountLamports === null ||
      amountLamports <= 0n ||
      wrapDisabled
    ) {
      return;
    }

    setBusy('wrap');
    setActionError(null);
    try {
      const result = await wrapSol({
        connection,
        owner: publicKey,
        amountLamports,
        priorityFeeMicroLamports,
        signTransaction,
      });

      if (result.status === 'success') {
        const amount = result.amountLamports ?? Number(amountLamports);
        setAmountText('');
        emitToast(
          `已包装 ${formatSol(amount, { maxDecimals: 9 })} SOL 为 wSOL。`,
          'success',
        );
        onRefresh();
      } else if (result.status === 'cancelled') {
        emitToast('已取消钱包签名。', 'info');
      } else {
        setActionError(result.error || '包装 SOL 失败，请稍后重试。');
      }
    } catch (error) {
      setActionError(friendlyError(error, '包装 SOL 失败，请稍后重试。'));
    } finally {
      setBusy(null);
    }
  };

  const handleUnwrap = async () => {
    if (!publicKey || !signTransaction || !snapshot || unwrapDisabled) return;

    setBusy('unwrap');
    setActionError(null);
    try {
      const result = await unwrapWsol({
        connection,
        owner: publicKey,
        priorityFeeMicroLamports,
        signTransaction,
      });

      if (result.status === 'success') {
        const amount = result.amountLamports ?? snapshot.wsolLamports;
        emitToast(
          `已解包 ${formatSol(amount, { maxDecimals: 9 })} wSOL 为 SOL，并回收 wSOL 账户租金。`,
          'success',
        );
        onRefresh();
      } else if (result.status === 'cancelled') {
        emitToast('已取消钱包签名。', 'info');
      } else {
        setActionError(result.error || '解包 wSOL 失败，请稍后重试。');
      }
    } catch (error) {
      setActionError(friendlyError(error, '解包 wSOL 失败，请稍后重试。'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="panel wrap-panel" id="wrap" aria-labelledby="wrap-title">
      <div className="panel-head">
        <div>
          <div className="panel-title-row">
            <h2 id="wrap-title">SOL ⇄ wSOL</h2>
            <span className="count-pill">Wrap / Unwrap</span>
            {status === 'scanning' && (
              <span className="metadata-pending">
                <LoaderCircle size={13} className="spin" aria-hidden="true" />
                更新余额…
              </span>
            )}
          </div>
          <p className="panel-sub">
            把 SOL 包装成 wSOL 用于链上操作，或把全部 wSOL 解包回 SOL。解包会关闭 wSOL 关联账户并返还租金。
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={onRefresh}
          disabled={status === 'scanning'}
        >
          <RefreshCw
            size={15}
            className={status === 'scanning' ? 'spin' : ''}
            aria-hidden="true"
          />
          {status === 'scanning' ? '更新中…' : '刷新'}
        </button>
      </div>

      {status === 'error' && snapshot && (
        <div className="notice notice--muted">
          <TriangleExclamationPoint size={15} aria-hidden="true" />
          <span>余额刷新失败，当前数据可能已过期；请先修复 RPC 后刷新再操作。</span>
        </div>
      )}

      {!snapshot ? (
        <div className="wrap-empty">
          {status === 'error' ? (
            <TriangleExclamationPoint size={20} aria-hidden="true" />
          ) : (
            <LoaderCircle size={20} className="spin" aria-hidden="true" />
          )}
          <span>
            {status === 'error'
              ? '无法读取钱包 SOL 与 wSOL 余额，请检查 RPC。'
              : '正在读取钱包 SOL 与 wSOL 余额…'}
          </span>
        </div>
      ) : (
        <>
          <div className="wrap-grid">
            <div className="wrap-card">
              <div className="wrap-card-head">
                <div className="wrap-card-title">
                  <span
                    className="wrap-token-icon wrap-token-icon--sol"
                    aria-hidden="true"
                  >
                    S
                  </span>
                  <span>
                    SOL <ArrowRight size={14} aria-hidden="true" /> wSOL
                  </span>
                </div>
                <span className="wrap-balance">
                  可用 <strong>{formatSol(snapshot.solBalance, { maxDecimals: 4 })} SOL</strong>
                </span>
              </div>

              <div className="wrap-input-shell">
                <input
                  id="wrap-sol-amount"
                  value={amountText}
                  onChange={(event) => handleAmountChange(event.target.value)}
                  placeholder="0.00"
                  inputMode="decimal"
                  autoComplete="off"
                  spellCheck={false}
                  aria-label="要包装的 SOL 数量"
                  disabled={busy !== null || status !== 'success'}
                />
                <span className="wrap-input-unit">SOL</span>
                <button
                  type="button"
                  className="wrap-max"
                  onClick={handleMax}
                  disabled={busy !== null || status !== 'success' || maxWrapLamports <= 0}
                >
                  最大
                </button>
              </div>

              {amountError && (
                <div className="wrap-field-error" role="alert">
                  <TriangleExclamationPoint size={14} aria-hidden="true" />
                  <span>{amountError}</span>
                </div>
              )}

              <p className="wrap-hint">
                <Info size={14} aria-hidden="true" />
                {snapshot.wsolAtaExists
                  ? '将追加到当前 wSOL 关联账户。'
                  : `首次包装会创建 wSOL 账户，约需 ${formatSol(rentForWrap, {
                      maxDecimals: 9,
                    })} SOL 租金（解包时返还）。`}
              </p>

              <div className="wrap-meta-row">
                <span>网络费 ≈ {formatSol(feeWrap, { maxDecimals: 9 })} SOL</span>
              </div>

              {wrapBalanceBlocked && !amountError && (
                <div className="wrap-field-error" role="alert">
                  <TriangleExclamationPoint size={14} aria-hidden="true" />
                  <span>SOL 余额不足以支付网络费或创建 wSOL 账户的租金。</span>
                </div>
              )}

              <button
                type="button"
                className="btn btn-primary wrap-action"
                onClick={handleWrap}
                disabled={wrapDisabled}
              >
                {busy === 'wrap' ? (
                  <LoaderCircle size={17} className="spin" aria-hidden="true" />
                ) : (
                  <ArrowLeftRight size={17} aria-hidden="true" />
                )}
                {busy === 'wrap' ? '等待钱包签名…' : '包装为 wSOL'}
              </button>
            </div>

            <div className="wrap-card wrap-card--unwrap">
              <div className="wrap-card-head">
                <div className="wrap-card-title">
                  <span
                    className="wrap-token-icon wrap-token-icon--wsol"
                    aria-hidden="true"
                  >
                    w
                  </span>
                  <span>
                    wSOL <ArrowRight size={14} aria-hidden="true" /> SOL
                  </span>
                </div>
                <span className="wrap-balance">
                  wSOL 余额{' '}
                  <strong>{formatSol(snapshot.wsolLamports, { maxDecimals: 9 })} SOL</strong>
                </span>
              </div>

              <div className="wrap-unwrap-amount">
                {formatSol(snapshot.wsolLamports, { maxDecimals: 9 })}
                <span>wSOL</span>
              </div>

              <p className="wrap-hint">
                <Info size={14} aria-hidden="true" />
                {!snapshot.wsolAtaExists
                  ? '还没有 wSOL 关联账户。先在左侧包装 SOL；空 wSOL 账户的租金也可在下方列表中回收。'
                  : snapshot.wsolLamports > 0
                    ? `解包会关闭 wSOL 关联账户，并返还约 ${formatSol(unwrapRent, {
                        maxDecimals: 9,
                      })} SOL 账户租金。`
                    : 'wSOL 账户当前余额为 0，暂无可解包金额。'}
              </p>

              {snapshot.wsolAtaExists && snapshot.wsolLamports > 0 && (
                <div className="wrap-meta-row">
                  <span>
                    预计到账 ≈{' '}
                    {formatSol(
                      Math.max(0, snapshot.wsolLamports + unwrapRent - feeUnwrap),
                      { maxDecimals: 9 },
                    )}{' '}
                    SOL
                  </span>
                  <span>网络费 ≈ {formatSol(feeUnwrap, { maxDecimals: 9 })} SOL</span>
                </div>
              )}

              {unwrapDisabledReason && snapshot.wsolAtaExists && (
                <div
                  className={`wrap-field-error ${
                    snapshot.solBalance < feeUnwrap ? '' : 'wrap-field-error--muted'
                  }`}
                >
                  {snapshot.solBalance < feeUnwrap && (
                    <TriangleExclamationPoint size={14} aria-hidden="true" />
                  )}
                  <span>{unwrapDisabledReason}</span>
                </div>
              )}

              <button
                type="button"
                className="btn btn-secondary wrap-action"
                onClick={handleUnwrap}
                disabled={unwrapDisabled}
                title={unwrapDisabledReason ?? undefined}
              >
                {busy === 'unwrap' ? (
                  <LoaderCircle size={17} className="spin" aria-hidden="true" />
                ) : (
                  <ArrowRight size={17} aria-hidden="true" />
                )}
                {busy === 'unwrap' ? '等待钱包签名…' : '解包全部为 SOL'}
              </button>
            </div>
          </div>

          {snapshot.extraWsolCount > 0 && (
            <div className="notice notice--muted wrap-extra-note">
              <Info size={15} aria-hidden="true" />
              <span>
                检测到 {snapshot.extraWsolCount} 个额外的 wSOL 账户（非 ATA），可在下方“代币子账户”列表中关闭并回收。
              </span>
            </div>
          )}

          {actionError && (
            <div className="wrap-error" role="alert">
              <TriangleExclamationPoint size={15} aria-hidden="true" />
              <span>{actionError}</span>
            </div>
          )}
        </>
      )}
    </section>
  );
}
