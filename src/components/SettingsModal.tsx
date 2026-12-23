import { useId, useState } from 'react';
import {
  CircleCheck,
  Info,
  LoaderCircle,
  Settings2,
  ShieldCheck,
  TriangleExclamationPoint,
  Wifi,
  X,
} from 'lucide-react';
import { friendlyError } from '../lib/errors';
import {
  MAX_PRIORITY_FEE_MICRO_LAMPORTS,
  RPC_PRESETS,
  isValidRpcUrl,
  probeRpc,
} from '../lib/rpc';
import type { Settings } from '../lib/types';
import { Modal } from './Modal';

interface SettingsModalProps {
  settings: Settings;
  onSave: (settings: Settings) => void;
  onClose: () => void;
}

type TestState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ok'; message: string }
  | { status: 'error'; message: string };

export function SettingsModal({ settings, onSave, onClose }: SettingsModalProps) {
  const titleId = useId();
  const [rpcUrl, setRpcUrl] = useState(settings.rpcUrl);
  const [priorityText, setPriorityText] = useState(String(settings.priorityFeeMicroLamports));
  const [test, setTest] = useState<TestState>({ status: 'idle' });

  const trimmedUrl = rpcUrl.trim();
  const urlError =
    trimmedUrl.length === 0
      ? '请输入 RPC URL。'
      : !isValidRpcUrl(trimmedUrl)
        ? '请输入有效的 http(s) RPC URL。'
        : null;

  const trimmedPriority = priorityText.trim();
  const priorityValue = /^\d+$/.test(trimmedPriority) ? Number(trimmedPriority) : NaN;
  const priorityError =
    !/^\d+$/.test(trimmedPriority)
      ? '优先费必须是非负整数。'
      : !Number.isSafeInteger(priorityValue) ||
          priorityValue > MAX_PRIORITY_FEE_MICRO_LAMPORTS
        ? `优先费需在 0 到 ${MAX_PRIORITY_FEE_MICRO_LAMPORTS.toLocaleString('en-US')} 之间。`
        : null;

  const formError = urlError ?? priorityError;

  const handleTest = async () => {
    if (urlError) return;
    setTest({ status: 'loading' });
    try {
      const result = await probeRpc(trimmedUrl);
      setTest({
        status: 'ok',
        message: `连接成功：${result.label} · ${result.latencyMs} ms`,
      });
    } catch (error) {
      setTest({
        status: 'error',
        message: friendlyError(error, '连接失败，请检查 RPC 地址。'),
      });
    }
  };

  const handleSave = () => {
    if (urlError || priorityError) return;
    onSave({
      rpcUrl: trimmedUrl,
      priorityFeeMicroLamports: priorityValue,
    });
  };

  return (
    <Modal onClose={onClose} labelledBy={titleId} className="modal--settings">
      <div className="modal-header">
        <div className="modal-icon modal-icon--purple" aria-hidden="true">
          <Settings2 size={20} />
        </div>
        <div className="modal-heading">
          <h2 id={titleId}>RPC 与费用设置</h2>
          <p>公共节点可能限流。建议使用自己的 Helius、QuickNode 等 RPC。</p>
        </div>
        <button type="button" className="modal-close" onClick={onClose} aria-label="关闭">
          <X size={18} />
        </button>
      </div>

      <div className="modal-body">
        <div className="form-block">
          <div className="form-label-row">
            <label htmlFor="rpc-url" className="form-label">
              RPC 节点
            </label>
            <span className="form-hint">主网 / 开发网将通过 Genesis Hash 自动识别</span>
          </div>

          <div className="preset-grid">
            {RPC_PRESETS.map((preset) => (
              <button
                type="button"
                key={preset.id}
                className={`preset-card ${trimmedUrl === preset.url ? 'is-active' : ''}`}
                aria-pressed={trimmedUrl === preset.url}
                onClick={() => {
                  setRpcUrl(preset.url);
                  setTest({ status: 'idle' });
                }}
              >
                <span className="preset-label">{preset.label}</span>
                <span className="preset-hint">{preset.hint}</span>
              </button>
            ))}
          </div>

          <div className="input-row">
            <input
              id="rpc-url"
              className={`text-input mono ${urlError ? 'is-invalid' : ''}`}
              value={rpcUrl}
              onChange={(event) => {
                setRpcUrl(event.target.value);
                setTest({ status: 'idle' });
              }}
              placeholder="https://mainnet.helius-rpc.com/?api-key=..."
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
            />
            <button
              type="button"
              className="btn btn-secondary btn-sm test-button"
              onClick={handleTest}
              disabled={Boolean(urlError) || test.status === 'loading'}
            >
              {test.status === 'loading' ? (
                <LoaderCircle size={15} className="spin" aria-hidden="true" />
              ) : (
                <Wifi size={15} aria-hidden="true" />
              )}
              {test.status === 'loading' ? '检测中…' : '测试连接'}
            </button>
          </div>
          {urlError && <div className="field-error">{urlError}</div>}
          {test.status === 'ok' && (
            <div className="field-status field-status--ok" role="status">
              <CircleCheck size={15} aria-hidden="true" />
              {test.message}
            </div>
          )}
          {test.status === 'error' && (
            <div className="field-status field-status--error" role="alert">
              <TriangleExclamationPoint size={15} aria-hidden="true" />
              {test.message}
            </div>
          )}
        </div>

        <div className="form-divider" />

        <div className="form-block">
          <div className="form-label-row">
            <label htmlFor="priority-fee" className="form-label">
              优先费
            </label>
            <span className="form-hint">microLamports / CU</span>
          </div>
          <div className="input-row">
            <input
              id="priority-fee"
              className={`text-input ${priorityError ? 'is-invalid' : ''}`}
              value={priorityText}
              onChange={(event) => setPriorityText(event.target.value.replace(/[^\d]/g, ''))}
              inputMode="numeric"
              placeholder="20000"
            />
            <span className="input-suffix">microLamports / CU</span>
          </div>
          {priorityError && <div className="field-error">{priorityError}</div>}
          <p className="form-help">
            默认 20,000。数值越高，交易越容易被优先打包，但每笔交易的基础费与优先费也会更高。预计费用会在确认窗口中展示。
          </p>
        </div>

        <div className="modal-note modal-note--soft">
          <ShieldCheck size={16} aria-hidden="true" />
          <span>RPC 地址和费用设置只保存在当前浏览器的本地存储中，不会发送到我们的服务器。</span>
        </div>

        {test.status === 'error' && (
          <div className="modal-note modal-note--warning">
            <Info size={16} aria-hidden="true" />
            <span>当前 RPC 测试失败，仍可保存配置；保存后页面顶部会显示 RPC 错误。</span>
          </div>
        )}
      </div>

      <div className="modal-footer">
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          取消
        </button>
        <button
          type="button"
          className="btn btn-primary"
          onClick={handleSave}
          disabled={Boolean(formError)}
        >
          保存并应用
        </button>
      </div>
    </Modal>
  );
}
