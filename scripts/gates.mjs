// Gates: sintaxe + testes automatizados num Postgres descartável (projeto compose separado).
import { spawnSync } from 'node:child_process';

const compose = ['compose', '-f', 'compose.gates.yaml'];
const run = (args) => spawnSync('docker', [...compose, ...args], { stdio: 'inherit' }).status;

const code = run(['up', '--build', '--attach', 'tests', '--abort-on-container-exit', '--exit-code-from', 'tests']);
run(['down', '-v', '--remove-orphans']);
console.log(code === 0 ? '\nGATES: OK' : `\nGATES: FALHOU (exit ${code})`);
process.exit(code ?? 1);
