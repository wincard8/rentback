import {
  ComputeBudgetProgram,
  Connection,
  PublicKey,
  SystemProgram,
  Transaction,
} from '@solana/web3.js';
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  createCloseAccountInstruction,
  createSyncNativeInstruction,
  getAssociatedTokenAddressSync,
} from '@solana/spl-token';
import {
  errorDetail,
  friendlyError,
  isUserRejection,
} from './errors';
import { confirmSignature, type SignTransactionFn } from './execute';
import { BASE_TRANSACTION_FEE_LAMPORTS, WSOL_MINT } from './solana';

export const WRAP_COMPUTE_UNIT_LIMIT = 120_000;
export const UNWRAP_COMPUTE_UNIT_LIMIT = 80_000;
export const TOKEN_ACCOUNT_SIZE = 165;

const WSOL_PUBLIC_KEY = new PublicKey(WSOL_MINT);

export interface SolWrapOutcome {
  status: 'success' | 'cancelled' | 'error';
  signature?: string;
  error?: string;
  detail?: string;
  amountLamports?: number;
}

interface WrapParams {
  connection: Connection;
  owner: PublicKey;
  amountLamports: bigint;
  priorityFeeMicroLamports: number;
  signTransaction: SignTransactionFn;
}

interface UnwrapParams {
  connection: Connection;
  owner: PublicKey;
  priorityFeeMicroLamports: number;
  signTransaction: SignTransactionFn;
}

export function getWsolAta(owner: PublicKey): PublicKey {
  return getAssociatedTokenAddressSync(
    WSOL_PUBLIC_KEY,
    owner,
    false,
    TOKEN_PROGRAM_ID,
    ASSOCIATED_TOKEN_PROGRAM_ID,
  );
}

function transactionFee(computeUnitLimit: number, priorityFeeMicroLamports: number): number {
  return (
    BASE_TRANSACTION_FEE_LAMPORTS +
    Math.ceil((computeUnitLimit * priorityFeeMicroLamports) / 1_000_000)
  );
}

export function wrapFeeLamports(priorityFeeMicroLamports: number): number {
  return transactionFee(WRAP_COMPUTE_UNIT_LIMIT, priorityFeeMicroLamports);
}

export function unwrapFeeLamports(priorityFeeMicroLamports: number): number {
  return transactionFee(UNWRAP_COMPUTE_UNIT_LIMIT, priorityFeeMicroLamports);
}

function errorOutcome(error: unknown, fallback: string): SolWrapOutcome {
  return {
    status: 'error',
    error: friendlyError(error, fallback),
    detail: errorDetail(error),
  };
}

async function submitTransaction(
  connection: Connection,
  signTransaction: SignTransactionFn,
  transaction: Transaction,
): Promise<string> {
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
  transaction.recentBlockhash = blockhash;
  const signed = await signTransaction(transaction);
  const signature = await connection.sendRawTransaction(signed.serialize(), {
    skipPreflight: false,
    preflightCommitment: 'confirmed',
    maxRetries: 3,
  });
  await confirmSignature(connection, signature, lastValidBlockHeight);
  return signature;
}

export async function wrapSol({
  connection,
  owner,
  amountLamports,
  priorityFeeMicroLamports,
  signTransaction,
}: WrapParams): Promise<SolWrapOutcome> {
  if (amountLamports <= 0n) {
    return { status: 'error', error: '包装金额必须大于 0。' };
  }
  if (amountLamports > BigInt(Number.MAX_SAFE_INTEGER)) {
    return { status: 'error', error: '包装金额超出可处理范围。' };
  }

  const ata = getWsolAta(owner);
  const feeLamports = wrapFeeLamports(priorityFeeMicroLamports);

  try {
    const walletBalance = await connection.getBalance(owner, 'confirmed');
    const ataInfo = await connection.getAccountInfo(ata, 'confirmed');
    const rentLamports = ataInfo
      ? 0
      : await connection.getMinimumBalanceForRentExemption(TOKEN_ACCOUNT_SIZE, 'confirmed');
    const required = amountLamports + BigInt(feeLamports + rentLamports);

    if (BigInt(walletBalance) < required) {
      return {
        status: 'error',
        error: `SOL 余额不足：需要至少 ${Number(required) / 1_000_000_000} SOL（含网络费和首次账户租金）。`,
      };
    }

    const transaction = new Transaction();
    transaction.feePayer = owner;
    transaction.add(
      ComputeBudgetProgram.setComputeUnitLimit({ units: WRAP_COMPUTE_UNIT_LIMIT }),
    );
    if (priorityFeeMicroLamports > 0) {
      transaction.add(
        ComputeBudgetProgram.setComputeUnitPrice({
          microLamports: priorityFeeMicroLamports,
        }),
      );
    }
    if (!ataInfo) {
      transaction.add(
        createAssociatedTokenAccountIdempotentInstruction(
          owner,
          ata,
          owner,
          WSOL_PUBLIC_KEY,
          TOKEN_PROGRAM_ID,
          ASSOCIATED_TOKEN_PROGRAM_ID,
        ),
      );
    }
    transaction.add(
      SystemProgram.transfer({
        fromPubkey: owner,
        toPubkey: ata,
        lamports: Number(amountLamports),
      }),
    );
    transaction.add(createSyncNativeInstruction(ata, TOKEN_PROGRAM_ID));

    const signature = await submitTransaction(connection, signTransaction, transaction);
    return {
      status: 'success',
      signature,
      amountLamports: Number(amountLamports),
    };
  } catch (error) {
    if (isUserRejection(error)) {
      return {
        status: 'cancelled',
        error: '已取消钱包签名。',
        detail: errorDetail(error),
      };
    }
    return errorOutcome(error, '包装 SOL 失败，请稍后重试。');
  }
}

