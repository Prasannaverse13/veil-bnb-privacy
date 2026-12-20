// Public (browser-safe) configuration. Every value has a safe default so the app boots
// without a .env file; features that need a real key show a "configure" state instead.
export const env = {
  walletConnectProjectId: process.env.NEXT_PUBLIC_WC_PROJECT_ID ?? "",
  bscRpc: process.env.NEXT_PUBLIC_BSC_RPC ?? "https://bsc-dataseed.bnbchain.org",
  bscTestnetRpc:
    process.env.NEXT_PUBLIC_BSC_TESTNET_RPC ?? "https://bsc-testnet-dataseed.bnbchain.org",
  zamaRelayerUrl: process.env.NEXT_PUBLIC_ZAMA_RELAYER_URL ?? "https://relayer.testnet.zama.org",
  appUrl: process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
};

export const hasWalletConnect = env.walletConnectProjectId.length > 0;
