const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { prisma } = require('../config/prisma');
const { env } = require('../config/env');
const { InvalidCredentialsError } = require('../utils/errors');

// Constant-time mitigation hash when username does not exist or is inactive
const DUMMY_PASSWORD_HASH = '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy';

/**
 * Authenticates an admin user and issues a signed JWT.
 *
 * @param {string} username
 * @param {string} password
 */
async function loginAdmin(username, password) {
  const admin = await prisma.adminUser.findUnique({
    where: { username },
  });

  if (!admin || !admin.isActive) {
    await bcrypt.compare(password, DUMMY_PASSWORD_HASH);
    throw new InvalidCredentialsError();
  }

  const isMatch = await bcrypt.compare(password, admin.passwordHash);
  if (!isMatch) {
    throw new InvalidCredentialsError();
  }

  await prisma.adminUser.update({
    where: { id: admin.id },
    data: { lastLoginAt: new Date() },
  });

  const accessToken = jwt.sign(
    { username: admin.username },
    env.jwtSecret,
    {
      subject: admin.id,
      expiresIn: env.jwtExpiresInSeconds,
    }
  );

  return {
    access_token: accessToken,
    token_type: 'Bearer',
    expires_in: env.jwtExpiresInSeconds,
    user: {
      id: admin.id,
      username: admin.username,
    },
  };
}

module.exports = { loginAdmin };
