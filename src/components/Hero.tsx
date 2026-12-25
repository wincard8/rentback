import {
  ArrowLeftRight,
  ArrowDown,
  Flame,
  Layers,
  LoaderCircle,
  RefreshCw,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { formatSol } from '../lib/format';
import type { ScanStatus } from '../lib/types';

interface HeroProps {
  connected: boolean;
  connecting: boolean;
  status: ScanStatus;
  accountCount: number;
  closableCount: number;
  emptyClosableCount: number;
  balanceCount: number;
  lockedCount: number;
  rentLamports: number;
  wsolLamports: number;
  solBalance: number | null;
  onConnect: () => void;
  onRefresh: () => void;
}

export function Hero({
  connected,
  connecting,
  status,
  accountCount,
  closableCount,
  emptyClosableCount,
  balanceCount,
  lockedCount,
  rentLamports,
  wsolLamports,
  solBalance,
  onConnect,
  onRefresh,
}: HeroProps) {
  const scanning = status === 'scanning';
  const failed = status === 'error';
  const ready = status === 'success';

  const liveLabel = !connected
    ? 'NON-CUSTODIAL'
    : scanning
      ? 'SCANNING'
      : failed
        ? 'RPC OFFLINE'
        : 'LIVE';
  const liveTone = !connected
    ? 'idle'
    : scanning
      ? 'loading'
      : failed
        ? 'error'
        : 'ok';

  return (
    <section className="hero" aria-labelledby="hero-title">
      <div className="hero-copy">
        <div className="eyebrow">
          <span className="eyebrow-line" aria-hidden="true" />
          SOLANA TOKEN ACCOUNT CLEANER
        </div>
        <h1 id="hero-title">
          清理子账户，
          <br />
          <span className="text-gradient">把租金拿回来。</span>
        </h1>
        <p className="hero-lead">
          连接钱包，扫描全部 SPL Token 与 Token-2022 代币子账户。空账户一键关闭；有余额账户先烧毁再关闭。
          所有交易都由你的钱包签名，私钥永远不会离开钱包。
        </p>

        <div className="hero-cta">
          {connected ? (
            <>
              <button
                type="button"
                className="btn btn-primary btn-lg"
                onClick={onRefresh}
                disabled={scanning}
              >
                {scanning ? (
                  <LoaderCircle size={18} className="spin" aria-hidden="true" />
                ) : (
                  <RefreshCw size={18} aria-hidden="true" />
                )}
                {scanning ? '正在扫描…' : '重新扫描'}
              </button>
              {accountCount > 0 && ready && (
                <a className="btn btn-ghost btn-lg" href="#accounts">
                  查看子账户
                  <ArrowDown size={17} aria-hidden="true" />
                </a>
              )}
            </>
          ) : (
            <button
              type="button"
              className="btn btn-primary btn-lg"
              onClick={onConnect}
              disabled={connecting}
            >
              {connecting ? (
                <LoaderCircle size={18} className="spin" aria-hidden="true" />
              ) : (
                <Wallet size={18} aria-hidden="true" />
              )}
              {connecting ? '等待钱包响应…' : '连接钱包，开始扫描'}
            </button>
          )}
        </div>

        <div className="hero-chips" aria-label="产品特性">
          <span className="chip">
            <ShieldCheck size={15} aria-hidden="true" /> 非托管
          </span>
          <span className="chip">
            <Layers size={15} aria-hidden="true" /> SPL + Token-2022
          </span>
          <span className="chip">
            <Flame size={15} aria-hidden="true" /> 支持烧毁余额
          </span>
          <span className="chip">
            <ArrowLeftRight size={15} aria-hidden="true" /> SOL ⇄ wSOL
          </span>
        </div>
      </div>

      <div className="hero-card">
        <div className="hero-card-orbs" aria-hidden="true">
          <span className="orb orb-purple" />
          <span className="orb orb-teal" />
        </div>
        <div className="hero-card-coin" aria-hidden="true">
          <span className="coin-outer" />
          <span className="coin-inner" />
        </div>

        <div className="hero-card-content">
          <div className="hero-card-top">
            <span className="card-eyebrow">RECLAIMABLE RENT</span>
            <span className={`live-indicator live-indicator--${liveTone}`}>
              <span className="live-dot" aria-hidden="true" />
              {liveLabel}
            </span>
          </div>

          {!connected && (
            <>
              <div className="hero-amount">
                <span className="amount">≈0.002039</span>
                <span className="unit">SOL</span>
              </div>
              <p className="card-desc">每个空代币子账户约可回收的租金</p>
              <div className="card-divider" />
              <div className="card-kv-list">
                <div>
                  <span>扫描范围</span>
                  <strong>全部代币子账户</strong>
                </div>
                <div>
                  <span>租金去向</span>
                  <strong>退回当前钱包</strong>
                </div>
                <div>
                  <span>签名方式</span>
                  <strong>仅在你的钱包中确认</strong>
                </div>
              </div>
            </>
          )}

          {connected && scanning && (
            <>
              <div className="hero-card-skeleton hero-card-skeleton--amount" />
              <div className="hero-card-skeleton hero-card-skeleton--desc" />
              <div className="card-divider" />
              <div className="hero-card-skeleton hero-card-skeleton--row" />
              <div className="hero-card-skeleton hero-card-skeleton--row" />
            </>
          )}

          {connected && failed && (
            <>
              <div className="hero-amount">
                <span className="amount">—</span>
                <span className="unit">SOL</span>
              </div>
              <p className="card-desc">扫描失败，请检查 RPC 设置后重新扫描</p>
              <div className="card-divider" />
              <div className="card-kv-list">
                <div>
                  <span>网络</span>
                  <strong>连接异常</strong>
                </div>
                <div>
                  <span>建议</span>
                  <strong>换用更稳定的 RPC</strong>
                </div>
              </div>
            </>
          )}

          {connected && ready && (
            <>
              <div className="hero-amount">
                <span className="amount">{formatSol(rentLamports)}</span>
                <span className="unit">SOL</span>
              </div>
              <p className="card-desc">
                可回收租金 · {closableCount} 个可关闭 · 共 {accountCount} 个子账户
              </p>
              <div className="card-composition">
                <div>
                  <span>空账户</span>
                  <strong>{emptyClosableCount}</strong>
                </div>
                <div>
                  <span>含余额</span>
                  <strong>{balanceCount}</strong>
                </div>
                <div>
                  <span>不可关闭</span>
                  <strong>{lockedCount}</strong>
                </div>
              </div>
              {wsolLamports > 0 && (
                <div className="wsol-note">
                  另有 {formatSol(wsolLamports)} SOL 的 wSOL 可解包
                </div>
              )}
              <div className="card-divider" />
              <div className="card-wallet-row">
                <span>钱包 SOL 余额</span>
                <strong>{solBalance === null ? '—' : `${formatSol(solBalance, { maxDecimals: 4 })} SOL`}</strong>
              </div>
              {accountCount === 0 && (
                <div className="card-empty-note">没有找到可回收的代币子账户。</div>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
