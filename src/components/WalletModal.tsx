import { useId, useMemo } from 'react';
import { useWallet } from '@solana/wallet-adapter-react';
import type { WalletName } from '@solana/wallet-adapter-base';
import {
  ExternalLink,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react';
import { Modal } from './Modal';

interface WalletModalProps {
  onClose: () => void;
}

const READY_RANK: Record<string, number> = {
  Installed: 0,
  Loadable: 1,
  NotDetected: 2,
};

export function WalletModal({ onClose }: WalletModalProps) {
  const titleId = useId();
  const { wallets, select } = useWallet();

  const sortedWallets = useMemo(() => {
    const unique = new Map<string, (typeof wallets)[number]>();
    for (const wallet of wallets) {
      if (!unique.has(wallet.adapter.name)) unique.set(wallet.adapter.name, wallet);
    }
    return Array.from(unique.values()).sort((a, b) => {
      const rankA = READY_RANK[a.readyState] ?? 3;
      const rankB = READY_RANK[b.readyState] ?? 3;
      if (rankA !== rankB) return rankA - rankB;
      return a.adapter.name.localeCompare(b.adapter.name);
    });
  }, [wallets]);

  const handleSelect = (name: WalletName) => {
    onClose();
    select(name);
  };

  return (
    <Modal onClose={onClose} labelledBy={titleId} className="modal--wallet">
      <div className="modal-header">
        <div className="modal-icon modal-icon--purple" aria-hidden="true">
          <Wallet size={20} />
        </div>
        <div className="modal-heading">
          <h2 id={titleId}>连接 Solana 钱包</h2>
          <p>选择一个钱包，随后在钱包扩展中确认连接。</p>
        </div>
        <button type="button" className="modal-close" onClick={onClose} aria-label="关闭">
          <X size={18} />
        </button>
      </div>

      <div className="modal-body">
        <div className="wallet-list" role="list">
          {sortedWallets.map((wallet) => {
            const missing = wallet.readyState === 'NotDetected';
            const content = (
              <>
                <span className="wallet-option-icon">
                  <img src={wallet.adapter.icon} alt="" width={32} height={32} />
                </span>
                <span className="wallet-option-copy">
                  <span className="wallet-option-name">{wallet.adapter.name}</span>
                  <span className="wallet-option-state">
                    {missing ? '未检测到浏览器扩展' : '已检测到，可连接'}
                  </span>
                </span>
                {missing ? (
                  <span className="wallet-install-link">
                    安装 <ExternalLink size={13} />
                  </span>
                ) : (
                  <span className="wallet-connect-hint">连接</span>
                )}
              </>
            );

            return (
              <div className="wallet-option-wrap" role="listitem" key={wallet.adapter.name}>
                {missing ? (
                  <a
                    className="wallet-option wallet-option--missing"
                    href={wallet.adapter.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {content}
                  </a>
                ) : (
                  <button
                    type="button"
                    className="wallet-option"
                    onClick={() => handleSelect(wallet.adapter.name)}
                  >
                    {content}
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <div className="modal-note">
          <ShieldCheck size={16} aria-hidden="true" />
          <span>
            RentBack 不会读取私钥，也不会在你确认交易前发起签名。连接仅用于读取公开地址与账户状态。
          </span>
        </div>
      </div>
    </Modal>
  );
}
