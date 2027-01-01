# Moat

**Trade fast with one key; withdraw only with another.**

Trading bots hold a key that can move your whole wallet, so one leaked key loses everything. Moat gives you a vault on X Layer with two keys:

| Key | What it is | What it can do |
|---|---|---|
| Trading key | An ordinary key | Swap OKB for tokens and back, within a per-trade and a daily limit. It cannot withdraw. |
| Vault key | A post-quantum ML-DSA-65 key | Withdraw, change limits, change keys, trade above the limits. X Layer's built-in verifier checks its signature. |

The wallet that opens the vault can freeze trading in an emergency. It cannot withdraw.

**Status:** live on X Layer mainnet since December 31, 2026, at [moattrade.vercel.app](https://moattrade.vercel.app). Tested, including against live mainnet state. **Not audited.**

| Contract | Address |
|---|---|
| VaultFactory | [`0x2E2c9E8859Cd75AE97377780EB381C00e84aaD8B`](https://www.oklink.com/x-layer/address/0x2E2c9E8859Cd75AE97377780EB381C00e84aaD8B) |
| Vault code, shared by every vault | [`0xb9e4341480B2b8F4795f400EFcE19f1bC8733270`](https://www.oklink.com/x-layer/address/0xb9e4341480B2b8F4795f400EFcE19f1bC8733270) |

Launch transaction: [`0xd22b050f…19fdaa`](https://www.oklink.com/x-layer/tx/0xd22b050fd5e49839b71cde83716d5a8af2dae1671e6747268070b82eb719fdaa).

The source of both is verified on Sourcify, as an exact match: [VaultFactory](https://repo.sourcify.dev/196/0x2E2c9E8859Cd75AE97377780EB381C00e84aaD8B), [Vault](https://repo.sourcify.dev/196/0xb9e4341480B2b8F4795f400EFcE19f1bC8733270).

To check that the deployed code is this code: `npm run build && node tools/check-deployed.mjs 0x2E2c9E8859Cd75AE97377780EB381C00e84aaD8B`.

## Check it yourself

Needs Node 20.19 or later.

```sh
git clone --recurse-submodules https://github.com/teevincscrypt/moat && cd moat
npm ci
npm test            # unit, hostile-token and fuzz tests
npm run rehearse    # a full vault life on live X Layer mainnet, in one free eth_call
```

`npm run rehearse` deploys and spends nothing. It runs the real contracts against real pools, with fresh ML-DSA-65 keys and signatures from [OKX's SDK](https://github.com/okx/xlayer-sdk), checked by the real verifier at `0x786c617965720000000000000000000000000100`. If a listed token has lost its pool, find others with `node tools/find-tokens.mjs` and pass their addresses: `npm run rehearse -- 0x…`.

Forge and the Solidity compiler come from npm. To use a native compiler, set `FOUNDRY_SOLC=0.8.28`.

## The app

A static Next.js site in `app/`, with no Moat server. Both keys are made in the browser. The vault key comes from 24 words and is stored only encrypted with a password (PBKDF2, AES-GCM). The trading key is stored readable, so trades need no pop-up. The page's security policy lets it talk only to its own site and X Layer's RPC.

```sh
cd app && npm install && npm run dev      # landing page and the theft demo work without a deployed contract
```

**Trade** (`/trade/`) is a terminal: tokens trending on X Layer, a candle chart, recent trades and the order panel. Charts and lists come from [GeckoTerminal](https://www.geckoterminal.com/x-layer/pools)'s public service and are only for looking at. The amount a trade pays, and the least it will accept, always come from a fresh quote run on X Layer. If GeckoTerminal is down, trading still works. It can see which tokens a visitor looks at, but the page never sends it a key or a vault address. The chart is drawn by [Lightweight Charts](https://github.com/tradingview/lightweight-charts), which is built into the site, so no outside script runs on the page that holds the trading key. The list leaves out tokens that a vault cannot trade: pools without OKB, other exchanges, and one launchpad whose new pools refuse vaults.

`node tools/e2e-terminal.mjs` opens the built terminal with real market data and real quotes. It sends nothing.

**Try to steal it** (`/steal/`) makes the visitor the thief. They rob an ordinary wallet first, then plan their own theft of a vault: where to send the money and who signs, trades of any size, new limits, a few tricks, or any call they write themselves. The vault remembers what they did. Each result lists the checks in the order the contract makes them and shows which one stopped the theft. Then they withdraw as the owner, with the vault key. All of this is a free `eth_call` that runs the real contract code on live X Layer state, with X Layer's own signature check. It is a simulation, and the page says so.

The last step is real and optional: the visitor's own wallet sends a withdrawal signed with a made-up vault key to a real vault, and the refused transaction gets a public link. On the live site it aims at the team's own vault, [`0x933c46B8883bc37e4f44E352bA4E9626C5bF28D8`](https://www.oklink.com/x-layer/address/0x933c46B8883bc37e4f44E352bA4E9626C5bF28D8), set in `NEXT_PUBLIC_DEMO_VAULT`. Without that setting it aims at the visitor's own vault. `node tools/e2e-steal.mjs` plays the whole simulation.

To try the whole app with play money, run a private copy of X Layer. The browser tests need [Playwright](https://playwright.dev) with Chromium.

```sh
npm run local:chain    # terminal 1: the copy, on port 8545
npm run local:setup    # terminal 2: deploys Moat there and points the app at it
cd app && npm run dev  # terminal 2
npm run local:check    # terminal 3: signing checks, then a browser walkthrough of every main flow
npm run site:check     # builds the site and tries every attack against real X Layer
```

The local copy has no ML-DSA verifier and accepts any signature. The real one is covered by `npm run rehearse`, `npm run site:check` and the signing checks. After changing a contract, run `npm run build && tools/forge.sh build contracts/rehearsal && node tools/export-app.mjs`.

## Launching

`/launch/` on the site deploys the contracts from a connected browser wallet, so no private key leaves the wallet. It asks for the address that receives the trade fee, which can never be changed. `npm run deploy` does the same from the command line. `tools/e2e-launch.mjs` rehearses the page on the local copy and checks that the deployed code matches the build.

## How it works

- `contracts/src/VaultFactory.sol` links a wallet to a post-quantum key and opens its vault, in one transaction from that wallet. Other apps can call `keyOf(wallet)` and `isAuthorized(...)`. `packages/moat-key` wraps them for web apps, with a [docs page](https://moattrade.vercel.app/docs/) that has a working example.
- `contracts/src/Vault.sol` is the vault: limits, swaps through Uniswap v2, v3 and v4, withdrawals, key changes and recovery.
- `contracts/src/PQ.sol` calls X Layer's verifier. An empty answer counts as invalid.

There is no owner, no upgrade path and no pause. The contract takes 0.25% of each trade, in OKB.

**How the limits count.** Buying counts by the OKB offered. Selling something bought in the same 24-hour window is free, because it already counted. Selling anything older counts by what it cost.

**Recovery.** An optional backup key can take over after a two-day wait. Any use of the vault key during the wait stops it.

## Risks, plainly

- **A stolen trading key can still make bad trades on purpose.** The daily limit caps the loss in one window, measured by what the vault paid. Unrealised profit is not covered, and two full windows can fall close together.
- The withdrawal permission is post-quantum. The trading key, X Layer itself and the tokens are not.
- Each wallet address can open one vault, ever.
- Lose the vault key without a backup key, and what is in the vault cannot be recovered by anyone.
- Someone who already holds your old wallet key could open that wallet's vault first. Start from a wallet you trust.
- Someone who holds the opening wallet can keep freezing trading. They cannot withdraw, and freezing never blocks your withdrawals.
- Someone who steals the backup key can take over after two days if you do not notice. Using the vault key stops them; replacing the backup ends it.
- "Verified" means a token's address is the one its issuer publishes. Only Circle's USDC has it today. A token without a label has not been checked, and "New, high risk" only means its first pool is under two days old.
- **Tokens you move in yourself** can only leave with the vault key. The trading key cannot sell them. The app tries each one in a free simulation first and refuses tokens that could not come out again, but a token's maker can change its rules later.
- **The key check** (`/check/`) covers X Layer only. "Not on X Layer yet" does not mean the key is hidden on other chains. No quantum computer can use a public key today.
- Some tokens cannot be sold back. The vault cannot fix that.
- The contracts are not audited.

## Licences

Moat is MIT. `vendor/xlayer-pqc` is an unmodified copy of `pqc/js` from [okx/xlayer-sdk](https://github.com/okx/xlayer-sdk) at commit `3116195`, licensed MIT or Apache-2.0 by OKX, without its lockfile.
