# moat-key

Let your app on X Layer ask a question that a stolen wallet key can't answer: **did this wallet's post-quantum key approve this?**

Every wallet with a [Moat](https://moattrade.vercel.app) vault is linked to one ML-DSA-65 key. Your app can look that key up, ask its owner to approve a message, and have X Layer check the answer. An approval can't move anything in the vault.

It is not on npm. Copy this folder, run `npm install && npm run build`, or add it with `npm install ./packages/moat-key`.

```ts
import { createPublicClient, http } from 'viem';
import { isApproved, keyOf, requestApproval } from 'moat-key';

const client = createPublicClient({ transport: http('https://rpc.xlayer.tech') });
const app = '0xYourAppAddress'; // your contract, or any address you control

if (await keyOf(client, wallet)) {
  const message = `Example: change my payout address. Code ${crypto.randomUUID()}`;
  const proof = await requestApproval({ app, message }); // call this from a click
  const ok = await isApproved(client, { wallet, app, message }, proof);
}
```

From Solidity:

```solidity
interface IMoat {
    function keyOf(address wallet) external view returns (bytes32);
    function isAuthorized(address wallet, address app, bytes32 digest, bytes calldata pk, bytes calldata sig)
        external view returns (bool);
}

// 0x2E2c9E8859Cd75AE97377780EB381C00e84aaD8B on X Layer
require(MOAT.isAuthorized(wallet, address(this), digest, pk, sig), "not approved");
```

## Your side of the deal

- **Use each approval once.** Moat does not remember them. Put a one-time code and an expiry in the message, and check both on your server or in your contract.
- **Check the message you expect**, not the one that comes back.
- **Check again when it matters.** The owner can replace the key at any time.
- A wallet without a vault has no key, and `isApproved` is false for it.
- Moat is not audited.

`npm test` and `npm run example` read X Layer mainnet and send nothing.
