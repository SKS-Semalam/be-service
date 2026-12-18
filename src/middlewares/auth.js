const jwt = require('jsonwebtoken');
const { env } = require('../config/env');
const { prisma } = require('../config/prisma');
const { UnauthorizedError } = require('../utils/errors');

/**
 * Verifies Authorization: Bearer <JWT> and checks active status + tokenVersion in DB
 * so tokens issued prior to a password reset are immediately rejected.
 */
async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next(new UnauthorizedError('Token autentikasi tidak ditemukan.'));
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return next(new UnauthorizedError('Token autentikasi kosong.'));
  }

  let decoded;
  try {
    decoded = jwt.verify(token, env.jwtSecret);
  } catch (err) {
    return next(new UnauthorizedError('Token tidak valid atau sudah kedaluwarsa.'));
  }

  try {
    const admin = await prisma.adminUser.findUnique({
      where: { id: decoded.sub },
      select: {
        id: true,
        username: true,
        isActive: true,
        tokenVersion: true,
      },
    });

    if (!admin || !admin.isActive) {
      return next(new UnauthorizedError('Akun admin tidak ditemukan atau tidak aktif.'));
    }

    const jwtTokenVersion = decoded.tv === undefined ? 0 : decoded.tv;
    if (typeof jwtTokenVersion !== 'number' || jwtTokenVersion !== admin.tokenVersion) {
      return next(
        new UnauthorizedError(
          'Sesi telah dicabut karena kata sandi berubah. Silakan masuk kembali.',
          'TOKEN_REVOKED'
        )
      );
    }

    req.user = {
      id: admin.id,
      username: admin.username,
      tokenVersion: admin.tokenVersion,
    };
    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = { requireAuth };
