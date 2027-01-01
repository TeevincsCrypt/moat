// Which post-quantum key does a wallet trust? Reads X Layer mainnet and sends nothing.
// Usage: npm run build && node example.mjs [wallet]
import { createPublicClient, http } from 'viem';
import { keyOf } from './dist/index.js';

const wallet = process.argv[2] ?? '0x1041942AF3baA55FaD9DF679cbCE1D0944C716c1';
const client = createPublicClient({ transport: http('https://rpc.xlayer.tech') });
const key = await keyOf(client, wallet);
console.log(key ? `${wallet} trusts the post-quantum key ${key}` : `${wallet} has no Moat key`);
