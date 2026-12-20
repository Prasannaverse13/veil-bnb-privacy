"use client";
import { connectorsForWallets } from "@rainbow-me/rainbowkit";
import {
  metaMaskWallet,
  injectedWallet,
  trustWallet,
  binanceWallet,
  walletConnectWallet,
  okxWallet,
} from "@rainbow-me/rainbowkit/wallets";
import { createConfig, http } from "wagmi";
import { bsc, bscTestnet } from "wagmi/chains";
import { env, hasWalletConnect } from "./env";
import { rpcFetch } from "./nym";

// WalletConnect-based wallets need a project id; without one we offer injected wallets only.
const wallets = hasWalletConnect
  ? [metaMaskWallet, binanceWallet, trustWallet, okxWallet, walletConnectWallet]
  : [injectedWallet, metaMaskWallet];

const connectors = connectorsForWallets(
  [{ groupName: "Wallets", wallets }],
  {
    appName: "Veil",
    projectId: env.walletConnectProjectId || "veil-local-dev",
  },
);

// All JSON-RPC traffic flows through routedFetch → Nym mixnet when mixnet mode is on.
export const wagmiConfig = createConfig({
  chains: [bscTestnet, bsc],
  connectors,
  ssr: true,
  transports: {
    [bscTestnet.id]: http(env.bscTestnetRpc, { fetchFn: rpcFetch, timeout: 60_000 }),
    [bsc.id]: http(env.bscRpc, { fetchFn: rpcFetch, timeout: 60_000 }),
  },
});

declare module "wagmi" {
  interface Register {
    config: typeof wagmiConfig;
  }
}
