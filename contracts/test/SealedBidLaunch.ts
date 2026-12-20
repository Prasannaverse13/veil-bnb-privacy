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
const SUPPLY = 1_000_000_007n; // odd number so pro-rata division has remainders
const CAP = 400n * U;

enum Status {
  Active,
  SettleRequested,
  Settled,
  Failed,
}

describe('SealedBidLaunch', () => {
  let pay: any, launch: any;
  let creator: `0x${string}`, b1: `0x${string}`, b2: `0x${string}`, b3: `0x${string}`, keeper: `0x${string}`;

  const dec = async (h: `0x${string}`, contractAddress: `0x${string}`, userAddress: `0x${string}`) =>
    fhevm.helpers.decryptUint64({ euint64: h, contractAddress, userAddress, options: await permit() });
  const balance = async (tok: any, who: `0x${string}`) =>
    dec(await tok.read.confidentialBalanceOf([who]), tok.address, who);

  async function createSale(minRaise: bigint, cap: bigint) {
    const now = BigInt(await networkHelpers.time.latest());
    await launch.write.createSale(['Veil Launch', 'VLT', SUPPLY, pay.address, now, now + 3600n, minRaise, cap], {
      account: creator,
    });
    return (await launch.read.saleCount()) as bigint;
  }

  async function bid(saleId: bigint, who: `0x${string}`, amount: bigint) {
    const until = (await networkHelpers.time.latest()) + 7200;
    await pay.write.setOperator([launch.address, until], { account: who });
    const enc = await fhevm.helpers.encryptUint64({ value: amount, contractAddress: launch.address, userAddress: who });
    await launch.write.bid([saleId, enc.externalEuint64, enc.inputProof], { account: who });
  }

  async function endAndSettle(saleId: bigint) {
    await networkHelpers.time.increase(3601);
    await launch.write.requestSettle([saleId], { account: keeper });
    assert.equal(await launch.read.saleStatus([saleId]), Status.SettleRequested);
    const handle = await launch.read.totalRaisedHandle([saleId]);
    const { clearValue, checkSignaturesArgs } = await fhevm.helpers.decryptPublicUint64WithSignatures({ euint64: handle });
    await launch.write.settle([saleId, clearValue, checkSignaturesArgs.decryptionProof], { account: keeper });
    return { clearValue, proof: checkSignaturesArgs.decryptionProof as `0x${string}` };
  }

  beforeEach(async () => {
    const wallets = await viem.getWalletClients();
    [creator, b1, b2, b3, keeper] = wallets.slice(0, 5).map((w) => w.account.address);
    pay = await viem.deployContract('VeilUSD', [creator]);
    const deployer = await viem.deployContract('LaunchTokenDeployer', []);
    launch = await viem.deployContract('SealedBidLaunch', [deployer.address]);
    for (const b of [b1, b2, b3]) await pay.write.faucet({ account: b }); // 1000e6 each
  });

  it('successful sale: cap enforced, public-decryption settle, pro-rata claims, proceeds', async () => {
    const saleId = await createSale(500n * U, CAP);
    await bid(saleId, b1, 100n * U);
    await bid(saleId, b2, 250n * U);
    await bid(saleId, b3, 700n * U); // above cap -> only CAP pulled

    // bids are private to their owner
    assert.equal(await dec(await launch.read.bidOf([saleId, b3]), launch.address, b3), CAP);
    await assert.rejects(dec(await launch.read.bidOf([saleId, b3]), launch.address, b1));
    assert.equal(await balance(pay, b3), 1000n * U - CAP);

    // top-up beyond cap only pulls the remaining room (b2: 250 + 300 -> 400)
    await bid(saleId, b2, 300n * U);
    assert.equal(await dec(await launch.read.bidOf([saleId, b2]), launch.address, b2), CAP);
    assert.equal(await balance(pay, b2), 1000n * U - CAP);

    const sale0 = await launch.read.getSale([saleId]);
    assert.equal(sale0.bidderCount, 3);

    // cannot settle before end
    await viem.assertions.revertWithCustomError(launch.write.requestSettle([saleId]), launch, 'NotEnded');

    const { clearValue, proof } = await endAndSettle(saleId);
    const total = 100n * U + CAP + CAP;
    assert.equal(clearValue, total);
    assert.equal(await launch.read.saleStatus([saleId]), Status.Settled);
    assert.equal((await launch.read.getSale([saleId])).clearTotal, total);

    // replay of settle reverts (status moved on)
    await viem.assertions.revertWithCustomError(
      launch.write.settle([saleId, clearValue, proof], { account: keeper }),
      launch,
      'WrongStatus',
    );

    // claims
    const sale = await launch.read.getSale([saleId]);
    const lt = await viem.getContractAt('LaunchToken', sale.launchToken);
    const bids: Array<[`0x${string}`, bigint]> = [
      [b1, 100n * U],
      [b2, CAP],
      [b3, CAP],
    ];
    let minted = 0n;
    for (const [who, b] of bids) {
      await launch.write.claim([saleId], { account: who });
      const expected = (b * SUPPLY) / total;
      assert.equal(await dec(await launch.read.allocationOf([saleId, who]), launch.address, who), expected);
      assert.equal(await balance(lt, who), expected);
      minted += expected;
      await viem.assertions.revertWithCustomError(launch.write.claim([saleId], { account: who }), launch, 'AlreadyClaimed');
    }
    assert.ok(minted <= SUPPLY);
    await viem.assertions.revertWithCustomError(launch.write.claim([saleId], { account: keeper }), launch, 'NoBid');
    await viem.assertions.revertWithCustomError(launch.write.refund([saleId], { account: b1 }), launch, 'WrongStatus');

    // proceeds
    await viem.assertions.revertWithCustomError(
      launch.write.withdrawProceeds([saleId], { account: b1 }),
      launch,
      'NotCreator',
    );
    await launch.write.withdrawProceeds([saleId], { account: creator });
    assert.equal(await balance(pay, creator), total);
    await viem.assertions.revertWithCustomError(
      launch.write.withdrawProceeds([saleId], { account: creator }),
      launch,
      'AlreadyWithdrawn',
    );
  });

  it('settle with a wrong cleartext is rejected by the KMS signature check', async () => {
    const saleId = await createSale(1n, 0n);
    await bid(saleId, b1, 10n * U);
    await networkHelpers.time.increase(3601);
    await launch.write.requestSettle([saleId]);
    const handle = await launch.read.totalRaisedHandle([saleId]);
    const { clearValue, checkSignaturesArgs } = await fhevm.helpers.decryptPublicUint64WithSignatures({ euint64: handle });
    await assert.rejects(launch.write.settle([saleId, clearValue + 1n, checkSignaturesArgs.decryptionProof]));
    assert.equal(await launch.read.saleStatus([saleId]), Status.SettleRequested);
    await launch.write.settle([saleId, clearValue, checkSignaturesArgs.decryptionProof]);
    assert.equal(await launch.read.saleStatus([saleId]), Status.Settled);
  });

  it('failed sale (below minRaise): refund returns the bid', async () => {
    const saleId = await createSale(2_000n * U, 0n);
    await bid(saleId, b1, 100n * U);
    await bid(saleId, b2, 50n * U);
    assert.equal(await balance(pay, b1), 900n * U);

    const { clearValue } = await endAndSettle(saleId);
    assert.equal(clearValue, 150n * U);
    assert.equal(await launch.read.saleStatus([saleId]), Status.Failed);

    await viem.assertions.revertWithCustomError(launch.write.claim([saleId], { account: b1 }), launch, 'WrongStatus');
    await viem.assertions.revertWithCustomError(
      launch.write.withdrawProceeds([saleId], { account: creator }),
      launch,
      'WrongStatus',
    );

    await launch.write.refund([saleId], { account: b1 });
    await launch.write.refund([saleId], { account: b2 });
    assert.equal(await balance(pay, b1), 1000n * U);
    assert.equal(await balance(pay, b2), 1000n * U);
    await viem.assertions.revertWithCustomError(launch.write.refund([saleId], { account: b1 }), launch, 'AlreadyClaimed');
    await viem.assertions.revertWithCustomError(launch.write.refund([saleId], { account: b3 }), launch, 'NoBid');
  });

  it('sale with no bids fails immediately on requestSettle', async () => {
    const saleId = await createSale(1n, 0n);
    await networkHelpers.time.increase(3601);
    await launch.write.requestSettle([saleId]);
    assert.equal(await launch.read.saleStatus([saleId]), Status.Failed);
  });

  it('bid guards: NotOperator, Ended', async () => {
    const saleId = await createSale(1n, 0n);
    const enc = await fhevm.helpers.encryptUint64({ value: 1n, contractAddress: launch.address, userAddress: b1 });
    await viem.assertions.revertWithCustomError(
      launch.write.bid([saleId, enc.externalEuint64, enc.inputProof], { account: b1 }),
      launch,
      'NotOperator',
    );
    await networkHelpers.time.increase(3601);
    await pay.write.setOperator([launch.address, (await networkHelpers.time.latest()) + 3600], { account: b1 });
    await viem.assertions.revertWithCustomError(
      launch.write.bid([saleId, enc.externalEuint64, enc.inputProof], { account: b1 }),
      launch,
      'Ended',
    );
  });
});
