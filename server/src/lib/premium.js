import { AppError } from './errors.js';

// No browser-supplied flag or price grants access. An operator must set an
// expiry on the user record; missing/invalid dates are denied by default.
export const hasPremium = (user, now = new Date()) => {
  const expiry = user?.premiumExpiresAt ? new Date(user.premiumExpiresAt).getTime() : NaN;
  return Number.isFinite(expiry) && expiry > now.getTime();
};
export const requirePremium = (req, _res, next) => {
  if (!hasPremium(req.user)) return next(new AppError('Premium access is required for AI features.', 402, 'PREMIUM_REQUIRED'));
  next();
};
