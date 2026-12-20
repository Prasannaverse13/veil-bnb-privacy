import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { network } from 'hardhat';

const { viem, fhevm, networkHelpers } = await network.connect();

// User-decrypt permits default to wall-clock start time, which can be ahead of the last mined
// block and trips KMSVerifier 'StartTimestampInFuture'. Anchor the permit on chain time instead.
// The SDK additionally rejects a start time ahead of the wall clock, so use min(chain, wall clock).
const permit = async () => ({
  validity: {
    startTimestamp: Math.min(await networkHelpers.time.latest(), Math.floor(Date.now() / 1000)),
    durationDays: 30,
  },
});

const U = 10n ** 6n;
const SAL_A = 300n * U;
const SAL_B = 450n * U;

describe('ConfidentialPayroll', () => {
  let token: any, payroll: any;
  let employer: `0x${string}`, empA: `0x${string}`, empB: `0x${string}`, auditor: `0x${string}`, outsider: `0x${string}`;
  let payrollId: bigint;

  const dec = async (h: `0x${string}`, contractAddress: `0x${string}`, userAddress: `0x${string}`) =>
    fhevm.helpers.decryptUint64({ euint64: h, contractAddress, userAddress, options: await permit() });

  async function addEmployee(who: `0x${string}`, salary: bigint) {
    const enc = await fhevm.helpers.encryptUint64({ value: salary, contractAddress: payroll.address, userAddress: employer });
    await payroll.write.addEmployee([payrollId, who, enc.externalEuint64, enc.inputProof], { account: employer });
  }

  async function approveOperator() {
    const until = BigInt(await networkHelpers.time.latest()) + 3600n;
    await token.write.setOperator([payroll.address, Number(until)], { account: employer });
  }

  beforeEach(async () => {
    const [e, a, b, au, o] = await viem.getWalletClients();
    [employer, empA, empB, auditor, outsider] = [e, a, b, au, o].map((w) => w.account.address);
    token = await viem.deployContract('VeilUSD', [employer]);
    payroll = await viem.deployContract('ConfidentialPayroll', []);
    await payroll.write.createPayroll(['Acme', token.address], { account: employer });
    payrollId = await payroll.read.payrollCount();
    await addEmployee(empA, SAL_A);
    await addEmployee(empB, SAL_B);
  });

  it('runPayroll pays both employees; each decrypts own salary + lastPayment', async () => {
    await token.write.faucet({ account: employer }); // 1000e6 >= 750e6
    await approveOperator();
    await payroll.write.runPayroll([payrollId], { account: employer });

    for (const [who, sal] of [
      [empA, SAL_A],
      [empB, SAL_B],
    ] as const) {
      const [active, , salary, totalPaid, lastPayment] = await payroll.read.getEmployee([payrollId, who]);
      assert.equal(active, true);
      assert.equal(await dec(salary, payroll.address, who), sal);
      assert.equal(await dec(lastPayment, payroll.address, who), sal);
      assert.equal(await dec(totalPaid, payroll.address, who), sal);
      const bal = await token.read.confidentialBalanceOf([who]);
      assert.equal(await dec(bal, token.address, who), sal);
    }
    // employer sees payroll total and remaining balance
    const p = await payroll.read.getPayroll([payrollId]);
    assert.equal(await dec(p[8], payroll.address, employer), SAL_A + SAL_B);
    const eb = await token.read.confidentialBalanceOf([employer]);
    assert.equal(await dec(eb, token.address, employer), 1000n * U - SAL_A - SAL_B);
    assert.equal(p[6], 1); // runs
  });

  it("employee A cannot decrypt employee B's salary; outsider cannot either", async () => {
    const salB = await payroll.read.salaryOf([payrollId, empB]);
    await assert.rejects(dec(salB, payroll.address, empA));
    await assert.rejects(dec(salB, payroll.address, outsider));
    // sanity: B and employer can
    assert.equal(await dec(salB, payroll.address, empB), SAL_B);
    assert.equal(await dec(salB, payroll.address, employer), SAL_B);
  });

  it('auditor can decrypt salaries and totals only after setAuditor', async () => {
    await token.write.faucet({ account: employer });
    await approveOperator();
    await payroll.write.runPayroll([payrollId], { account: employer });

    const salA = await payroll.read.salaryOf([payrollId, empA]);
    await assert.rejects(dec(salA, payroll.address, auditor));

    await payroll.write.setAuditor([payrollId, auditor], { account: employer });
    assert.equal(await dec(salA, payroll.address, auditor), SAL_A);
    const [, , salB, totalB, lastB] = await payroll.read.getEmployee([payrollId, empB]);
    assert.equal(await dec(salB, payroll.address, auditor), SAL_B);
    assert.equal(await dec(totalB, payroll.address, auditor), SAL_B);
    assert.equal(await dec(lastB, payroll.address, auditor), SAL_B);
    const p = await payroll.read.getPayroll([payrollId]);
    assert.equal(await dec(p[8], payroll.address, auditor), SAL_A + SAL_B);

    // handles produced by a later run are also granted to the auditor (top up: 250e6 left < 750e6)
    await token.write.mint([employer, 1000n * U], { account: employer });
    await approveOperator();
    await payroll.write.runPayroll([payrollId], { account: employer });
    const [, , , totalA2, lastA2] = await payroll.read.getEmployee([payrollId, empA]);
    assert.equal(await dec(totalA2, payroll.address, auditor), 2n * SAL_A);
    assert.equal(await dec(lastA2, payroll.address, auditor), SAL_A);
  });

  it('under-funded employer: first employee paid, later employee gets 0, no revert', async () => {
    // fund only 400e6: enough for A (300) but not B (450) afterwards
    await token.write.mint([employer, 400n * U], { account: employer });
    await approveOperator();
    await payroll.write.runPayroll([payrollId], { account: employer });

    const [, , , , lastA] = await payroll.read.getEmployee([payrollId, empA]);
    const [, , , totalB, lastB] = await payroll.read.getEmployee([payrollId, empB]);
    assert.equal(await dec(lastA, payroll.address, empA), SAL_A);
    assert.equal(await dec(lastB, payroll.address, empB), 0n);
    assert.equal(await dec(totalB, payroll.address, empB), 0n);
    const p = await payroll.read.getPayroll([payrollId]);
    assert.equal(await dec(p[8], payroll.address, employer), SAL_A);
  });

  it('runPayroll without operator approval reverts NotOperator; non-employer reverts NotEmployer', async () => {
    await viem.assertions.revertWithCustomError(
      payroll.write.runPayroll([payrollId], { account: employer }),
      payroll,
      'NotOperator',
    );
    await viem.assertions.revertWithCustomError(
      payroll.write.runPayroll([payrollId], { account: outsider }),
      payroll,
      'NotEmployer',
    );
  });
});
