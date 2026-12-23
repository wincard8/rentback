import {
  ComputeBudgetProgram,
  Connection,
  PublicKey,
  SystemProgram,
  Transaction,
  type TransactionInstruction,
} from '@solana/web3.js';
import {
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createBurnInstruction,
  createCloseAccountInstruction,
} from '@solana/spl-token';
import { errorMessage } from './errors';
import { initialMetadata } from './metadata';
import type {
  LockedReason,
  ProgramKind,
  TokenAccountRow,
  TokenScanResult,
} from './types';

export const WSOL_MINT = 'So11111111111111111111111111111111111111112';
export const MAX_TRANSACTION_BYTES = 1_232;
export const BASE_TRANSACTION_FEE_LAMPORTS = 5_000;
export const MAX_COMPUTE_UNIT_LIMIT = 1_400_000;

interface ParsedTokenInfo {
  mint?: string;
  owner?: string;
  state?: string;
  isNative?: boolean;
  closeAuthority?: string | null;
  tokenAmount?: {
    amount?: string;
    decimals?: number;
    uiAmountString?: string;
  };
}

type ParsedAccountItem = {
  pubkey: PublicKey;
  account: {
    lamports: number;
    data: unknown;
  };
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function isTransientRpcError(error: unknown): boolean {
  const text = errorMessage(error).toLowerCase();
  return [
    'failed to fetch',
    'fetch failed',
    'network',
    'timeout',
    'timed out',
    '429',
    'too many requests',
    'rate limit',
    '502',
    '503',
    '504',
    'bad gateway',
    'service unavailable',
  ].some((pattern) => text.includes(pattern));
}

async function queryWithLabel<T>(
  label: string,
  query: () => Promise<T>,
  attempts = 3,
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await query();
    } catch (error) {
      lastError = error;
      if (attempt === attempts - 1 || !isTransientRpcError(error)) break;
      await sleep(450 * 2 ** attempt);
    }
  }
  throw new Error(`${label}查询失败：${errorMessage(lastError) || '未知错误'}`, {
    cause: lastError,
  });
}

function parseTokenAccount(
  item: ParsedAccountItem,
  ownerAddress: string,
  programId: string,
  programKind: ProgramKind,
): TokenAccountRow {
  const data = item.account.data as { parsed?: { type?: string; info?: ParsedTokenInfo } } | null;
  const parsed = data?.parsed;
  const info = parsed?.info;
  const pubkey = item.pubkey.toBase58();

  if (!parsed || parsed.type !== 'account' || !info) {
    throw new Error(`无法解析代币账户 ${pubkey} 的数据，请更换 RPC 后重试。`);
  }
  if (!info.mint || !info.tokenAmount || info.tokenAmount.amount === undefined) {
    throw new Error(`代币账户 ${pubkey} 缺少必要字段，请更换 RPC 后重试。`);
  }

  let amountRaw: bigint;
  try {
    amountRaw = BigInt(info.tokenAmount.amount);
  } catch {
    throw new Error(`代币账户 ${pubkey} 的余额格式异常。`);
  }

  const decimals = Number(info.tokenAmount.decimals ?? 0);
  if (!Number.isFinite(decimals) || decimals < 0) {
    throw new Error(`代币账户 ${pubkey} 的小数位格式异常。`);
  }

  const mint = info.mint;
  const lamports = Number(item.account.lamports);
  const isNative = info.isNative === true;
  const isWsol = mint === WSOL_MINT;
  const isNft = decimals === 0 && amountRaw === 1n;
  const state = info.state ?? 'initialized';
  const frozen = state === 'frozen';
  const closeAuthority = typeof info.closeAuthority === 'string' ? info.closeAuthority : null;
  const accountOwner = typeof info.owner === 'string' ? info.owner : ownerAddress;

  let nativeLamports = 0;
  if (isNative) {
    if (amountRaw > BigInt(Number.MAX_SAFE_INTEGER)) {
      nativeLamports = lamports;
    } else {
      nativeLamports = Math.min(lamports, Number(amountRaw));
    }
  }
  nativeLamports = Math.max(0, nativeLamports);
  const rentLamports = Math.max(0, lamports - nativeLamports);

  let lockedReason: LockedReason = null;
  if (accountOwner !== ownerAddress) {
    lockedReason = 'owner';
  } else if (closeAuthority !== null && closeAuthority !== ownerAddress) {
    lockedReason = 'closeAuthority';
  } else if (state === 'uninitialized' || (state !== 'initialized' && state !== 'frozen')) {
    lockedReason = 'uninitialized';
  } else if (frozen && amountRaw > 0n) {
    lockedReason = 'frozen';
  }

  const canClose = lockedReason === null;
  const needsBurn = canClose && amountRaw > 0n && !isNative;

  return {
    id: pubkey,
    pubkey,
    mint,
    owner: ownerAddress,
    programId,
    programKind,
    amountRaw,
    decimals,
    rentLamports,
    totalLamports: lamports,
    nativeLamports,
    isNative,
    isWsol,
    isNft,
    frozen,
    state,
    closeAuthority,
    canClose,
    lockedReason,
    needsBurn,
    metadata: initialMetadata(mint),
  };
}

