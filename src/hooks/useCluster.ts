import { useEffect, useState } from 'react';
import { friendlyError } from '../lib/errors';
import { probeRpc } from '../lib/rpc';
import type { ClusterInfo } from '../lib/types';

const INITIAL_CLUSTER_INFO: ClusterInfo = {
  status: 'loading',
  cluster: null,
  label: '检测网络',
  latencyMs: null,
  error: null,
  genesisHash: null,
  rpcUrl: '',
};

export function useCluster(rpcUrl: string): ClusterInfo {
  const [info, setInfo] = useState<ClusterInfo>(INITIAL_CLUSTER_INFO);

  useEffect(() => {
    let cancelled = false;
    setInfo({ ...INITIAL_CLUSTER_INFO, rpcUrl });

    void probeRpc(rpcUrl)
      .then((result) => {
        if (cancelled) return;
        setInfo({
          status: 'ok',
          cluster: result.cluster,
          label: result.label,
          latencyMs: result.latencyMs,
          error: null,
          genesisHash: result.genesisHash,
          rpcUrl,
        });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setInfo({
          status: 'error',
          cluster: null,
          label: 'RPC 异常',
          latencyMs: null,
          error: friendlyError(error, '无法连接 RPC，请检查网络或在设置中更换节点。'),
          genesisHash: null,
          rpcUrl,
        });
      });

    return () => {
      cancelled = true;
    };
  }, [rpcUrl]);

  return info;
}
