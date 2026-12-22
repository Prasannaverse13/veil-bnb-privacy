"use client";
import { useCallback, useEffect, useState } from "react";
import clsx from "clsx";
import { isAddress } from "viem";
import { addresses, confidentialPayrollAbi, isDeployed } from "@/contracts";
import { ConfidentialWallet } from "@/components/confidential-wallet";
import { ExposureLedger, Field, Notice, PageHeader, Redacted, TxLink, short } from "@/components/ui";
import { RequireAuth } from "@/components/wallet";
import { errMsg, useZama } from "@/lib/use-zama";
import { encryptU64, fmt6, parse6, userDecrypt } from "@/lib/zama";

type Hex = `0x${string}`;
type PayrollInfo = { id: bigint; name: string; employer: Hex; auditor: Hex; runs: number; lastRunAt: number; employeeCount: number; totalPaid: Hex };
type Emp = { address: Hex; active: boolean; salary: Hex; totalPaid: Hex; lastPayment: Hex };

const PAYROLL = addresses.ConfidentialPayroll;
const ZERO = "0x0000000000000000000000000000000000000000";

export default function PayrollPage() {
  const [tab, setTab] = useState<"employer" | "employee">("employer");
  return (
    <div className="space-y-8">
      <PageHeader eyebrow="Encrypt · 02" title="Confidential payroll" track={["Zama · confidential payroll"]}>
        Salaries are stored as FHE ciphertext on BSC. The contract adds them up and pays them without ever seeing a number. Each employee can
        decrypt only their own pay. You can grant an auditor read access to everything, and that grant is recorded onchain.
      </PageHeader>
      <RequireAuth what="run or receive confidential payroll">
        {!isDeployed(PAYROLL) ? (
          <Notice tone="warn">ConfidentialPayroll isn&apos;t deployed yet. See contracts/README.md.</Notice>
        ) : (
          <>
            <div className="flex gap-1" role="tablist">
              {(["employer", "employee"] as const).map((t) => (
                <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
                  className={clsx("btn btn-sm", tab === t && "btn-on")}>
                  {t === "employer" ? "I pay people" : "I get paid"}
                </button>
              ))}
            </div>
            {tab === "employer" ? <Employer /> : <Employee />}
          </>
        )}
      </RequireAuth>
    </div>
  );
}

