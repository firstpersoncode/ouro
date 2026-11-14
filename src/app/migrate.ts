import { applyMigrations, connectDatabase } from "../store/migrations.js";

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error("DATABASE_URL is required to apply migrations.");
    process.exit(1);
  }
  const client = await connectDatabase(databaseUrl);
  try {
    const applied = await applyMigrations({ client });
    console.log(applied.length ? `Applied migrations: ${applied.join(", ")}` : "No migrations to apply.");
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error(`ERROR: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
