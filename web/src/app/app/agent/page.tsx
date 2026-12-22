"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { PageHeader, Notice } from "@/components/ui";
import { RequireAuth } from "@/components/wallet";
import { routedFetch } from "@/lib/nym";

type Msg = { role: "user" | "assistant"; content: string };
type Action = {
  rail: string;
  kind: string;
  title: string;
  params: { token: string; amount: string; recipient: string; memo: string };
  hidden: string[];
  visible: string[];
  route: string;
};

const SUGGESTIONS = [
  "Pay my 3 contractors 500 USDT each without anyone seeing the amounts.",
  "I have ZEC in a shielded wallet. Fund 0.3 BNB on BSC with it.",
  "Which rail should I use to send 2,000 USDT to a friend so nobody can link it to my main wallet?",
  "Swap 100 USDT on BSC to NEAR privately. What will still be public?",
];

export default function AgentPage() {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [actions, setActions] = useState<Action[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);

  const send = async (text: string) => {
    if (!text.trim() || busy) return;
    const next: Msg[] = [...msgs, { role: "user", content: text.trim() }];
    setMsgs(next);
    setInput("");
    setBusy(true);
    setErr(null);
    try {
      const r = await routedFetch("/api/agent", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messages: next }),
        credentials: "include",
        purpose: "Veil agent",
      });
      const d = (await r.json()) as { reply?: string; actions?: Action[]; error?: string };
      if (!r.ok) throw new Error(d.error ?? `HTTP ${r.status}`);
      setMsgs([...next, { role: "assistant", content: d.reply || "(no reply)" }]);
      if (d.actions?.length) setActions((a) => [...d.actions!, ...a]);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      setTimeout(() => end.current?.scrollIntoView({ behavior: "smooth" }), 50);
    }
  };

  return (
    <div className="space-y-8">
      <PageHeader eyebrow="Assist" title="Private agent" track={["AnomaPay · AI agent payments", "Hinkal", "NEAR Intents · confidential agents"]}>
        Tell the agent what you want to do in plain words. It picks a privacy rail, explains what will and won&apos;t be visible, quotes swaps,
        and drafts the action. It can&apos;t move funds: you review every action and sign it in your own wallet.
      </PageHeader>
      <RequireAuth what="talk to the agent">
        <div className="grid gap-8 lg:grid-cols-[1.3fr_1fr]">
          <section className="panel flex min-h-[520px] flex-col">
            <div className="flex-1 space-y-5 overflow-y-auto p-5">
              {msgs.length === 0 && (
                <div className="space-y-2">
                  <div className="label">Try</div>
                  {SUGGESTIONS.map((s) => (
                    <button key={s} onClick={() => void send(s)} className="block w-full border border-rule px-3 py-2 text-left text-[14px] text-ink-2 hover:border-rule-strong hover:text-ink">
                      {s}
                    </button>
                  ))}
                </div>
              )}
              {msgs.map((m, i) => (
                <div key={i} className={m.role === "user" ? "ml-auto max-w-[85%] rounded-2xl rounded-br-md bg-white px-4 py-2.5 text-black" : "max-w-[92%]"}>
                  {m.role === "assistant" && <div className="label mb-1">Veil agent</div>}
                  <p className="whitespace-pre-wrap text-[14px] leading-relaxed">{m.content}</p>
                </div>
              ))}
              {busy && <div className="label animate-pulse">thinking · checking rails</div>}
              <div ref={end} />
            </div>
            <form
              className="flex gap-2 border-t border-rule p-3"
              onSubmit={(e) => {
                e.preventDefault();
                void send(input);
              }}
            >
              <input className="field" placeholder="Describe a private payment, swap or launch…" value={input} onChange={(e) => setInput(e.target.value)} aria-label="Message" />
              <button className="btn btn-primary" disabled={busy || !input.trim()}>Send</button>
            </form>
          </section>
          <aside className="space-y-4">
            {err && <Notice tone="error">{err}</Notice>}
            <div className="label">Drafted actions · review before signing</div>
            {actions.length === 0 && <p className="text-[13px] text-ink-3">Actions the agent drafts appear here.</p>}
            {actions.map((a, i) => (
              <article key={i} className="panel">
                <header className="border-b border-rule px-4 py-3">
                  <div className="mono text-[11px] uppercase tracking-[0.08em] text-ink-3">{a.rail} · {a.kind}</div>
                  <h3 className="mt-0.5 font-medium">{a.title}</h3>
                </header>
                <dl className="mono grid grid-cols-[88px_1fr] gap-y-1 px-4 py-3 text-[12px]">
                  <dt className="text-ink-3">token</dt><dd>{a.params.token || "–"}</dd>
                  <dt className="text-ink-3">amount</dt><dd>{a.params.amount || "–"}</dd>
                  <dt className="text-ink-3">recipient</dt><dd className="break-all">{a.params.recipient || "–"}</dd>
                </dl>
                <div className="grid grid-cols-2 gap-4 border-t border-rule px-4 py-3 text-[12px]">
                  <div><div className="label text-ok">hidden</div><ul className="mt-1 space-y-0.5">{a.hidden.map((h) => <li key={h}>{h}</li>)}</ul></div>
                  <div><div className="label text-leak">visible</div><ul className="mt-1 space-y-0.5">{a.visible.map((h) => <li key={h}>{h}</li>)}</ul></div>
                </div>
                <footer className="border-t border-rule px-4 py-3">
                  <Link
                    className="btn btn-primary btn-sm"
                    href={`${a.route}${a.route.includes("?") ? "&" : "?"}${new URLSearchParams({ amount: a.params.amount, recipient: a.params.recipient, token: a.params.token }).toString()}`}
                  >
                    Review &amp; sign
                  </Link>
                </footer>
              </article>
            ))}
          </aside>
        </div>
      </RequireAuth>
    </div>
  );
}
