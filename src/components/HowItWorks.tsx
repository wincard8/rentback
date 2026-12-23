import {
  ExternalLink,
  Flame,
  Lock,
  ScanLine,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { Brand } from './Logo';

const STEPS = [
  {
    number: '01',
    icon: <Wallet size={22} aria-hidden="true" />,
    title: '连接钱包',
    text: '支持 Phantom、Solflare、Backpack 等主流钱包。RentBack 只读取公开地址与账户状态，不会请求私钥。',
  },
  {
    number: '02',
    icon: <ScanLine size={22} aria-hidden="true" />,
    title: '扫描全部子账户',
    text: '同时查询 SPL Token 与 Token-2022 代币账户，读取余额、租金、关闭权限与冻结状态。',
  },
  {
    number: '03',
    icon: <Flame size={22} aria-hidden="true" />,
    title: '烧毁并回收租金',
    text: '空账户直接关闭；有余额账户先烧毁余额再关闭；wSOL 直接解包。租金会回到当前钱包。',
  },
];

export function HowItWorks() {
  return (
    <section className="how" id="how-it-works" aria-labelledby="how-title">
      <div className="section-heading">
        <div className="eyebrow">
          <span className="eyebrow-line" aria-hidden="true" />
          HOW IT WORKS
        </div>
        <h2 id="how-title">三步，把租金收回钱包</h2>
        <p>
          这里的子账户指钱包名下的 SPL Token / Token-2022 代币账户。每创建一个代币账户，通常需要锁定约
          0.00203928 SOL 的免租押金；关闭账户后，这部分租金会退回钱包。
        </p>
      </div>

      <div className="steps-grid">
        {STEPS.map((step) => (
          <article className="step-card" key={step.number}>
            <div className="step-top">
              <span className="step-icon" aria-hidden="true">
                {step.icon}
              </span>
              <span className="step-number" aria-hidden="true">
                {step.number}
              </span>
            </div>
            <h3>{step.title}</h3>
            <p>{step.text}</p>
          </article>
        ))}
      </div>

      <div className="safety-strip">
        <div className="safety-item">
          <ShieldCheck size={18} aria-hidden="true" />
          <div>
            <strong>非托管</strong>
            <span>私钥永远不会离开你的钱包</span>
          </div>
        </div>
        <div className="safety-item">
          <Flame size={18} aria-hidden="true" />
          <div>
            <strong>烧毁不可逆</strong>
            <span>余额被烧毁后无法恢复，请仔细核对</span>
          </div>
        </div>
        <div className="safety-item">
          <Lock size={18} aria-hidden="true" />
          <div>
            <strong>权限限制</strong>
            <span>关闭权限必须在当前钱包，冻结余额需先解冻</span>
          </div>
        </div>
      </div>
    </section>
  );
}

export function Footer() {
  return (
    <footer className="site-footer">
      <div className="shell footer-inner">
        <div className="footer-brand">
          <Brand />
          <p>非托管 Solana 子账户清理工具。无自有后端，不上传私钥；RPC 与代币元数据由第三方节点提供。</p>
        </div>

        <div className="footer-links">
          <a
            href="https://solana.com/developers/docs/tokens/basics/close-account"
            target="_blank"
            rel="noreferrer"
          >
            关闭代币账户文档 <ExternalLink size={13} aria-hidden="true" />
          </a>
          <a href="https://spl.solana.com/token-2022" target="_blank" rel="noreferrer">
            Token-2022 文档 <ExternalLink size={13} aria-hidden="true" />
          </a>
        </div>
      </div>
      <div className="shell footer-disclaimer">
        <span>请自行核对交易内容与网络。烧毁代币余额与关闭账户均不可撤销。</span>
        <span>RPC 地址与费用偏好只保存在当前浏览器。</span>
      </div>
    </footer>
  );
}
