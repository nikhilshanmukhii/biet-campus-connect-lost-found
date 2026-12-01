import { createApp } from './app.js';
import { env } from './config/env.js';
import { createDatabase } from './db/client.js';
import { runMigrations } from './db/migrate.js';
import { seedDatabase } from './db/seed.js';
import { runUnclaimedReminderJob } from './services/reminders.js';

async function main() {
  const db = await createDatabase();
  await runMigrations(db);
  await seedDatabase(db);

  // Run initial unclaimed check at boot and schedule hourly background checks
  await runUnclaimedReminderJob(db).catch((err) =>
    console.error('Initial unclaimed reminder sweep failed:', err)
  );
  const reminderTimer = setInterval(() => {
    void runUnclaimedReminderJob(db).catch((err) =>
      console.error('Scheduled unclaimed reminder sweep failed:', err)
    );
  }, 60 * 60 * 1000);
  reminderTimer.unref();

  const app = createApp(db);
  const server = app.listen(env.port, () => {
    console.log(
      `BIET Lost & Found API listening on http://localhost:${env.port} (${db.kind})`
    );
  });

  const shutdown = async () => {
    server.close();
    await db.close();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Failed to start BIET Lost & Found API:', err);
  process.exit(1);
});
