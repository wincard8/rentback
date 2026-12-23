import { shortenAddress } from './format';
import type { TokenMetadata } from './types';

const COMMON_TOKENS: Record<string, TokenMetadata> = {
  So11111111111111111111111111111111111111112: { symbol: 'wSOL', name: 'Wrapped SOL' },
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: { symbol: 'USDC', name: 'USD Coin' },
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: { symbol: 'USDT', name: 'Tether USD' },
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: { symbol: 'JUP', name: 'Jupiter' },
  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: { symbol: 'BONK', name: 'Bonk' },
  EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm: { symbol: 'WIF', name: 'dogwifhat' },
  '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R': { symbol: 'RAY', name: 'Raydium' },
  J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn: { symbol: 'jitoSOL', name: 'Jito Staked SOL' },
  mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So: { symbol: 'mSOL', name: 'Marinade Staked SOL' },
  HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3: { symbol: 'PYTH', name: 'Pyth Network' },
};

const metadataCache = new Map<string, TokenMetadata>();

function unknownMetadata(mint: string): TokenMetadata {
  return {
    symbol: '未知代币',
    name: shortenAddress(mint, 6),
  };
}

export function initialMetadata(mint: string): TokenMetadata {
  const cached = metadataCache.get(mint);
  if (cached) return { ...cached };
  const known = COMMON_TOKENS[mint];
  if (known) return { ...known };
  return unknownMetadata(mint);
}

export function hasCachedMetadata(mint: string): boolean {
  return metadataCache.has(mint);
}

export function mergeMetadata(current: TokenMetadata, incoming: TokenMetadata): TokenMetadata {
  return {
    symbol: incoming.symbol || current.symbol,
    name: incoming.name || current.name,
    icon: incoming.icon || current.icon,
    usdPrice: incoming.usdPrice ?? current.usdPrice,
  };
}

async function fetchOneMetadata(mint: string, signal: AbortSignal): Promise<TokenMetadata | null> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener('abort', abort, { once: true });
  const timer = window.setTimeout(() => controller.abort(), 7_000);

  try {
    const response = await fetch(
      `https://lite-api.jup.ag/tokens/v2/search?query=${encodeURIComponent(mint)}`,
      { signal: controller.signal },
    );
    if (!response.ok) return null;

    const data: unknown = await response.json();
    if (!Array.isArray(data)) return null;

    const item = data.find(
      (candidate): candidate is Record<string, unknown> =>
        typeof candidate === 'object' &&
        candidate !== null &&
        (candidate as Record<string, unknown>).id === mint,
    );
    if (!item) return null;

    const symbol =
      typeof item.symbol === 'string' && item.symbol.trim()
        ? item.symbol.trim().slice(0, 24)
        : '';
    const name =
      typeof item.name === 'string' && item.name.trim() ? item.name.trim().slice(0, 64) : '';
    const icon =
      typeof item.icon === 'string' && item.icon.startsWith('https://') ? item.icon : undefined;
    const usdPrice =
      typeof item.usdPrice === 'number' && Number.isFinite(item.usdPrice)
        ? item.usdPrice
        : undefined;

    if (!symbol && !name && !icon && usdPrice === undefined) return null;
    return { symbol, name, icon, usdPrice };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}

export async function enrichTokenMetadata(
  mints: string[],
  signal: AbortSignal,
  onMetadata: (mint: string, metadata: TokenMetadata) => void,
): Promise<void> {
  const uniqueMints = Array.from(new Set(mints)).filter((mint) => !metadataCache.has(mint));
  if (uniqueMints.length === 0) return;

  let cursor = 0;
  const workerCount = Math.min(4, uniqueMints.length);

  const workers = Array.from({ length: workerCount }, async () => {
    while (!signal.aborted) {
      const index = cursor;
      cursor += 1;
      if (index >= uniqueMints.length) return;

      const mint = uniqueMints[index];
      const fetched = await fetchOneMetadata(mint, signal);
      if (!fetched || signal.aborted) continue;

      const merged = mergeMetadata(initialMetadata(mint), fetched);
      metadataCache.set(mint, merged);
      onMetadata(mint, merged);
    }
  });

  await Promise.all(workers);
}
