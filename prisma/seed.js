require('dotenv').config();
const bcrypt = require('bcryptjs');
const { PrismaClient } = require('@prisma/client');
const { toE164 } = require('../src/utils/phone');

const prisma = new PrismaClient();

async function main() {
  const username = process.env.ADMIN_USERNAME || 'admin';
  const password = process.env.ADMIN_PASSWORD;

  if (!password) {
    throw new Error('ADMIN_PASSWORD environment variable is required to seed admin user.');
  }

  let phoneNumber;
  if (process.env.ADMIN_WHATSAPP_NUMBER) {
    try {
      phoneNumber = toE164(process.env.ADMIN_WHATSAPP_NUMBER);
    } catch {
      console.warn('ADMIN_WHATSAPP_NUMBER is not a valid E.164 number; skipping admin phone_number seed.');
    }
  }

  const passwordHash = await bcrypt.hash(password, 12);

  const admin = await prisma.adminUser.upsert({
    where: { username },
    update: {
      passwordHash,
      isActive: true,
      ...(phoneNumber ? { phoneNumber } : {}),
    },
    create: {
      username,
      passwordHash,
      isActive: true,
      ...(phoneNumber ? { phoneNumber } : {}),
    },
  });

  console.log(`Seeded admin user: ${admin.username} (${admin.id})`);
}

main()
  .catch((err) => {
    console.error('Seed failed:', err.message);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
