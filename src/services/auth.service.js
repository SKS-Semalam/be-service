const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { prisma } = require('../config/prisma');
const { env } = require('../config/env');
const { InvalidCredentialsError } = require('../utils/errors');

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
