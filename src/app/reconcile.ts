import { applyMigrations, connectDatabase } from "../store/migrations.js";

export interface ReconcileOptions {
  databaseUrl: string;
}

export interface ReconcileResult {
  appliedMigrations: string[];
}

/**
 * Shared reconciliation used by setup and routine deployment. Routine
 * deployment must not reset data, replace secrets or recreate the
 * environment; it only applies the release's required migrations.
 */
export async function reconcileInfrastructure(
  options: ReconcileOptions,
): Promise<ReconcileResult> {
  const client = await connectDatabase(options.databaseUrl);
  try {
    const appliedMigrations = await applyMigrations({ client });
    return { appliedMigrations };
  } finally {
    await client.end();
  }
}

if (process.argv[1]?.endsWith("app/reconcile.js")) {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error("DATABASE_URL is required to reconcile the deployment.");
    process.exit(1);
  }
  reconcileInfrastructure({ databaseUrl })
    .then((result) => {
      console.log(
        result.appliedMigrations.length
          ? `Applied migrations: ${result.appliedMigrations.join(", ")}`
          : "No migrations to apply.",
      );
    })
    .catch((error: unknown) => {
      console.error(`ERROR: ${error instanceof Error ? error.message : String(error)}`);
      process.exit(1);
    });
}
