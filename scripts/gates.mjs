// Gates: sintaxe + testes automatizados num Postgres descartável (projeto compose separado).
import { spawnSync } from 'node:child_process';

// GATES_PROJECT permite rodar gates em paralelo (ex.: um por worktree) sem colisão.
const compose = ['compose', '-f', 'compose.gates.yaml', '-p', process.env.GATES_PROJECT || 'catraca-gates'];
const run = (args) => spawnSync('docker', [...compose, ...args], { stdio: 'inherit' }).status;

const code = run(['up', '--build', '--attach', 'tests', '--abort-on-container-exit', '--exit-code-from', 'tests']);
run(['down', '-v', '--remove-orphans']);
console.log(code === 0 ? '\nGATES: OK' : `\nGATES: FALHOU (exit ${code})`);
process.exit(code ?? 1);