function Employer() {
  const { address, publicClient, sdk, send, pending } = useZama();
  const [payrolls, setPayrolls] = useState<PayrollInfo[]>([]);
  const [sel, setSel] = useState<bigint | null>(null);
  const [emps, setEmps] = useState<Emp[]>([]);
  const [clear, setClear] = useState<Record<string, bigint | boolean>>({});
  const [name, setName] = useState("Core team");
  const [empAddr, setEmpAddr] = useState("");
  const [salary, setSalary] = useState("");
  const [encrypting, setEncrypting] = useState(false);
  const [auditor, setAuditor] = useState("");
  const [tx, setTx] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!address || !publicClient) return;
    const ids = (await publicClient.readContract({ address: PAYROLL, abi: confidentialPayrollAbi, functionName: "payrollsOfEmployer", args: [address] })) as bigint[];
    const infos = await Promise.all(
      ids.map(async (id) => {
        const r = (await publicClient.readContract({ address: PAYROLL, abi: confidentialPayrollAbi, functionName: "getPayroll", args: [id] })) as readonly [Hex, Hex, Hex, string, bigint, bigint, number, bigint, Hex];
        return { id, employer: r[0], auditor: r[2], name: r[3], lastRunAt: Number(r[5]), runs: Number(r[6]), employeeCount: Number(r[7]), totalPaid: r[8] };
      }),
    );
    setPayrolls(infos);
    if (infos.length && sel === null) setSel(infos[infos.length - 1].id);
  }, [address, publicClient, sel]);

  const loadEmps = useCallback(async () => {
    if (!publicClient || sel === null) return;
    const list = (await publicClient.readContract({ address: PAYROLL, abi: confidentialPayrollAbi, functionName: "getEmployees", args: [sel] })) as Hex[];
    const rows = await Promise.all(
      list.map(async (a) => {
        const r = (await publicClient.readContract({ address: PAYROLL, abi: confidentialPayrollAbi, functionName: "getEmployee", args: [sel, a] })) as readonly [boolean, bigint, Hex, Hex, Hex];
        return { address: a, active: r[0], salary: r[2], totalPaid: r[3], lastPayment: r[4] };
      }),
    );
    setEmps(rows);
  }, [publicClient, sel]);

  useEffect(() => void load().catch((e) => setErr(errMsg(e))), [load]);
  useEffect(() => void loadEmps().catch((e) => setErr(errMsg(e))), [loadEmps]);

  const run = async (fn: () => Promise<void>) => {
    setErr(null);
    try {
      await fn();
    } catch (e) {
      setErr(errMsg(e));
    }
  };

  const current = payrolls.find((p) => p.id === sel);

  return (
    <div className="grid gap-8 lg:grid-cols-[1.35fr_1fr]">
      <div className="space-y-6">
        <section className="panel p-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-[220px] flex-1">
              <Field label="New payroll">
                <input className="field" value={name} onChange={(e) => setName(e.target.value)} />
              </Field>
            </div>
            <button className="btn" disabled={!!pending || !name.trim()} onClick={() => run(async () => {
              setTx(await send("Create payroll", { address: PAYROLL, abi: confidentialPayrollAbi, functionName: "createPayroll", args: [name.trim(), addresses.VeilUSD] }));
              setSel(null);
              await load();
            })}>
              {pending === "Create payroll" ? "Creating…" : "Create"}
            </button>
          </div>
          {payrolls.length > 0 && (
            <div className="mt-4 flex flex-wrap gap-1">
              {payrolls.map((p) => (
                <button key={String(p.id)} onClick={() => { setSel(p.id); setClear({}); }} className={clsx("btn btn-sm", sel === p.id && "btn-on")}>
                  #{String(p.id)} {p.name}
                </button>
              ))}
            </div>
          )}
        </section>

        {current && (
          <>
            <section className="panel">
              <header className="flex flex-wrap items-center justify-between gap-2 border-b border-rule px-4 py-2.5">
                <span className="label">#{String(current.id)} · {current.name} · {current.runs} runs</span>
                <div className="flex gap-2">
                  <button className="btn btn-sm" disabled={!!pending || emps.length === 0} onClick={() => run(async () => {
                    const s = await sdk();
                    const items = emps.flatMap((e) => [e.salary, e.lastPayment, e.totalPaid]).concat(current.totalPaid).map((h) => ({ handle: h, contract: PAYROLL }));
                    setClear(await userDecrypt(s, items));
                  })}>Decrypt all</button>
                  <button className="btn btn-sm btn-primary" disabled={!!pending || emps.length === 0} onClick={() => run(async () => {
                    setTx(await send("Run payroll", { address: PAYROLL, abi: confidentialPayrollAbi, functionName: "runPayroll", args: [current.id] }));
                    setClear({});
                    await Promise.all([load(), loadEmps()]);
                  })}>{pending === "Run payroll" ? "Paying…" : "Run payroll"}</button>
                </div>
              </header>
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-b border-rule text-left">
                    {["Employee", "Salary / run", "Last payment", "Total paid"].map((h) => <th key={h} className="label px-4 py-2 font-medium">{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {emps.length === 0 && <tr><td colSpan={4} className="px-4 py-6 text-center text-ink-3">No employees yet.</td></tr>}
                  {emps.map((e) => (
                    <tr key={e.address} className="border-b border-rule last:border-b-0">
                      <td className="mono px-4 py-2">{short(e.address, 5)}</td>
                      <td className="px-4 py-2"><Cell h={e.salary} clear={clear} /></td>
                      <td className="px-4 py-2"><Cell h={e.lastPayment} clear={clear} /></td>
                      <td className="px-4 py-2"><Cell h={e.totalPaid} clear={clear} /></td>
                    </tr>
                  ))}
                </tbody>
                {emps.length > 0 && (
                  <tfoot><tr className="border-t border-rule-strong"><td className="label px-4 py-2" colSpan={3}>Payroll total paid</td><td className="px-4 py-2"><Cell h={current.totalPaid} clear={clear} /></td></tr></tfoot>
                )}
              </table>
            </section>

            <section className="panel grid gap-4 p-4 sm:grid-cols-[1.4fr_1fr_auto] sm:items-end">
              <Field label="Employee address"><input className="field mono text-[13px]" placeholder="0x…" value={empAddr} onChange={(e) => setEmpAddr(e.target.value)} /></Field>
              <Field label="Salary per run (cVUSD)" hint="Encrypted in your browser"><input className="field mono" inputMode="decimal" placeholder="2500" value={salary} onChange={(e) => setSalary(e.target.value)} /></Field>
              <button className="btn" disabled={!!pending || encrypting || !isAddress(empAddr) || !salary} onClick={() => run(async () => {
                setEncrypting(true);
                let enc: Awaited<ReturnType<typeof encryptU64>>;
                try {
                  const s = await sdk();
                  enc = await encryptU64(s, PAYROLL, address!, parse6(salary));
                } finally {
                  setEncrypting(false);
                }
                setTx(await send("Add employee", { address: PAYROLL, abi: confidentialPayrollAbi, functionName: "addEmployee", args: [current.id, empAddr as Hex, enc.handle, enc.proof] }));
                setEmpAddr(""); setSalary("");
                await Promise.all([load(), loadEmps()]);
              })}>{encrypting ? "Encrypting… ~20s" : pending === "Add employee" ? "Confirm in wallet…" : "Add"}</button>
            </section>

            <section className="panel grid gap-4 p-4 sm:grid-cols-[1fr_auto] sm:items-end">
              <Field label="Auditor (selective disclosure)" hint={current.auditor !== ZERO ? `Current: ${current.auditor}` : "Grants read access to every salary and total. Grants can't be revoked; rotate salaries to cut access."}>
                <input className="field mono text-[13px]" placeholder="0x… auditor" value={auditor} onChange={(e) => setAuditor(e.target.value)} />
              </Field>
              <button className="btn" disabled={!!pending || !isAddress(auditor)} onClick={() => run(async () => {
                setTx(await send("Set auditor", { address: PAYROLL, abi: confidentialPayrollAbi, functionName: "setAuditor", args: [current.id, auditor as Hex] }));
                await load();
              })}>Grant</button>
            </section>
          </>
        )}
        {err && <Notice tone="error">{err}</Notice>}
        {tx && !err && <div className="text-[13px]">Last tx <TxLink hash={tx} chainId={97} /></div>}
      </div>
      <aside className="space-y-4">
        <ConfidentialWallet spender={PAYROLL} spenderLabel="Payroll contract" />
        <ExposureLedger rows={[
          { field: "Salary amounts", visibility: "encrypted", who: "Employer, that employee, and the auditor if set" },
          { field: "Payments per run", visibility: "encrypted", who: "Same as above. Transfer events carry ciphertext handles only" },
          { field: "Payroll total", visibility: "encrypted", who: "Employer and auditor" },
          { field: "Employee addresses", visibility: "public", who: "Anyone. Payroll membership is onchain" },
          { field: "Run times and headcount", visibility: "public", who: "Anyone" },
          { field: "Under-funded runs", visibility: "hidden", who: "A short transfer pays 0 instead of reverting. Employees can check by decrypting their last payment" },
        ]} />
      </aside>
    </div>
  );
}

function Employee() {
  const { address, publicClient, sdk, pending } = useZama();
  const [rows, setRows] = useState<{ id: bigint; name: string; employer: Hex; e: Emp }[]>([]);
  const [clear, setClear] = useState<Record<string, bigint | boolean>>({});
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!address || !publicClient) return;
    (async () => {
      const ids = (await publicClient.readContract({ address: PAYROLL, abi: confidentialPayrollAbi, functionName: "payrollsOfEmployee", args: [address] })) as bigint[];
      const out = await Promise.all(ids.map(async (id) => {
        const p = (await publicClient.readContract({ address: PAYROLL, abi: confidentialPayrollAbi, functionName: "getPayroll", args: [id] })) as readonly [Hex, Hex, Hex, string, bigint, bigint, number, bigint, Hex];
        const r = (await publicClient.readContract({ address: PAYROLL, abi: confidentialPayrollAbi, functionName: "getEmployee", args: [id, address] })) as readonly [boolean, bigint, Hex, Hex, Hex];
        return { id, name: p[3], employer: p[0], e: { address, active: r[0], salary: r[2], totalPaid: r[3], lastPayment: r[4] } };
      }));
      setRows(out);
    })().catch((e) => setErr(errMsg(e)));
  }, [address, publicClient]);

  return (
    <div className="grid gap-8 lg:grid-cols-[1.35fr_1fr]">
      <section className="panel">
        <header className="flex items-center justify-between border-b border-rule px-4 py-2.5">
          <span className="label">Payrolls that pay you</span>
          <button className="btn btn-sm" disabled={!!pending || rows.length === 0} onClick={async () => {
            setErr(null);
            try {
              const s = await sdk();
              setClear(await userDecrypt(s, rows.flatMap((r) => [r.e.salary, r.e.lastPayment, r.e.totalPaid]).map((h) => ({ handle: h, contract: PAYROLL }))));
            } catch (e) { setErr(errMsg(e)); }
          }}>Decrypt my pay</button>
        </header>
        {rows.length === 0 ? <p className="px-4 py-6 text-center text-ink-3">You aren&apos;t on any payroll yet. Share your address with an employer.</p> : (
          <table className="w-full text-[13px]">
            <thead><tr className="border-b border-rule text-left">{["Payroll", "Salary", "Last payment", "Total received"].map((h) => <th key={h} className="label px-4 py-2 font-medium">{h}</th>)}</tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={String(r.id)} className="border-b border-rule last:border-b-0">
                  <td className="px-4 py-2">#{String(r.id)} {r.name}<div className="mono text-[11px] text-ink-3">from {short(r.employer)}</div></td>
                  <td className="px-4 py-2"><Cell h={r.e.salary} clear={clear} /></td>
                  <td className="px-4 py-2"><Cell h={r.e.lastPayment} clear={clear} /></td>
                  <td className="px-4 py-2"><Cell h={r.e.totalPaid} clear={clear} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {err && <div className="border-t border-rule px-4 py-2.5 text-[13px] text-leak">{err}</div>}
      </section>
      <ConfidentialWallet />
    </div>
  );
}

function Cell({ h, clear }: { h: Hex; clear: Record<string, bigint | boolean> }) {
  if (!h || /^0x0*$/.test(h)) return <span className="text-ink-3">–</span>;
  const v = clear[h.toLowerCase()];
  return v === undefined ? <Redacted width={9} /> : <Redacted value={`${fmt6(v as bigint)}`} />;
}