export async function fetchTokenAccounts(
  connection: Connection,
  ownerAddress: string,
): Promise<TokenScanResult> {
  const ownerKey = new PublicKey(ownerAddress);

  // Public RPC gateways often drop one of several simultaneous requests. Query
  // sequentially and retry transient failures so a scan is all-or-nothing.
  const splResponse = await queryWithLabel('SPL Token 账户', () =>
    connection.getParsedTokenAccountsByOwner(
      ownerKey,
      { programId: TOKEN_PROGRAM_ID },
      'confirmed',
    ),
  );
  const token2022Response = await queryWithLabel('Token-2022 账户', () =>
    connection.getParsedTokenAccountsByOwner(
      ownerKey,
      { programId: TOKEN_2022_PROGRAM_ID },
      'confirmed',
    ),
  );
  const solBalance = await queryWithLabel('SOL 余额', () =>
    connection.getBalance(ownerKey, 'confirmed'),
  );

  const responses = [
    { response: splResponse, programId: TOKEN_PROGRAM_ID.toBase58(), kind: 'spl' as ProgramKind },
    {
      response: token2022Response,
      programId: TOKEN_2022_PROGRAM_ID.toBase58(),
      kind: 'token2022' as ProgramKind,
    },
  ];

  const accounts: TokenAccountRow[] = [];
  let slot: number | null = null;

  for (const entry of responses) {
    const contextSlot = entry.response.context?.slot;
    if (typeof contextSlot === 'number') {
      slot = Math.max(slot ?? 0, contextSlot);
    }
    for (const item of entry.response.value as ParsedAccountItem[]) {
      accounts.push(parseTokenAccount(item, ownerAddress, entry.programId, entry.kind));
    }
  }

  return { accounts, solBalance, slot };
}

export interface BatchPlan {
  rows: TokenAccountRow[];
  computeUnitLimit: number;
}

function computeUnitLimitForRows(rows: TokenAccountRow[]): number {
  const units = rows.reduce(
    (total, row) => total + (row.needsBurn ? 40_000 : 20_000),
    20_000,
  );
  return Math.min(MAX_COMPUTE_UNIT_LIMIT, units);
}

function instructionsForRow(
  row: TokenAccountRow,
  ownerKey: PublicKey,
  cache: Map<string, TransactionInstruction[]>,
): TransactionInstruction[] {
  const cached = cache.get(row.id);
  if (cached) return cached;

  if (!row.canClose) {
    throw new Error(`账户 ${row.pubkey} 当前不可关闭。`);
  }

  const account = new PublicKey(row.pubkey);
  const mint = new PublicKey(row.mint);
  const programId = new PublicKey(row.programId);
  const instructions: TransactionInstruction[] = [];

  if (row.needsBurn) {
    instructions.push(
      createBurnInstruction(account, mint, ownerKey, row.amountRaw, [], programId),
    );
  }
  instructions.push(createCloseAccountInstruction(account, ownerKey, ownerKey, [], programId));

  cache.set(row.id, instructions);
  return instructions;
}

function buildTransaction(
  rows: TokenAccountRow[],
  feePayer: PublicKey,
  blockhash: string,
  priorityFeeMicroLamports: number,
  computeUnitLimit: number,
  cache: Map<string, TransactionInstruction[]>,
): Transaction {
  const transaction = new Transaction();
  transaction.feePayer = feePayer;
  transaction.recentBlockhash = blockhash;
  transaction.add(ComputeBudgetProgram.setComputeUnitLimit({ units: computeUnitLimit }));
  if (priorityFeeMicroLamports > 0) {
    transaction.add(
      ComputeBudgetProgram.setComputeUnitPrice({
        microLamports: priorityFeeMicroLamports,
      }),
    );
  }

  for (const row of rows) {
    for (const instruction of instructionsForRow(row, feePayer, cache)) {
      transaction.add(instruction);
    }
  }
  return transaction;
}

export function planBatches(
  rows: TokenAccountRow[],
  owner: PublicKey,
  priorityFeeMicroLamports: number,
): BatchPlan[] {
  if (rows.length === 0) return [];

  const dummyBlockhash = SystemProgram.programId.toBase58();
  const cache = new Map<string, TransactionInstruction[]>();
  const plans: BatchPlan[] = [];
  let current: TokenAccountRow[] = [];

  const fits = (candidate: TokenAccountRow[]): boolean => {
    const limit = computeUnitLimitForRows(candidate);
    const transaction = buildTransaction(
      candidate,
      owner,
      dummyBlockhash,
      priorityFeeMicroLamports,
      limit,
      cache,
    );
    try {
      const bytes = transaction.serialize({
        requireAllSignatures: false,
        verifySignatures: false,
      }).length;
      return bytes <= MAX_TRANSACTION_BYTES;
    } catch (error) {
      // web3.js throws instead of returning an oversized buffer.
      if (error instanceof Error && /too large/i.test(error.message)) return false;
      throw error;
    }
  };

  for (const row of rows) {
    const candidate = [...current, row];
    if (fits(candidate)) {
      current = candidate;
      continue;
    }

    if (current.length === 0) {
      throw new Error(`账户 ${row.pubkey} 单笔交易无法容纳，无法自动处理。`);
    }

    plans.push({ rows: current, computeUnitLimit: computeUnitLimitForRows(current) });
    current = [row];

    if (!fits(current)) {
      throw new Error(`账户 ${row.pubkey} 单笔交易无法容纳，无法自动处理。`);
    }
  }

  if (current.length > 0) {
    plans.push({ rows: current, computeUnitLimit: computeUnitLimitForRows(current) });
  }

  return plans;
}

export function batchFeeLamports(
  plan: BatchPlan,
  priorityFeeMicroLamports: number,
): number {
  const priorityFee = Math.ceil(
    (plan.computeUnitLimit * priorityFeeMicroLamports) / 1_000_000,
  );
  return BASE_TRANSACTION_FEE_LAMPORTS + priorityFee;
}

export function buildBatchTransaction(
  plan: BatchPlan,
  owner: PublicKey,
  blockhash: string,
  priorityFeeMicroLamports: number,
): Transaction {
  return buildTransaction(
    plan.rows,
    owner,
    blockhash,
    priorityFeeMicroLamports,
    plan.computeUnitLimit,
    new Map<string, TransactionInstruction[]>(),
  );
}
