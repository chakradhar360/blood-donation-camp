import jwt from 'jsonwebtoken';
import { User } from '../models/User.js';
import { Camp } from '../models/Camp.js';

export const COOKIE_NAME = 'bdc_token';

export function getJwtSecret() {
  return process.env.JWT_SECRET || 'dev-blood-camp-secret-change-me';
}

export function setAuthCookie(res, user) {
  const token = jwt.sign(
    { sub: String(user._id), role: user.role },
    getJwtSecret(),
    { expiresIn: '7d' }
  );
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

export function clearAuthCookie(res) {
  res.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
  });
}

export async function optionalAuth(req, _res, next) {
  try {
    const token = req.cookies?.[COOKIE_NAME];
    if (!token) return next();
    const payload = jwt.verify(token, getJwtSecret());
    const user = await User.findById(payload.sub).select('-passwordHash').lean();
    if (user) req.user = user;
  } catch {
    // Ignore invalid/expired token for optional auth
  }
  next();
}

export async function requireAuth(req, res, next) {
  try {
    const token = req.cookies?.[COOKIE_NAME];
    if (!token) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const payload = jwt.verify(token, getJwtSecret());
    const user = await User.findById(payload.sub).select('-passwordHash').lean();
    if (!user) {
      return res.status(401).json({ error: 'Account not found' });
    }
    req.user = user;
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired session' });
  }
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }
    next();
  };
}

export function requireCampAccess({ allowVolunteer = false } = {}) {
  return async (req, res, next) => {
    try {
      const campId = req.params.campId || req.params.id;
      const camp = await Camp.findById(campId);
      if (!camp) {
        return res.status(404).json({ error: 'Camp not found' });
      }
      const userId = String(req.user._id);
      const isOwner = String(camp.organiserId) === userId;
      const isVolunteer =
        allowVolunteer &&
        Array.isArray(camp.volunteerIds) &&
        camp.volunteerIds.some((vid) => String(vid) === userId);

      if (!isOwner && !isVolunteer) {
        return res.status(403).json({ error: 'You do not have access to manage this camp' });
      }
      req.camp = camp;
      req.isCampOwner = isOwner;
      next();
    } catch (err) {
      next(err);
    }
  };
}
