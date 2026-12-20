"use client";
import "@rainbow-me/rainbowkit/styles.css";
import {
  RainbowKitProvider,
  RainbowKitAuthenticationProvider,
  createAuthenticationAdapter,
  darkTheme,
  type AuthenticationStatus,
} from "@rainbow-me/rainbowkit";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { WagmiProvider, useAccount, useAccountEffect } from "wagmi";
import { createSiweMessage } from "viem/siwe";
import { wagmiConfig } from "@/lib/wagmi";
import { installLeakGuard } from "@/lib/nym";

type Auth = { status: AuthenticationStatus; address: string | null; signOut: () => Promise<void> };
const AuthContext = createContext<Auth>({ status: "loading", address: null, signOut: async () => {} });
export const useAuth = () => useContext(AuthContext);

function AuthLayer({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthenticationStatus>("loading");
  const [address, setAddress] = useState<string | null>(null);
  const { address: connected } = useAccount();

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => r.json())
      .then((d: { address: string | null }) => {
        setAddress(d.address);
        setStatus(d.address ? "authenticated" : "unauthenticated");
      })
      .catch(() => setStatus("unauthenticated"));
  }, []);

  // If the wallet switches account, the old session no longer matches: sign out.
  useEffect(() => {
    if (status === "authenticated" && connected && address && connected.toLowerCase() !== address.toLowerCase()) {
      void fetch("/api/auth/logout", { method: "POST" }).then(() => {
        setAddress(null);
        setStatus("unauthenticated");
      });
    }
  }, [connected, address, status]);

  const signOut = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    setAddress(null);
    setStatus("unauthenticated");
  };

  // Disconnecting the wallet ends the session too.
  useAccountEffect({ onDisconnect: () => void signOut() });

  const adapter = useMemo(
    () =>
      createAuthenticationAdapter({
        getNonce: async () => (await fetch("/api/auth/nonce")).text(),
        createMessage: ({ nonce, address, chainId }) =>
          createSiweMessage({
            domain: window.location.host,
            address,
            statement: "Sign in to Veil. This signature proves you own this wallet and costs no gas.",
            uri: window.location.origin,
            version: "1",
            chainId,
            nonce,
          }),
        verify: async ({ message, signature }) => {
          const r = await fetch("/api/auth/verify", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ message, signature }),
          });
          const d = (await r.json()) as { ok: boolean; address?: string };
          if (d.ok && d.address) {
            setAddress(d.address);
            setStatus("authenticated");
          }
          return d.ok;
        },
        signOut,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  return (
    <AuthContext.Provider value={{ status, address, signOut }}>
      <RainbowKitAuthenticationProvider adapter={adapter} status={status}>
        <RainbowKitProvider
          modalSize="compact"
          theme={darkTheme({ accentColor: "#FFFFFF", accentColorForeground: "#000000", borderRadius: "large", fontStack: "system", overlayBlur: "small" })}
        >
          {children}
        </RainbowKitProvider>
      </RainbowKitAuthenticationProvider>
    </AuthContext.Provider>
  );
}

export function Providers({ children }: { children: ReactNode }) {
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 15_000 } } }));
  useEffect(() => installLeakGuard(), []);
  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={qc}>
        <AuthLayer>{children}</AuthLayer>
      </QueryClientProvider>
    </WagmiProvider>
  );
}
