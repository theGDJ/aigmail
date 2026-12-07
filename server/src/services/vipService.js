import prisma from '../lib/prisma.js';
import { AppError, notFound } from '../lib/errors.js';
import { MAX_VIP_CONTACTS } from '../config/constants.js';

export const normalizeAddress = (email) => String(email || '').trim().toLowerCase();
export const listVips = (userId) => prisma.vipContact.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } });

// Slots and the user/email key are unique indexes, so concurrent requests cannot
// exceed the limit or add duplicates. Retry when another request takes a slot.
export const addVip = async (userId, address) => {
  const email = normalizeAddress(address);
  for (let attempt = 0; attempt <= MAX_VIP_CONTACTS; attempt += 1) {
    const contacts = await listVips(userId);
    if (contacts.some((contact) => contact.email === email)) throw new AppError('This sender is already a VIP.', 409, 'VIP_DUPLICATE');
    const slot = Array.from({ length: MAX_VIP_CONTACTS }, (_, i) => i).find((i) => !contacts.some((contact) => contact.slot === i));
    if (slot === undefined) throw new AppError(`You can add up to ${MAX_VIP_CONTACTS} VIP contacts.`, 409, 'VIP_LIMIT');
    try { return await prisma.vipContact.create({ data: { userId, email, slot } }); }
    catch (error) { if (error.code !== 'P2002') throw error; }
  }
  throw new AppError('Could not add VIP. Please try again.', 409, 'VIP_CONFLICT');
};

export const removeVip = async (userId, id) => {
  const result = await prisma.vipContact.deleteMany({ where: { id, userId } });
  if (!result.count) throw notFound('VIP contact not found');
  return { deleted: true };
};

// Compare the provider's arrival time, not the time an old message is first synced.
export const shouldAutoPin = (email, contacts) => {
  if (!email.labels?.includes('INBOX') || email.labels.includes('TRASH') || email.labels.includes('SPAM')) return false;
  const received = new Date(email.receivedAt).getTime();
  return Number.isFinite(received) && contacts.some((contact) =>
    contact.email === normalizeAddress(email.sender) && received >= new Date(contact.createdAt).getTime());
};
