import type { Cluster, Settings } from './types';

export const DEFAULT_RPC_URL = 'https://moltnode.ag/solana';
export const DEFAULT_PRIORITY_FEE_MICRO_LAMPORTS = 20_000;
export const MAX_PRIORITY_FEE_MICRO_LAMPORTS = 5_000_000;

const SETTINGS_STORAGE_KEY = 'rentback.settings.v1';
const SOLANA_EXPLORER = 'https://explorer.solana.com';

export const RPC_PRESETS: ReadonlyArray<{
  id: string;
  label: string;
  url: string;
  hint: string;
}> = [
  {
    id: 'molt',
    label: 'MoltNode 公共网关',
    url: DEFAULT_RPC_URL,
    hint: '免 Key · 默认 · 可能限流',
  },
  {
    id: 'official',
    label: 'Solana 官方主网',
    url: 'https://api.mainnet-beta.solana.com',
    hint: '公共节点 · 对部分 IP 有限制',
  },
  {
    id: 'devnet',
    label: 'Solana Devnet',
    url: 'https://api.devnet.solana.com',
    hint: '开发网 · 测试 SOL 无价值',
  },
];

const GENESIS_HASHES: Record<string, Cluster> = {
  '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d': 'mainnet-beta',
  EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG: 'devnet',
  '4uhcVJyU9pJkvQyS88uRDiswHXSCkY3zQawwpjk2NsNY': 'testnet',
};

export function clusterLabel(cluster: Cluster): string {
  switch (cluster) {
    case 'mainnet-beta':
      return '主网';
    case 'devnet':
      return '开发网';
    case 'testnet':
      return '测试网';
    case 'custom':
      return '自定义网络';
  }
}

export function isValidRpcUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function normalizeSettings(value: Partial<Settings> | null | undefined, fallback: Settings): Settings {
  const rpcUrl =
    typeof value?.rpcUrl === 'string' && isValidRpcUrl(value.rpcUrl) ? value.rpcUrl : fallback.rpcUrl;
  const rawFee = value?.priorityFeeMicroLamports;
  const fee =
    typeof rawFee === 'number' &&
    Number.isSafeInteger(rawFee) &&
    rawFee >= 0 &&
    rawFee <= MAX_PRIORITY_FEE_MICRO_LAMPORTS
      ? rawFee
      : fallback.priorityFeeMicroLamports;

  return { rpcUrl, priorityFeeMicroLamports: fee };
}

export const DEFAULT_SETTINGS: Settings = {
  rpcUrl: DEFAULT_RPC_URL,
  priorityFeeMicroLamports: DEFAULT_PRIORITY_FEE_MICRO_LAMPORTS,
};

export function loadSettings(): Settings {
  try {
    const stored = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!stored) return { ...DEFAULT_SETTINGS };
    return normalizeSettings(JSON.parse(stored) as Partial<Settings>, DEFAULT_SETTINGS);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // The app still works when storage is unavailable.
  }
}

export function getExplorerUrl(
  kind: 'tx' | 'address',
  value: string,
  cluster: Cluster,
  rpcUrl?: string,
): string {
  const params = new URLSearchParams();
  if (cluster === 'devnet' || cluster === 'testnet') {
    params.set('cluster', cluster);
  } else if (cluster === 'custom') {
    params.set('cluster', 'custom');
    if (rpcUrl) params.set('customUrl', rpcUrl);
  }
  const query = params.toString();
  return `${SOLANA_EXPLORER}/${kind}/${encodeURIComponent(value)}${query ? `?${query}` : ''}`;
}

export interface RpcProbeResult {
  cluster: Cluster;
  label: string;
  latencyMs: number;
  genesisHash: string;
}

export async function probeRpc(rpcUrl: string): Promise<RpcProbeResult> {
  const trimmed = rpcUrl.trim();
  if (!isValidRpcUrl(trimmed)) {
    throw new Error('请输入有效的 http(s) RPC 地址。');
  }

  const startedAt = performance.now();
  let response: Response;
  try {
    response = await fetch(trimmed, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'getGenesisHash',
        params: [],
      }),
      signal: AbortSignal.timeout(12_000),
    });
  } catch (error) {
    const name = error instanceof Error ? error.name : '';
    if (name === 'TimeoutError' || name === 'AbortError') {
      throw new Error('RPC 连接超时，请检查网络或更换节点。');
    }
    throw new Error('无法从浏览器访问该 RPC（网络错误或未开启 CORS）。');
  }

  if (!response.ok) {
    throw new Error(`RPC 返回 HTTP ${response.status}，请检查地址与节点状态。`);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error('RPC 返回的内容不是有效的 JSON-RPC 响应。');
  }

  const body = payload as {
    result?: unknown;
    error?: { message?: unknown };
  };
  if (body.error) {
    throw new Error(
      typeof body.error.message === 'string' ? body.error.message : 'RPC 返回了错误响应。',
    );
  }
  if (typeof body.result !== 'string') {
    throw new Error('RPC 未返回网络标识（genesis hash）。');
  }

  const cluster = GENESIS_HASHES[body.result] ?? 'custom';
  return {
    cluster,
    label: clusterLabel(cluster),
    latencyMs: Math.round(performance.now() - startedAt),
    genesisHash: body.result,
  };
}
