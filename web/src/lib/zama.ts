"use client";
// Zama FHEVM client (BSC testnet). Wraps @zama-fhe/sdk 3.x:
//   sdk.encrypt({ values, contractAddress, userAddress }) → { encryptedValues, inputProof }
//   sdk.decryption.decryptValues([{ encryptedValue, contractAddress }])   (user decrypt, EIP-712 permit)
//   sdk.decryption.decryptPublicValues([handle])  → { clearValues, abiEncodedClearValues, decryptionProof }
import type { PublicClient, WalletClient } from "viem";
import { env } from "./env";

type Hex = `0x${string}`;
type Sdk = import("@zama-fhe/sdk").ZamaSDK;

let cached: { key: string; sdk: Promise<Sdk> } | null = null;

export const ZERO_HANDLE = "0x0000000000000000000000000000000000000000000000000000000000000000" as Hex;
export const isEmptyHandle = (h?: string | null) => !h || /^0x0*$/.test(h);

export function getZama(walletClient: WalletClient, publicClient: PublicClient): Promise<Sdk> {
  const key = `${walletClient.account?.address}:${walletClient.chain?.id}`;
  if (cached?.key === key) return cached.sdk;
  cached?.sdk.then((s) => s.dispose()).catch(() => undefined);
  const sdk = (async () => {
    const [{ ZamaSDK }, { web }, { createConfig }, { bscTestnet }] = await Promise.all([
      import("@zama-fhe/sdk"),
      import("@zama-fhe/sdk/web"),
      import("@zama-fhe/sdk/viem"),
      import("@zama-fhe/sdk/chains"),
    ]);
    const chain = { ...bscTestnet, network: env.bscTestnetRpc, relayerUrl: env.zamaRelayerUrl } as const;
    const config = createConfig({
      chains: [chain],
      publicClient,
      walletClient,
      relayers: { [chain.id]: web() } as { 97: ReturnType<typeof web> },
    });
    return new ZamaSDK(config);
  })();
  cached = { key, sdk };
  sdk.catch(() => {
    if (cached?.sdk === sdk) cached = null;
  });
  return sdk;
}

/** Encrypt one uint64 for (contract, user). Returns the external handle + input proof. */
export async function encryptU64(sdk: Sdk, contract: Hex, user: Hex, value: bigint) {
  const r = await sdk.encrypt({ values: [{ type: "euint64", value }], contractAddress: contract, userAddress: user });
  return { handle: r.encryptedValues[0] as Hex, proof: r.inputProof as Hex };
}

/** User-decrypt handles the connected wallet is allowed to read. Prompts one EIP-712 signature per session. */
export async function userDecrypt(sdk: Sdk, items: { handle: Hex; contract: Hex }[]): Promise<Record<string, bigint | boolean>> {
  const real = items.filter((i) => !isEmptyHandle(i.handle));
  if (real.length === 0) return {};
  const input = real.map((i) => ({ encryptedValue: i.handle, contractAddress: i.contract }));
  try {
    return normalize(await sdk.decryption.decryptValues(input));
  } catch (e) {
    // No permit yet for these contracts: grant (one signature) and retry once.
    await sdk.permits.grantPermit(Array.from(new Set(real.map((i) => i.contract))));
    return normalize(await sdk.decryption.decryptValues(input));
    void e;
  }
}

/** Public decryption for handles made publicly decryptable onchain (FHE.makePubliclyDecryptable). */
export async function publicDecrypt(sdk: Sdk, handles: Hex[]) {
  const r = await sdk.decryption.decryptPublicValues(handles);
  return { clear: normalize(r.clearValues), proof: r.decryptionProof as Hex, abi: r.abiEncodedClearValues as Hex };
}

function normalize(rec: Record<string, unknown>): Record<string, bigint | boolean> {
  const out: Record<string, bigint | boolean> = {};
  for (const [k, v] of Object.entries(rec)) {
    out[k.toLowerCase()] = typeof v === "boolean" ? v : typeof v === "bigint" ? v : BigInt(String(v));
  }
  return out;
}

export const fmt6 = (v: bigint | boolean | undefined) => {
  if (typeof v !== "bigint") return "–";
  const whole = v / 1_000_000n;
  const frac = (v % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  return `${whole.toLocaleString()}${frac ? "." + frac : ""}`;
};

export const parse6 = (s: string) => {
  const [w, f = ""] = s.trim().split(".");
  if (!/^\d+$/.test(w || "0") || !/^\d*$/.test(f)) throw new Error("Invalid amount");
  return BigInt(w || "0") * 1_000_000n + BigInt((f + "000000").slice(0, 6));
};
