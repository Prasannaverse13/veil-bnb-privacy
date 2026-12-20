"use client";
import { useSyncExternalStore } from "react";
import clsx from "clsx";
import { getState, setMixnet, subscribe, type NymState } from "@/lib/nym";

const server: NymState = { enabled: false, strict: true, tunnelState: "off", tunnelError: "", flows: [] };

export function useNym() {
  return useSyncExternalStore(subscribe, getState, () => server);
}

export function MixnetToggle() {
  const s = useNym();
  const label = !s.enabled ? "Clearnet" : s.tunnelState === "ready" ? "Mixnet on" : s.tunnelState === "connecting" ? "Connecting…" : s.tunnelState === "error" ? "Mixnet error" : "Mixnet";
  return (
    <button
      role="switch"
      aria-checked={s.enabled}
      onClick={() => void setMixnet(!s.enabled)}
      title={s.tunnelError || "Route RPC and API traffic through the Nym mixnet"}
      className={clsx("btn btn-sm gap-2", s.enabled && s.tunnelState === "error" && "border-leak text-leak")}
    >
      <span
        aria-hidden
        className={clsx(
          "sq",
          !s.enabled ? "bg-ink-3" : s.tunnelState === "ready" ? "bg-ok" : s.tunnelState === "error" ? "bg-leak" : "bg-pending animate-pulse",
        )}
      />
      {label}
    </button>
  );
}
