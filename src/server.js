import { createApp } from './app.js';
import { migrate, pool } from './db.js';
import { seed } from './seed.js';

await migrate();
await seed();

const port = Number(process.env.PORT || 3000);
const server = createApp().listen(port, () => console.log(`catraca ouvindo em :${port}`));

for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => server.close(() => pool.end().then(() => process.exit(0))));
}
