"use client";
import { useCallback, useState } from "react";
import { useAccount, usePublicClient, useSwitchChain, useWalletClient, useWriteContract } from "wagmi";
import { bscTestnet } from "wagmi/chains";
import type { Abi } from "viem";
import { getZama } from "./zama";

type Hex = `0x${string}`;

/** Wallet + Zama SDK + a tx helper that waits for the receipt, all pinned to BSC testnet. */
export function useZama() {
  const { address, chainId } = useAccount();
  const { data: walletClient } = useWalletClient({ chainId: bscTestnet.id });
  const publicClient = usePublicClient({ chainId: bscTestnet.id });
  const { switchChainAsync } = useSwitchChain();
  const { writeContractAsync } = useWriteContract();
  const [pending, setPending] = useState<string | null>(null);

  const ensureChain = useCallback(async () => {
    if (chainId !== bscTestnet.id) await switchChainAsync({ chainId: bscTestnet.id });
  }, [chainId, switchChainAsync]);

  const sdk = useCallback(async () => {
    if (!walletClient || !publicClient) throw new Error("Connect a wallet on BSC testnet first.");
    await ensureChain();
    return getZama(walletClient, publicClient);
  }, [walletClient, publicClient, ensureChain]);

  /** Send a contract write and wait for it to be mined. Returns the tx hash. */
  const send = useCallback(
    async (label: string, req: { address: Hex; abi: Abi; functionName: string; args?: readonly unknown[]; value?: bigint }) => {
      if (!publicClient) throw new Error("No RPC client");
      await ensureChain();
      setPending(label);
      try {
        const hash = await writeContractAsync({ ...req, chainId: bscTestnet.id } as Parameters<typeof writeContractAsync>[0]);
        const receipt = await publicClient.waitForTransactionReceipt({ hash });
        if (receipt.status !== "success") throw new Error(`${label} reverted (tx ${hash})`);
        return hash;
      } finally {
        setPending(null);
      }
    },
    [publicClient, writeContractAsync, ensureChain],
  );

  return { address: address as Hex | undefined, publicClient, sdk, send, pending, onTestnet: chainId === bscTestnet.id, ensureChain };
}

export function errMsg(e: unknown) {
  const m = e instanceof Error ? e.message : String(e);
  // viem errors are long; keep the first useful line.
  const short = m.split("\n").find((l) => l.trim() && !l.startsWith("Request Arguments")) ?? m;
  return short.replace(/^.*?reverted with the following reason:\s*/i, "").slice(0, 280);
}
