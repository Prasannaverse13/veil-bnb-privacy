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
const THRESHOLD = 500n * U;

describe('PrivateGate', () => {
  let token: any, gate: any;
  let creator: `0x${string}`, rich: `0x${string}`, poor: `0x${string}`, keeper: `0x${string}`;
  let gateId: bigint;

  const balance = async (who: `0x${string}`) =>
    fhevm.helpers.decryptUint64({
      euint64: await token.read.confidentialBalanceOf([who]),
      contractAddress: token.address,
      userAddress: who,
      options: await permit(),
    });

  async function check(who: `0x${string}`) {
    await token.write.setOperator([gate.address, (await networkHelpers.time.latest()) + 600], { account: who });
    await gate.write.checkEligibility([gateId], { account: who });
    const handle = await gate.read.pendingCheckOf([gateId, who]);
    const { clearValue, checkSignaturesArgs } = await fhevm.helpers.decryptPublicBoolWithSignatures({ ebool: handle });
    // the user can also privately decrypt their own result
    assert.equal(await fhevm.helpers.decryptBool({ ebool: handle, contractAddress: gate.address, userAddress: who, options: await permit() }), clearValue);
    await gate.write.finalize([gateId, who, clearValue, checkSignaturesArgs.decryptionProof], { account: keeper });
    return { clearValue, proof: checkSignaturesArgs.decryptionProof as `0x${string}` };
  }

  beforeEach(async () => {
    const wallets = await viem.getWalletClients();
    [creator, rich, poor, keeper] = wallets.slice(0, 4).map((w) => w.account.address);
    token = await viem.deployContract('VeilUSD', [creator]);
    gate = await viem.deployContract('PrivateGate', []);
    await gate.write.createGate(['Whales', token.address, THRESHOLD], { account: creator });
    gateId = await gate.read.gateCount();
    await token.write.faucet({ account: rich }); // 1000e6
    await token.write.mint([poor, 100n * U], { account: creator });
  });

  it('balance >= threshold -> finalize(true), isEligible, balance unchanged', async () => {
    const { clearValue, proof } = await check(rich);
    assert.equal(clearValue, true);
    assert.equal(await gate.read.isEligible([gateId, rich]), true);
    assert.equal((await gate.read.getGate([gateId])).memberCount, 1);
    assert.equal(await balance(rich), 1000n * U);
    // pending check consumed: replaying the proof reverts
    await viem.assertions.revertWithCustomError(
      gate.write.finalize([gateId, rich, true, proof], { account: keeper }),
      gate,
      'NoPendingCheck',
    );
  });

  it('balance < threshold -> finalize(false), not eligible, balance unchanged', async () => {
    const { clearValue } = await check(poor);
    assert.equal(clearValue, false);
    assert.equal(await gate.read.isEligible([gateId, poor]), false);
    assert.equal((await gate.read.getGate([gateId])).memberCount, 0);
    assert.equal(await balance(poor), 100n * U);
  });

  it('exactly-threshold balance is eligible', async () => {
    await token.write.mint([keeper, THRESHOLD], { account: creator });
    const { clearValue } = await check(keeper);
    assert.equal(clearValue, true);
    assert.equal(await balance(keeper), THRESHOLD);
  });

  it('finalize with a forged result is rejected', async () => {
    await token.write.setOperator([gate.address, (await networkHelpers.time.latest()) + 600], { account: poor });
    await gate.write.checkEligibility([gateId], { account: poor });
    const handle = await gate.read.pendingCheckOf([gateId, poor]);
    const { checkSignaturesArgs } = await fhevm.helpers.decryptPublicBoolWithSignatures({ ebool: handle });
    await assert.rejects(gate.write.finalize([gateId, poor, true, checkSignaturesArgs.decryptionProof]));
    assert.equal(await gate.read.isEligible([gateId, poor]), false);
  });

  it('checkEligibility without operator approval reverts NotOperator', async () => {
    await viem.assertions.revertWithCustomError(
      gate.write.checkEligibility([gateId], { account: rich }),
      gate,
      'NotOperator',
    );
  });

  it('member drops out when re-check fails', async () => {
    await check(rich);
    // move most of the balance away, then re-check
    const enc = await fhevm.helpers.encryptUint64({ value: 900n * U, contractAddress: token.address, userAddress: rich });
    await token.write.confidentialTransfer([poor, enc.externalEuint64, enc.inputProof], { account: rich });
    const { clearValue } = await check(rich);
    assert.equal(clearValue, false);
    assert.equal(await gate.read.isEligible([gateId, rich]), false);
    assert.equal((await gate.read.getGate([gateId])).memberCount, 0);
  });
});
