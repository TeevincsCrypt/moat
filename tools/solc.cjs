#!/usr/bin/env node
// Runs the official JavaScript build of solc 0.8.28 where the native binary cannot be downloaded:
//   FOUNDRY_SOLC=./tools/solc.cjs forge test
const solc = require('solc');
if (process.argv.includes('--version')) {
  console.log('solc, the solidity compiler commandline interface\nVersion: ' + solc.version().replace('Emscripten.clang', 'Linux.g++'));
} else {
  process.stdout.write(solc.compile(require('fs').readFileSync(0, 'utf8')));
}
