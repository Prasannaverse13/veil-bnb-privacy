// Deploy Veil contracts. Usage:
//   npx hardhat keystore set BSC_TESTNET_RPC_URL
//   npx hardhat keystore set BSC_TESTNET_PRIVATE_KEY
//   npx hardhat run scripts/deploy.ts --network bscTestnet
// Writes deployments/<network>.json, then run `node scripts/export-abis.ts`.
import { network } from "hardhat";
import { mkdirSync, writeFileSync } from "node:fs";

const FLAP_PORTAL = "0x000042108465206185A077Edc3F3fd2b49060000"; // Pool Launch Portal (BSC mainnet + testnet)
const FLAP_GUARDIAN_TESTNET = "0x00004d58290854c5E9880F4b5B1993c6Ad8b0000";

const conn = await network.connect();
const { viem } = conn;
const [deployer] = await viem.getWalletClients();
const publicClient = await viem.getPublicClient();
const chainId = await publicClient.getChainId();
console.log(`Deploying to chain ${chainId} from ${deployer.account.address}`);

const veilUsd = await viem.deployContract("VeilUSD", [deployer.account.address]);
console.log("VeilUSD", veilUsd.address);
const tokenDeployer = await viem.deployContract("LaunchTokenDeployer", []);
console.log("LaunchTokenDeployer", tokenDeployer.address);
const sealed = await viem.deployContract("SealedBidLaunch", [tokenDeployer.address]);
console.log("SealedBidLaunch", sealed.address);
const payroll = await viem.deployContract("ConfidentialPayroll", []);
console.log("ConfidentialPayroll", payroll.address);
const gate = await viem.deployContract("PrivateGate", []);
console.log("PrivateGate", gate.address);

let veilLauncherFactory = "0x0000000000000000000000000000000000000000";
let rewardsVaultFactory = "0x0000000000000000000000000000000000000000";
if (chainId === 97 || process.env.DEPLOY_FLAP === "1") {
  const guardian = process.env.FLAP_GUARDIAN ?? FLAP_GUARDIAN_TESTNET;
  const lf = await viem.deployContract("VeilLauncherFactory", [FLAP_PORTAL, guardian]);
  veilLauncherFactory = lf.address;
  console.log("VeilLauncherFactory", lf.address, "(needs Flap enablement before Portal.newLauncher works)");
  const vf = await viem.deployContract("PrivateRewardsVaultFactory", [FLAP_PORTAL, guardian]);
  rewardsVaultFactory = vf.address;
  console.log("PrivateRewardsVaultFactory", vf.address);
}

const out = {
  chainId,
  deployedAt: new Date().toISOString(),
  deployer: deployer.account.address,
  VeilUSD: veilUsd.address,
  LaunchTokenDeployer: tokenDeployer.address,
  SealedBidLaunch: sealed.address,
  ConfidentialPayroll: payroll.address,
  PrivateGate: gate.address,
  VeilLauncherFactory: veilLauncherFactory,
  PrivateRewardsVaultFactory: rewardsVaultFactory,
  FlapPortal: FLAP_PORTAL,
};
mkdirSync("deployments", { recursive: true });
writeFileSync(`deployments/${conn.networkName}.json`, JSON.stringify(out, null, 2));
console.log(`Saved deployments/${conn.networkName}.json`);
