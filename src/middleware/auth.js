import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { col } from '../config/db.js';
import { ApiError } from '../utils/ApiError.js';
import { normalizeRole } from '../utils/constants.js';

export async function verifyJWT(req, _res, next) {
  try {
    const header = req.headers?.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null;

    if (!token) {
      throw new ApiError(401, 'Unauthorized: access token is missing');
    }

    let payload;
    try {
      payload = jwt.verify(token, env.jwtSecret, {
        issuer: env.jwtIssuer,
        audience: env.jwtAudience,
      });
    } catch {
      throw new ApiError(401, 'Unauthorized: invalid or expired token');
    }

    if (!payload?.email) {
      throw new ApiError(401, 'Unauthorized: token identity is missing');
    }

    const email = String(payload.email).toLowerCase();
    const user = await col('users').findOne({ email });

    if (!user) {
      throw new ApiError(401, 'Unauthorized: account no longer exists');
    }

    if ((user.status || 'active') !== 'active') {
      throw new ApiError(403, 'Your account has been blocked. Please contact support.');
    }

    req.user = {
      id: String(user._id),
      uid: payload.uid || String(user._id),
      email,
      name: user.name || payload.name || 'User',
      image: user.image || '',
      role: normalizeRole(user.role),
      status: user.status || 'active',
      bloodGroup: user.bloodGroup || '',
      district: user.district || '',
      upazila: user.upazila || '',
    };

    next();
  } catch (error) {
    next(error);
  }
}

export function allowRoles(...roles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new ApiError(401, 'Unauthorized'));
    }
    if (!roles.includes(req.user.role)) {
      return next(new ApiError(403, 'Forbidden: you do not have permission for this action'));
    }
    return next();
  };
}
