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

const FAUCET = 1_000n * 10n ** 6n;
const DAY = 24 * 60 * 60;

describe('VeilUSD', () => {
  let token: Awaited<ReturnType<typeof deploy>>;
  let owner: `0x${string}`, alice: `0x${string}`, bob: `0x${string}`;

  async function deploy() {
    const [o] = await viem.getWalletClients();
    return viem.deployContract('VeilUSD', [o.account.address]);
  }

  async function balanceOf(who: `0x${string}`) {
    const h = await token.read.confidentialBalanceOf([who]);
    return fhevm.helpers.decryptUint64({ euint64: h, contractAddress: token.address, userAddress: who, options: await permit() });
  }

  beforeEach(async () => {
    const [o, a, b] = await viem.getWalletClients();
    owner = o.account.address;
    alice = a.account.address;
    bob = b.account.address;
    token = await deploy();
  });

  it('faucet mints 1000e6 decryptable by the caller', async () => {
    await token.write.faucet({ account: alice });
    assert.equal(await balanceOf(alice), FAUCET);
    assert.ok((await token.read.nextFaucetAt([alice])) > 0n);
  });

  it('second faucet call within 24h reverts FaucetCooldown; works again after time travel', async () => {
    await token.write.faucet({ account: alice });
    await viem.assertions.revertWithCustomError(token.write.faucet({ account: alice }), token, 'FaucetCooldown');

    await networkHelpers.time.increase(DAY - 10);
    await viem.assertions.revertWithCustomError(token.write.faucet({ account: alice }), token, 'FaucetCooldown');

    await networkHelpers.time.increase(20);
    await token.write.faucet({ account: alice });
    assert.equal(await balanceOf(alice), 2n * FAUCET);
  });

  it('confidentialTransfer moves balance', async () => {
    await token.write.faucet({ account: alice });
    const amt = 250n * 10n ** 6n;
    const enc = await fhevm.helpers.encryptUint64({ value: amt, contractAddress: token.address, userAddress: alice });
    await token.write.confidentialTransfer([bob, enc.externalEuint64, enc.inputProof], { account: alice });
    assert.equal(await balanceOf(alice), FAUCET - amt);
    assert.equal(await balanceOf(bob), amt);
  });

  it('owner mint works, non-owner mint reverts', async () => {
    await token.write.mint([bob, 42n], { account: owner });
    assert.equal(await balanceOf(bob), 42n);
    await viem.assertions.revertWithCustomError(
      token.write.mint([bob, 1n], { account: alice }),
      token,
      'OwnableUnauthorizedAccount',
    );
  });
});
