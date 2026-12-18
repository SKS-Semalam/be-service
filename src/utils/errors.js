/**
 * Typed application error classes aligned with API_CONTRACT.md section 9.
 */
class AppError extends Error {
  /**
   * @param {string} message - Indonesian user-facing error message
   * @param {string} code - Uppercase error code constant
   * @param {number} [statusCode=500] - HTTP status code
   * @param {Array<{field: string, message: string}>} [details] - Optional field-level details
   */
  constructor(message, code, statusCode = 500, details = undefined) {
    super(message);
    this.name = this.constructor.name;
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
    Error.captureStackTrace(this, this.constructor);
  }
}

class BadRequestError extends AppError {
  constructor(message = 'Format permintaan tidak valid.', code = 'BAD_REQUEST') {
    super(message, code, 400);
  }
}

class UnauthorizedError extends AppError {
  constructor(message = 'Autentikasi diperlukan atau token tidak valid.', code = 'UNAUTHORIZED') {
    super(message, code, 401);
  }
}

class InvalidCredentialsError extends AppError {
  constructor(message = 'Username atau kata sandi salah.') {
    super(message, 'INVALID_CREDENTIALS', 401);
  }
}

class ForbiddenError extends AppError {
  constructor(message = 'Akses ditolak.') {
    super(message, 'FORBIDDEN', 403);
  }
}

class NotFoundError extends AppError {
  constructor(message = 'Data tidak ditemukan.', code = 'NOT_FOUND') {
    super(message, code, 404);
  }
}

class ConflictError extends AppError {
  constructor(message, code = 'INVALID_STATUS_TRANSITION') {
    super(message, code, 409);
  }
}

class ValidationError extends AppError {
  constructor(message = 'Data tidak valid.', details = []) {
    super(message, 'VALIDATION_ERROR', 422, details);
  }
}

class RateLimitError extends AppError {
  constructor(message = 'Terlalu banyak permintaan. Silakan coba lagi nanti.') {
    super(message, 'RATE_LIMITED', 429);
  }
}

class UpstreamError extends AppError {
  constructor(message = 'Layanan AI/ML gagal merespons.', code = 'AI_SERVICE_UNAVAILABLE', statusCode = 503) {
    super(message, code, statusCode);
  }
}

module.exports = {
  AppError,
  BadRequestError,
  UnauthorizedError,
  InvalidCredentialsError,
  ForbiddenError,
  NotFoundError,
  ConflictError,
  ValidationError,
  RateLimitError,
  UpstreamError,
};
