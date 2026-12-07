import prisma from '../lib/prisma.js';
import { AppError, notFound } from '../lib/errors.js';
import { serializeEmail } from './emailService.js';

const unpinned = { OR: [{ isPinned: false }, { isPinned: null }, { isPinned: { isSet: false } }] };
const scope = (userId, id) => ({ id, account: { userId } });

export const listPins = async (userId) => {
  const emails = await prisma.email.findMany({
    where: { account: { userId }, isPinned: true },
    include: { summary: { include: { actionItems: true, deadlines: true } } },
    orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }],
  });
  return emails.map((email) => serializeEmail(email));
};

export const pinEmail = async (userId, id) => {
  const email = await prisma.email.findFirst({ where: scope(userId, id) });
  if (!email) throw notFound('Email not found');
  if (!email.labels.includes('INBOX') || email.labels.includes('TRASH') || email.labels.includes('SPAM')) {
    throw new AppError('Only inbox emails can be pinned.', 409, 'NOT_IN_INBOX');
  }
  await prisma.email.updateMany({ where: { ...scope(userId, id), ...unpinned }, data: { isPinned: true, pinViewedAt: null, pinSource: 'MANUAL' } });
  return { pinned: true };
};

export const viewPin = async (userId, id) => {
  // Calling this is separate from read/unread. Opening a message never unpins it.
  const result = await prisma.email.updateMany({ where: { ...scope(userId, id), isPinned: true, OR: [{ pinViewedAt: null }, { pinViewedAt: { isSet: false } }] }, data: { pinViewedAt: new Date() } });
  if (!result.count) {
    const email = await prisma.email.findFirst({ where: scope(userId, id), select: { id: true } });
    if (!email) throw notFound('Email not found');
  }
  return { viewed: true };
};

export const unpinEmail = async (userId, id) => {
  const result = await prisma.email.updateMany({
    where: { ...scope(userId, id), isPinned: true, pinViewedAt: { not: null } },
    data: { isPinned: false, pinViewedAt: null, pinSource: null },
  });
  if (!result.count) {
    const email = await prisma.email.findFirst({ where: scope(userId, id), select: { isPinned: true, pinViewedAt: true } });
    if (!email) throw notFound('Email not found');
    if (email.isPinned && !email.pinViewedAt) throw new AppError('Open this email first to unpin', 409, 'PIN_NOT_VIEWED');
  }
  return { unpinned: true };
};
