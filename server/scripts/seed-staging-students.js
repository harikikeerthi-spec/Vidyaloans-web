/**
 * Staging Seed Script: 100 Synthetic Student Accounts for Load Testing
 *
 * SAFETY: Strictly refuses to run unless APP_ENV === 'staging'.
 * Usage:
 *   APP_ENV=staging node scripts/seed-staging-students.js
 *   APP_ENV=staging node scripts/seed-staging-students.js --reset
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { PrismaClient } = require('@prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const { Pool } = require('pg');

const TOTAL_STUDENTS = 100;
const EMAIL_DOMAIN = 'staging.vidyaloans.in';

function assertStagingEnvironment() {
  if (process.env.APP_ENV !== 'staging') {
    console.error('ABORTED: APP_ENV must be "staging" to run this seed script.');
    process.exit(1);
  }
  const dbUrl = (process.env.DATABASE_URL || '').toLowerCase();
  if (!dbUrl) {
    console.error('ABORTED: DATABASE_URL is not set.');
    process.exit(1);
  }
  if (dbUrl.includes('prod') && !dbUrl.includes('staging')) {
    console.error('ABORTED: DATABASE_URL appears to reference a production database.');
    process.exit(1);
  }
}

async function main() {
  assertStagingEnvironment();

  const isReset = process.argv.includes('--reset');
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.DATABASE_URL.includes('localhost') ? false : { rejectUnauthorized: false },
  });
  const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

  try {
    if (isReset) {
      const deleted = await prisma.user.deleteMany({
        where: {
          email: { endsWith: `@${EMAIL_DOMAIN}` },
          registrationSource: 'staging_load_seed',
        },
      });
      console.log(`Reset complete: removed ${deleted.count} synthetic staging student accounts.`);
      return;
    }

    const manifest = [];
    for (let i = 1; i <= TOTAL_STUDENTS; i++) {
      const num = String(i).padStart(3, '0');
      const email = `student-load-${num}@${EMAIL_DOMAIN}`;
      const mobile = `9000000${num}`;
      const studentId = `VL-STG-${num}`;

      const user = await prisma.user.upsert({
        where: { email },
        update: {
          firstName: 'LoadTest',
          lastName: `Student${num}`,
          mobile,
          phoneNumber: mobile,
          role: 'user',
          emailVerified: true,
          phoneVerified: true,
          isRegistered: true,
          registrationSource: 'staging_load_seed',
        },
        create: {
          email,
          studentId,
          firstName: 'LoadTest',
          lastName: `Student${num}`,
          mobile,
          phoneNumber: mobile,
          password: '',
          role: 'user',
          emailVerified: true,
          phoneVerified: true,
          isRegistered: true,
          registrationSource: 'staging_load_seed',
          goal: 'Masters',
          studyDestination: 'USA',
          courseName: 'MS Computer Science',
        },
        select: { id: true, email: true, studentId: true },
      });

      manifest.push(user);
    }

    const outDir = path.join(__dirname, '..', 'scratch');
    fs.mkdirSync(outDir, { recursive: true });
    const outPath = path.join(outDir, 'staging-students-manifest.json');
    fs.writeFileSync(outPath, JSON.stringify({ count: manifest.length, accounts: manifest }, null, 2));

    console.log(`Seeded ${manifest.length} synthetic staging student accounts.`);
    console.log(`Manifest written to ${outPath}`);
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Staging seed failed:', err);
  process.exit(1);
});
