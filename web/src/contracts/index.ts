import { deployed } from "./generated/addresses";
export * from "./generated/abis";

const ZERO = "0x0000000000000000000000000000000000000000" as const;
type Hex = `0x${string}`;

// NEXT_PUBLIC_* env vars override the generated file (handy after a redeploy).
export const addresses = {
  VeilUSD: (process.env.NEXT_PUBLIC_VEIL_USD ?? deployed.VeilUSD) as Hex,
  SealedBidLaunch: (process.env.NEXT_PUBLIC_SEALED_BID_LAUNCH ?? deployed.SealedBidLaunch) as Hex,
  ConfidentialPayroll: (process.env.NEXT_PUBLIC_CONFIDENTIAL_PAYROLL ?? deployed.ConfidentialPayroll) as Hex,
  PrivateGate: (process.env.NEXT_PUBLIC_PRIVATE_GATE ?? deployed.PrivateGate) as Hex,
  VeilLauncherFactory: (process.env.NEXT_PUBLIC_VEIL_LAUNCHER_FACTORY ?? deployed.VeilLauncherFactory) as Hex,
  PrivateRewardsVaultFactory: (process.env.NEXT_PUBLIC_PRIVATE_REWARDS_VAULT_FACTORY ?? deployed.PrivateRewardsVaultFactory) as Hex,
  FlapPortal: "0x000042108465206185A077Edc3F3fd2b49060000" as Hex,
  // Zama's own confidential test token on BSC testnet (usable instead of cVUSD).
  ZamaCUSDCMock: "0xbD875FBC6048461f703691793049Da082CeF9e78" as Hex,
};

export const isDeployed = (a: Hex) => a !== ZERO;
