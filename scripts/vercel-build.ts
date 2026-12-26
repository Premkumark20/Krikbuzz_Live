import { execSync } from "node:child_process";

function run(command: string, env: NodeJS.ProcessEnv = process.env): void {
  console.log(`[Vercel Build] Running: ${command}`);
  execSync(command, { stdio: "inherit", env });
}

function main() {
  const databaseUrl =
    process.env.DATABASE_URL?.trim() ||
    process.env.POSTGRES_PRISMA_URL?.trim() ||
    process.env.POSTGRES_URL?.trim() ||
    "";

  const unpooledUrl =
    process.env.DATABASE_URL_UNPOOLED?.trim() ||
    process.env.POSTGRES_URL_NON_POOLING?.trim() ||
    databaseUrl;

  const buildEnv: NodeJS.ProcessEnv = {
    ...process.env,
    ...(databaseUrl ? { DATABASE_URL: databaseUrl } : {}),
  };

  // Generate both PostgreSQL and SQLite Prisma clients so TypeScript & bundler resolve cleanly
  run("pnpm db:generate", buildEnv);

  if (
    databaseUrl.startsWith("postgres://") ||
    databaseUrl.startsWith("postgresql://")
  ) {
    console.log(
      "[Vercel Build] Neon PostgreSQL detected. Applying production migrations automatically..."
    );
    const migrateEnv: NodeJS.ProcessEnv = {
      ...buildEnv,
      DATABASE_URL: unpooledUrl || databaseUrl,
    };
    run("pnpm exec prisma migrate deploy --schema=prisma/schema.prisma", migrateEnv);

    // Ensure demo match exists idempotently
    run("pnpm db:seed", buildEnv);
  } else {
    console.log(
      "[Vercel Build] No PostgreSQL DATABASE_URL detected during build; skipping prisma migrate deploy."
    );
  }

  run("pnpm exec next build", buildEnv);
}

main();
