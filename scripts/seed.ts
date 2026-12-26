import "dotenv/config";
import { prisma } from "@/lib/db/prisma";
import { hashPassword } from "@/lib/auth/password";
import { DEMO_MATCH_ID, ensureDemoMatch } from "@/server/services/match-service";

async function main() {
  console.log("[Seed] Ensuring always-live demo match exists...");
  const demoMatch = await ensureDemoMatch();
  console.log(`[Seed] Demo match ready: ${demoMatch.id} (${demoMatch.title})`);

  // Bootstrap admin user ONLY when ADMIN_EMAIL and ADMIN_PASSWORD are explicitly configured
  const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD?.trim();
  const adminName = process.env.ADMIN_NAME?.trim() || "Match Admin";

  if (adminEmail && adminPassword) {
    const passwordHash = await hashPassword(adminPassword);
    await prisma.user.upsert({
      where: { email: adminEmail },
      update: {
        name: adminName,
        role: "ADMIN",
        passwordHash,
      },
      create: {
        name: adminName,
        email: adminEmail,
        passwordHash,
        role: "ADMIN",
      },
    });
    console.log(`[Seed] Admin user bootstrapped: ${adminEmail}`);
  } else {
    console.log(
      "[Seed] Skipping admin bootstrap (set ADMIN_EMAIL and ADMIN_PASSWORD in .env to create/update an admin account)."
    );
  }

  const ballCount = await prisma.ball.count({ where: { matchId: DEMO_MATCH_ID } });
  console.log(`[Seed] Current balls in "${DEMO_MATCH_ID}": ${ballCount}`);
}

main()
  .then(async () => {
    await prisma.$disconnect();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error("[Seed] Failed:", err);
    await prisma.$disconnect();
    process.exit(1);
  });
