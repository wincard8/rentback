import type { TokenAccountRow } from './types';

const LAMPORTS_PER_SOL = 1_000_000_000;

export function shortenAddress(address: string, chars = 4): string {
  if (!address) return '';
  if (address.length <= chars * 2 + 1) return address;
  return `${address.slice(0, chars)}…${address.slice(-chars)}`;
}

export function formatSol(
  lamports: number | bigint,
  options: { minDecimals?: number; maxDecimals?: number } = {},
): string {
  const { minDecimals = 0, maxDecimals = 6 } = options;
  const value = Number(lamports) / LAMPORTS_PER_SOL;
  if (!Number.isFinite(value)) return '—';
  const text = value.toLocaleString('en-US', {
    minimumFractionDigits: minDecimals,
    maximumFractionDigits: maxDecimals,
  });
  if (value > 0 && Number(text.replace(/,/g, '')) === 0) {
    return `<${(1 / 10 ** maxDecimals).toFixed(maxDecimals)}`;
  }
  return text;
}

export function formatSolExact(lamports: number | bigint): string {
  return formatSol(lamports, { maxDecimals: 9 });
}

export function groupInteger(value: string): string {
  return value.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function formatTokenAmount(raw: bigint, decimals: number, maxFraction = 6): string {
  const negative = raw < 0n;
  const abs = negative ? -raw : raw;
  if (decimals <= 0) {
    return `${negative ? '-' : ''}${groupInteger(abs.toString())}`;
  }

  const base = 10n ** BigInt(decimals);
  const whole = abs / base;
  const fraction = abs % base;
  const fractionText = fraction
    .toString()
    .padStart(decimals, '0')
    .slice(0, Math.max(0, maxFraction))
    .replace(/0+$/, '');

  return `${negative ? '-' : ''}${groupInteger(whole.toString())}${
    fractionText ? `.${fractionText}` : ''
  }`;
}

export function rawToUiNumber(raw: bigint, decimals: number): number {
  if (decimals <= 0) return Number(raw);
  return Number(raw) / 10 ** decimals;
}

export function formatUsd(value: number | null | undefined): string | null {
  if (value === null || value === undefined || !Number.isFinite(value) || value < 0) {
    return null;
  }
  if (value === 0) return '$0.00';
  if (value < 0.01) return '<$0.01';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: value >= 1000 ? 0 : 2,
  }).format(value);
}

export function tokenUsdValue(
  row: Pick<TokenAccountRow, 'amountRaw' | 'decimals' | 'metadata'>,
): number | null {
  if (row.amountRaw === 0n || row.metadata.usdPrice === undefined) return null;
  if (!Number.isFinite(row.metadata.usdPrice)) return null;
  return rawToUiNumber(row.amountRaw, row.decimals) * row.metadata.usdPrice;
}

export function formatClock(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString('zh-CN', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatInteger(value: number): string {
  return new Intl.NumberFormat('en-US').format(value);
}
