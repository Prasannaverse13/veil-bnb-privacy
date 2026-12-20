"use client";
import { useState } from "react";
import { hexToBytes, keccak256 } from "viem";
import { useAccount, useSignMessage } from "wagmi";
import { Notice } from "@/components/ui";

const SALT = "veil.anomapay.v1";
const MESSAGE = "Veil: derive my AnomaPay keyring.\n\nThis signature is used locally as key material. Only sign it on Veil.";

/**
 * AnomaPay: derive a real Anoma keyring deterministically from one wallet signature, then show the
 * Pay Address (four public keys, Base64URL). Senders pay it from anomapay.app. The keyring never
 * leaves this tab and isn't stored.
 */
export function AnomaRail() {
  const { address } = useAccount();
  const { signMessageAsync } = useSignMessage();
  const [payAddress, setPayAddress] = useState<string | null>(null);
  const [check, setCheck] = useState("");
  const [valid, setValid] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const derive = async () => {
    setBusy(true);
    setErr(null);
    try {
      const sig = await signMessageAsync({ message: MESSAGE });
      // Hash the signature into 32 bytes of input key material (IKM).
      const ikm = new Uint8Array(hexToBytes(keccak256(sig)));
      const sdk = await import("@anomaorg/anoma-app-sdk");
      const keyring = sdk.createUserKeyringFromIkm(ikm, `${SALT}:${address?.toLowerCase()}`);
      setPayAddress(sdk.getPayAddressFromKeyring(keyring));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const validate = async (v: string) => {
    setCheck(v);
    if (!v) return setValid(null);
    const sdk = await import("@anomaorg/anoma-app-sdk");
    setValid(sdk.isValidPayAddress(v.trim()));
  };

  return (
    <div className="space-y-6">
      <section className="panel space-y-3 p-5">
        <div className="label">Your AnomaPay Pay Address</div>
        <p className="text-[14px] text-ink-2">
          A Pay Address bundles four public keys: authority, discovery, encryption and nullifier commitment. Anyone can send you a shielded
          payment to it on BNB Smart Chain without learning your EVM address. Veil derives it from one signature, so the same wallet always gives the same address.
        </p>
        {payAddress ? (
          <>
            <div className="mono break-all border border-rule bg-wash p-3 text-[12px]">{payAddress}</div>
            <div className="flex flex-wrap gap-2">
              <button className="btn btn-sm" onClick={() => navigator.clipboard.writeText(payAddress)}>Copy</button>
              <a className="btn btn-sm btn-primary" href="https://anomapay.app" target="_blank" rel="noreferrer">Send or receive on AnomaPay</a>
            </div>
          </>
        ) : (
          <button className="btn btn-primary" disabled={busy} onClick={derive}>{busy ? "Deriving keyring…" : "Derive Pay Address"}</button>
        )}
      </section>

      <section className="panel space-y-3 p-5">
        <div className="label">Check a Pay Address before paying</div>
        <input className="field mono text-[12px]" placeholder="Paste a Pay Address" value={check} onChange={(e) => void validate(e.target.value)} />
        {valid !== null && (
          <p className={valid ? "text-[13px] text-ok" : "text-[13px] text-leak"}>{valid ? "Valid: the CRC32 checksum and key lengths match." : "Not a valid Pay Address."}</p>
        )}
      </section>

      <section>
        <div className="label">How a shielded payment works</div>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-[13px] text-ink-2">
          <li><b>Mint:</b> deposit USDT or USDC into the shielded pool with a Permit2 signature. This step is public.</li>
          <li><b>Transfer:</b> a proof consumes your notes and creates new ones for the receiver&apos;s Pay Address, so amount and parties are hidden. Proving takes about 20 s per note pair.</li>
          <li><b>Burn:</b> withdraw to any EVM address. This step is public, and it isn&apos;t linked to the mint.</li>
        </ol>
      </section>
      {err && <Notice tone="error">{err}</Notice>}
    </div>
  );
}