export async function unwrapWsol({
  connection,
  owner,
  priorityFeeMicroLamports,
  signTransaction,
}: UnwrapParams): Promise<SolWrapOutcome> {
  const ata = getWsolAta(owner);
  const feeLamports = unwrapFeeLamports(priorityFeeMicroLamports);

  try {
    const account = await connection.getParsedAccountInfo(ata, 'confirmed');
    if (!account.value) {
      return { status: 'error', error: '没有找到可解包的 wSOL 关联账户。' };
    }

    const data = account.value.data;
    if (!data || typeof data !== 'object' || !('parsed' in data)) {
      return { status: 'error', error: '无法解析 wSOL 账户。' };
    }
    const info = (data as { parsed?: { info?: Record<string, unknown> } }).parsed?.info;
    if (!info) return { status: 'error', error: '无法解析 wSOL 账户。' };

    const tokenAmount = info.tokenAmount as
      | { amount?: string }
      | undefined;
    if (typeof tokenAmount?.amount !== 'string') {
      return { status: 'error', error: 'wSOL 账户余额格式异常。' };
    }

    const amountRaw = BigInt(tokenAmount.amount);
    if (amountRaw <= 0n) {
      return { status: 'error', error: '当前没有可解包的 wSOL 余额。' };
    }
    if (info.state === 'frozen') {
      return { status: 'error', error: 'wSOL 账户处于冻结状态，无法解包。' };
    }

    const ownerAddress = owner.toBase58();
    if (typeof info.closeAuthority === 'string' && info.closeAuthority !== ownerAddress) {
      return { status: 'error', error: 'wSOL 账户的关闭权限不在当前钱包。' };
    }

    const walletBalance = await connection.getBalance(owner, 'confirmed');
    if (walletBalance < feeLamports) {
      return {
        status: 'error',
        error: 'SOL 余额不足以支付解包交易的网络费，请先向钱包充入少量 SOL。',
      };
    }
    if (amountRaw > BigInt(Number.MAX_SAFE_INTEGER)) {
      return { status: 'error', error: 'wSOL 余额超出可处理范围。' };
    }

    const transaction = new Transaction();
    transaction.feePayer = owner;
    transaction.add(
      ComputeBudgetProgram.setComputeUnitLimit({ units: UNWRAP_COMPUTE_UNIT_LIMIT }),
    );
    if (priorityFeeMicroLamports > 0) {
      transaction.add(
        ComputeBudgetProgram.setComputeUnitPrice({
          microLamports: priorityFeeMicroLamports,
        }),
      );
    }
    transaction.add(
      createCloseAccountInstruction(ata, owner, owner, [], TOKEN_PROGRAM_ID),
    );

    const signature = await submitTransaction(connection, signTransaction, transaction);
    return {
      status: 'success',
      signature,
      amountLamports: Number(amountRaw),
    };
  } catch (error) {
    if (isUserRejection(error)) {
      return {
        status: 'cancelled',
        error: '已取消钱包签名。',
        detail: errorDetail(error),
      };
    }
    return errorOutcome(error, '解包 wSOL 失败，请稍后重试。');
  }
}
