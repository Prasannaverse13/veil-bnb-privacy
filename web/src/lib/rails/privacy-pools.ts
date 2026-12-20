// Privacy Pools v2 integration plan (BNB mainnet, chainId 56).
//
// The `@privacy-pools-v2/sdk` package is early-access and not on npm, so it isn't installed and nothing here
// imports it. Once 0xbow grants access (request via X @0xbowio or t.me/privacypoolspublic):
//   1. add the SDK as a workspace dependency from 0xbow-io/privacy-pools-v2-monorepo
//   2. copy apps/sample-web/src/FetchCircuitArtifacts.ts → src/lib/rails/fetch-circuit-artifacts.ts
//   3. serve packages/circuits/build/* from public/circuits
//   4. implement the functions below and wire them into app/app/shield/privacy-pools.tsx
//
// Flow (from docs.privacypools.com/sdk):
//   const crypto = new CryptoService();
//   const keys = crypto.deriveKeysFromSignature({ signature, signerAddress, addressHash, revocableKeyIndex: "0x0" });
//   const session = await PoolSessionBuilder.fromConfig({
//     chainId: 56, rpcUrl, ownerAddress, protocolKeys: { ...keys, revocableKeyIndex: "0x0" },
//     aspUrl: "https://api-v2.0xbow.io",
//     relayers: [/* from /v1/details */], walletInteractor: { type: "viem", walletClient },
//     deployment: BNB_DEPLOYMENT,
//   }).withCircuitArtifacts(new FetchCircuitArtifacts("/circuits")).create();
//   await session.deposit({ tokenId: NATIVE, value });                       // pending until ASP approval
//   if (!(await session.isKeystoreRegistered())) await session.registerKeystore();
//   const t = await session.prepareTransfer(params); await session.relayTransfer(t.relayOptions[0]);
//   const w = await session.prepareWithdraw(params); await session.relayWithdraw(w.relayOptions[0]);
//
// Note: public bsc-dataseed RPCs don't serve eth_getLogs, so note discovery needs an archive-capable RPC.

export const PRIVACY_POOLS_BNB = {
  chainId: 56,
  aspUrl: "https://api-v2.0xbow.io",
  relayerUrl: "https://relayer-v2-prod-149184580131.us-east1.run.app",
  PoolVault: "0x0Eb42804BF897662aF851370eaeAdcDBEC1b97ed",
  Entrypoint: "0xca1e072236D231130059eeA6Bfceb7F4e9a1F0C3",
  Keystore: "0x6E463391c79b7e1A88eF26E0B023f9A6C9938a71",
  ASPRegistry: "0x259C0BEa1d783c202509BD3b2688d23b8AEf58B0",
  NATIVE: "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
  USDT: "0x55d398326f99059fF775485246999027B3197955",
} as const;

export const privacyPoolsSdkAvailable = false;
