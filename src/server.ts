import app from './app.ts';
import { prisma, now } from './lib/prisma.ts';

const PORT = Number(process.env.PORT ?? 3000);

const server = app.listen(PORT, () => {
  console.log(`Bright Path scheduling API on http://localhost:${PORT}`);
  console.log(`Pinned "now" is ${now().toISOString()} (2026-03-06 09:00 in Da Nang).`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close();
    void prisma.$disconnect().then(() => process.exit(0));
  });
}
