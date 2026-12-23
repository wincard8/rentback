export type Cluster = 'mainnet-beta' | 'devnet' | 'testnet' | 'custom';

export type ProgramKind = 'spl' | 'token2022';

export type ScanStatus = 'idle' | 'scanning' | 'success' | 'error';

export type AccountFilter = 'all' | 'empty' | 'balance' | 'wsol' | 'locked';

export type AccountSort = 'rent' | 'value' | 'name';

export type LockedReason =
  | 'frozen'
  | 'closeAuthority'
  | 'uninitialized'
  | 'owner'
  | null;

export interface TokenMetadata {
  symbol: string;
  name: string;
  icon?: string;
  usdPrice?: number;
}

export interface TokenAccountRow {
  id: string;
  pubkey: string;
  mint: string;
  owner: string;
  programId: string;
  programKind: ProgramKind;
  amountRaw: bigint;
  decimals: number;
  /** Rent-exempt lamports locked in the token account. For wSOL this excludes the wrapped balance. */
  rentLamports: number;
  /** All lamports returned to the wallet when the account is closed. */
  totalLamports: number;
  /** Portion of totalLamports that is wrapped SOL (native token balance). */
  nativeLamports: number;
  isNative: boolean;
  isWsol: boolean;
  isNft: boolean;
  frozen: boolean;
  state: string;
  closeAuthority: string | null;
  canClose: boolean;
  lockedReason: LockedReason;
  needsBurn: boolean;
  metadata: TokenMetadata;
}

export interface TokenScanResult {
  accounts: TokenAccountRow[];
  solBalance: number;
  slot: number | null;
}

export interface TokenScanState {
  status: ScanStatus;
  accounts: TokenAccountRow[];
  solBalance: number | null;
  scannedAt: number | null;
  slot: number | null;
  error: string | null;
  detail: string | null;
  metadataPending: boolean;
}

export interface Settings {
  rpcUrl: string;
  priorityFeeMicroLamports: number;
}

export interface ClusterInfo {
  status: 'loading' | 'ok' | 'error';
  cluster: Cluster | null;
  label: string;
  latencyMs: number | null;
  error: string | null;
  genesisHash: string | null;
  rpcUrl: string;
}

export interface FilterCounts {
  all: number;
  empty: number;
  balance: number;
  wsol: number;
  locked: number;
}

export interface ExecutionSignature {
  signature: string;
  accountIds: string[];
  accountCount: number;
  burnedCount: number;
  grossLamports: number;
  plannedFeeLamports: number;
}

export type ExecutionStage =
  | 'verifying'
  | 'signing'
  | 'sending'
  | 'confirming'
  | 'confirmed'
  | 'done'
  | 'stopped';

export interface ExecutionProgress {
  stage: ExecutionStage;
  batchIndex: number;
  totalBatches: number;
  completedBatches: number;
  totalAccounts: number;
  completedAccounts: number;
  currentBatchCount: number;
  currentSignature?: string;
  signatures: ExecutionSignature[];
  error?: string;
}

export type ExecutionStatus = 'success' | 'cancelled' | 'error' | 'stale';

export interface ExecutionOutcome {
  status: ExecutionStatus;
  completedIds: string[];
  signatures: ExecutionSignature[];
  totalAccountCount: number;
  error?: string;
  detail?: string;
  pendingSignature?: string;
}
