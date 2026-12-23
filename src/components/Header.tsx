import { useWallet } from '@solana/wallet-adapter-react';
import {
  Copy,
  LoaderCircle,
  LogOut,
  Settings2,
  Wallet,
} from 'lucide-react';
import { friendlyError } from '../lib/errors';
import { shortenAddress } from '../lib/format';
import type { ClusterInfo } from '../lib/types';
import { copyText, emitToast } from '../lib/toast';
import { Brand } from './Logo';

interface HeaderProps {
  clusterInfo: ClusterInfo;
  onOpenWallet: () => void;
  onOpenSettings: () => void;
}

export function Header({ clusterInfo, onOpenWallet, onOpenSettings }: HeaderProps) {
  const { publicKey, connecting, disconnect, disconnecting, wallet } = useWallet();

  const handleCopyAddress = async () => {
    if (!publicKey) return;
    const copied = await copyText(publicKey.toBase58());
    emitToast(
      copied ? '钱包地址已复制。' : '复制失败，请手动选择并复制地址。',
      copied ? 'success' : 'error',
    );
  };

  const handleDisconnect = async () => {
    try {
      await disconnect();
      emitToast('钱包已断开。', 'info');
    } catch (error) {
      emitToast(friendlyError(error, '断开钱包失败，请稍后重试。'), 'error');
    }
  };

  const networkTone =
    clusterInfo.status === 'ok'
      ? 'ok'
      : clusterInfo.status === 'error'
        ? 'error'
        : 'loading';

  return (
    <header className="site-header" id="top">
      <div className="shell header-inner">
        <Brand />

        <div className="header-actions">
          <button
            type="button"
            className={`network-chip network-chip--${networkTone}`}
            onClick={onOpenSettings}
            title="查看或修改 RPC 节点"
            aria-label={`当前网络：${
              clusterInfo.status === 'ok'
                ? clusterInfo.label
                : clusterInfo.status === 'error'
                  ? 'RPC 异常'
                  : '检测中'
            }，点击修改 RPC`}
          >
            <span className="network-dot" aria-hidden="true" />
            <span className="network-label">
              {clusterInfo.status === 'ok'
                ? clusterInfo.label
                : clusterInfo.status === 'error'
                  ? 'RPC 异常'
                  : '检测网络'}
            </span>
          </button>

          <button
            type="button"
            className="icon-btn header-settings"
            onClick={onOpenSettings}
            aria-label="RPC 与费用设置"
            title="RPC 与费用设置"
          >
            <Settings2 size={18} />
          </button>

          {publicKey ? (
            <>
              <button
                type="button"
                className="wallet-pill"
                onClick={handleCopyAddress}
                title={`已连接 ${wallet?.adapter.name ?? '钱包'} · 点击复制地址`}
              >
                <span className="wallet-live-dot" aria-hidden="true" />
                <span className="mono wallet-pill-address">{shortenAddress(publicKey.toBase58(), 4)}</span>
                <Copy size={13} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={handleDisconnect}
                disabled={disconnecting}
                aria-label="断开钱包"
                title="断开钱包"
              >
                {disconnecting ? <LoaderCircle size={18} className="spin" /> : <LogOut size={18} />}
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn btn-primary btn-sm connect-button"
              onClick={onOpenWallet}
              disabled={connecting}
            >
              {connecting ? (
                <LoaderCircle size={16} className="spin" aria-hidden="true" />
              ) : (
                <Wallet size={16} aria-hidden="true" />
              )}
              <span>{connecting ? '连接中…' : '连接钱包'}</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
