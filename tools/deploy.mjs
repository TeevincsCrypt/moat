// Deploys VaultFactory (and with it the Vault code) to X Layer mainnet.
//   FEE_TO=0x… npm run deploy                              practice: checks and prices everything, sends nothing
//   node --env-file=.env tools/deploy.mjs --send           really deploys
import { readFileSync } from 'node:fs';
import { createWalletClient, encodeDeployData, formatEther, getAddress, http, isAddress, zeroAddress } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { A, client, xlayer } from './xlayer.mjs';

const FEE_BPS = 25n;
const { DEPLOYER_KEY, FEE_TO } = process.env;
const send = process.argv.includes('--send');
if (!FEE_TO || !isAddress(FEE_TO) || getAddress(FEE_TO) === zeroAddress) throw new Error('Set FEE_TO to the address that receives trade fees. It can never be changed.');
if (send && !DEPLOYER_KEY) throw new Error('Set DEPLOYER_KEY in .env.');

const { abi, bytecode } = JSON.parse(readFileSync(new URL('../out/VaultFactory.sol/VaultFactory.json', import.meta.url)));
const args = [A.WOKB, A.V2, A.V3, A.V4, getAddress(FEE_TO), FEE_BPS];
const data = encodeDeployData({ abi, bytecode: bytecode.object, args });

if ((await client.getChainId()) !== 196) throw new Error('Not X Layer mainnet.');
for (const name of ['WOKB', 'V2', 'V3', 'V4']) if (!(await client.getCode({ address: A[name] }))) throw new Error(`${name} has no code.`);

const account = DEPLOYER_KEY ? privateKeyToAccount(DEPLOYER_KEY) : undefined;
const gas = await client.estimateGas({ account: account ?? FEE_TO, data });
const price = await client.getGasPrice();
console.log(`Trade fee ${Number(FEE_BPS) / 100}% to ${args[4]} (permanent)\nGas ${gas}, about ${formatEther(gas * price)} OKB`);
if (account) console.log(`From ${account.address}, holding ${formatEther(await client.getBalance({ address: account.address }))} OKB`);
if (!send) { console.log('Practice run: nothing was sent.'); process.exit(0); }

const wallet = createWalletClient({ account, chain: xlayer, transport: http() });
const hash = await wallet.sendTransaction({ data });
console.log(`Sent https://www.oklink.com/x-layer/tx/${hash}`);
const receipt = await client.waitForTransactionReceipt({ hash });
if (receipt.status !== 'success') throw new Error('The deployment failed.');
const vault = await client.readContract({ address: receipt.contractAddress, abi, functionName: 'implementation' });
console.log(`VaultFactory ${receipt.contractAddress}\nVault code   ${vault}`);
