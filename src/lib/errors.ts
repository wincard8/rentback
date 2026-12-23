type ErrorLike = {
  name?: unknown;
  message?: unknown;
  reason?: unknown;
  logs?: unknown;
  error?: unknown;
  cause?: unknown;
};

function collectParts(error: unknown, parts: string[], depth = 0): void {
  if (!error || depth > 4) return;
  if (typeof error === 'string') {
    parts.push(error);
    return;
  }
  if (typeof error !== 'object') return;

  const candidate = error as ErrorLike;
  if (typeof candidate.name === 'string' && candidate.name) parts.push(candidate.name);
  if (typeof candidate.message === 'string' && candidate.message) parts.push(candidate.message);
  if (typeof candidate.reason === 'string' && candidate.reason) parts.push(candidate.reason);
  if (Array.isArray(candidate.logs)) {
    for (const log of candidate.logs) {
      if (typeof log === 'string') parts.push(log);
    }
  }
  if (candidate.error) collectParts(candidate.error, parts, depth + 1);
  if (candidate.cause) collectParts(candidate.cause, parts, depth + 1);
}

export function errorMessage(error: unknown): string {
  const parts: string[] = [];
  collectParts(error, parts);
  return parts.join('\n').trim();
}

export function errorDetail(error: unknown): string {
  const parts: string[] = [];
  collectParts(error, parts);
  return sanitizeErrorText(parts.join('\n'));
}

export function sanitizeErrorText(text: string): string {
  if (!text) return '';
  return text
    .replace(/https?:\/\/[^\s"'<>)]+/g, (match) => {
      try {
        const url = new URL(match);
        return `${url.protocol}//${url.host}/…`;
      } catch {
        return '[RPC]';
      }
    })
    .slice(0, 1800);
}

export function isUserRejection(error: unknown): boolean {
  const text = errorMessage(error).toLowerCase();
  return [
    'user rejected',
    'rejected the request',
    'user denied',
    'denied the request',
    'declined the request',
    'cancelled by user',
    'canceled by user',
    '用户拒绝',
    '已取消签名',
  ].some((pattern) => text.includes(pattern));
}

export function friendlyError(error: unknown, fallback = '操作失败，请稍后重试。'): string {
  const raw = errorMessage(error);
  const text = raw.toLowerCase();

  if (!raw) return fallback;
  if (isUserRejection(error)) return '已取消钱包签名。';
  if (
    text.includes('wallet not ready') ||
    text.includes('not installed') ||
    text.includes('not detected') ||
    text.includes('no wallet')
  ) {
    return '未检测到可用钱包，请先安装钱包扩展并刷新页面。';
  }
  if (
    text.includes('insufficient funds') ||
    text.includes('insufficient lamports') ||
    text.includes('insufficient balance') ||
    text.includes('余额不足')
  ) {
    return 'SOL 余额不足，无法支付网络费用。';
  }
  if (text.includes('account is frozen') || text.includes('accountfrozen')) {
    return '账户处于冻结状态，无法完成该操作。';
  }
  if (text.includes('blockhash') && (text.includes('expired') || text.includes('not found'))) {
    return '交易区块哈希已过期，请重试。';
  }
  if (text.includes('429') || text.includes('too many requests') || text.includes('rate limit')) {
    return 'RPC 请求过于频繁（已限流），请稍后重试或更换 RPC。';
  }
  if (text.includes('403') || text.includes('access forbidden') || text.includes('forbidden')) {
    return 'RPC 节点拒绝访问（可能限流或屏蔽了当前 IP），请更换 RPC。';
  }
  if (
    text.includes('method not found') ||
    text.includes('request blocked') ||
    text.includes('not available') ||
    text.includes('not supported') ||
    text.includes('method is not available')
  ) {
    return '当前 RPC 不支持该查询，请更换 RPC。';
  }
  if (
    text.includes('failed to fetch') ||
    text.includes('fetch failed') ||
    text.includes('networkerror') ||
    text.includes('network request failed') ||
    text.includes('load failed') ||
    text.includes('timed out') ||
    text.includes('timeout')
  ) {
    return '无法连接 RPC，请检查网络或更换 RPC。';
  }
  if (text.includes('cors') || text.includes('cross-origin')) {
    return '该 RPC 未允许浏览器跨域访问，请更换 RPC。';
  }
  return raw.length > 260 ? `${raw.slice(0, 260)}…` : raw;
}
