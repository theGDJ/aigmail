// Trusted operator only. No public grant endpoint is exposed.
import prisma from '../src/lib/prisma.js';
const [action, email, date] = process.argv.slice(2);
try {
  if (!['grant', 'revoke'].includes(action) || !email || (action === 'grant' && (!date || !Number.isFinite(Date.parse(date)) || Date.parse(date) <= Date.now()))) {
    throw new Error('Usage: node scripts/premium.js grant EMAIL EXPIRY_ISO_UTC | revoke EMAIL');
  }
  const user = await prisma.user.update({ where: { email: email.toLowerCase() }, data: { premiumExpiresAt: action === 'grant' ? new Date(date) : null } });
  console.log(`${action === 'grant' ? 'Granted until ' + user.premiumExpiresAt.toISOString() : 'Revoked'}: ${user.email}`);
} catch (err) { console.error(err.message); process.exitCode = 1; }
finally { await prisma.$disconnect(); }
