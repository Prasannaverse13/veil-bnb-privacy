"use client";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { useDisconnect } from "wagmi";
import { useAuth } from "./providers";
import { short } from "./ui";
import type { ReactNode } from "react";

/** Connect → sign in (SIWE) → signed-in chip with sign out + disconnect. */
export function WalletButton() {
  const { status, signOut } = useAuth();
  const { disconnect } = useDisconnect();
  return (
    <ConnectButton.Custom>
      {({ account, chain, openConnectModal, openChainModal, openAccountModal, mounted, authenticationStatus }) => {
        const ready = mounted && authenticationStatus !== "loading";
        if (!ready) return <div className="h-8 w-36" aria-hidden />;
        if (!account) {
          return (
            <button className="btn btn-primary btn-sm" onClick={openConnectModal}>
              Connect wallet
            </button>
          );
        }
        if (chain?.unsupported) {
          return (
            <button className="btn btn-sm border-leak text-leak" onClick={openChainModal}>
              Wrong network
            </button>
          );
        }
        if (status !== "authenticated") {
          return (
            <div className="flex items-center gap-2">
              <button className="btn btn-primary btn-sm" onClick={openConnectModal}>
                Sign in
              </button>
              <button className="btn btn-sm" onClick={() => disconnect()} title="Disconnect wallet">
                Disconnect
              </button>
            </div>
          );
        }
        return (
          <div className="flex items-center gap-2">
            <button className="btn btn-sm" onClick={openChainModal} title="Switch network">
              {chain?.name ?? "Network"}
            </button>
            <button className="btn btn-sm mono" onClick={openAccountModal} title="Account">
              <span className="sq bg-ok" aria-hidden />
              {short(account.address)}
            </button>
            <button
              className="btn btn-sm"
              onClick={async () => {
                await signOut();
                disconnect();
              }}
            >
              Sign out
            </button>
          </div>
        );
      }}
    </ConnectButton.Custom>
  );
}

/** Wraps module content that needs a signed-in wallet. */
export function RequireAuth({ children, what = "use this module" }: { children: ReactNode; what?: string }) {
  const { status } = useAuth();
  if (status === "loading") return <div className="panel h-40 animate-pulse" />;
  if (status !== "authenticated") {
    return (
      <div className="panel flex flex-col items-start gap-3 p-6">
        <span className="label">Wallet required</span>
        <p className="text-ink-2">Connect a wallet and sign in to {what}. Signing in is a free signature; it doesn't send a transaction.</p>
        <WalletButton />
      </div>
    );
  }
  return <>{children}</>;
}
