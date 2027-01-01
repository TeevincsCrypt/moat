import { type Address, type Hex, type PublicClient } from 'viem';
/** Moat on X Layer mainnet (chain 196). Nobody can change this contract. */
export declare const MOAT: Address;
export declare const MOAT_SITE = "https://moattrade.vercel.app";
export declare const moatAbi: readonly [{
    readonly name: "vaultOf";
    readonly type: 'function';
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly type: "address";
        readonly name: "wallet";
    }];
    readonly outputs: readonly [{
        readonly type: "address";
    }];
}, {
    readonly name: "keyOf";
    readonly type: 'function';
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly type: "address";
        readonly name: "wallet";
    }];
    readonly outputs: readonly [{
        readonly type: "bytes32";
    }];
}, {
    readonly name: "isAuthorized";
    readonly type: 'function';
    readonly stateMutability: "view";
    readonly inputs: readonly [{
        readonly type: "address";
        readonly name: "wallet";
    }, {
        readonly type: "address";
        readonly name: "app";
    }, {
        readonly type: "bytes32";
        readonly name: "digest";
    }, {
        readonly type: "bytes";
        readonly name: "pk";
    }, {
        readonly type: "bytes";
        readonly name: "sig";
    }];
    readonly outputs: readonly [{
        readonly type: "bool";
    }];
}];
type Reader = Pick<PublicClient, 'readContract'>;
export type Approval = {
    wallet: Address;
    app: Address;
    message: string;
    publicKey: Hex;
    signature: Hex;
};
/** The hash of the post-quantum key that `wallet` trusts now, or null if it has none. It changes when the owner replaces the key. */
export declare function keyOf(client: Reader, wallet: Address, moat?: Address): Promise<Hex | null>;
export declare const digestOf: (message: string) => Hex;
/** What the vault key really signs. It names the app, so no other app can use it, and it can never pass for an instruction to the vault. */
export declare const appDigest: (wallet: Address, app: Address, digest: Hex, moat?: Address, chainId?: bigint) => Hex;
/**
 * Did this wallet's vault key approve exactly this message for this app? X Layer checks the post-quantum signature.
 * Pass the wallet, app and message that YOU expect, never the ones that came back with the approval. Put something
 * that is used once in the message, and remember it, or an old approval could be shown to you again.
 */
export declare function isApproved(client: Reader, expected: {
    wallet: Address;
    app: Address;
    message: string;
}, proof: {
    publicKey: Hex;
    signature: Hex;
}, moat?: Address): Promise<boolean>;
/**
 * In a browser: opens Moat, where the owner reads the message, unlocks the vault key and approves. Call it straight
 * from a click, or the browser may stop the new window.
 */
export declare function requestApproval({ app, message, site, minutes }: {
    app: Address;
    message: string;
    site?: string;
    minutes?: number;
}): Promise<Approval>;
export {};
