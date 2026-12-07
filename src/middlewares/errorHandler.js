const { ZodError } = require('zod');
const { AppError } = require('../utils/errors');

/**
 * Formats ZodError issues into API_CONTRACT.md section 2.3 details array.
 *
 * @param {ZodError} zodError
 * @returns {Array<{field: string, message: string}>}
 */
function formatZodIssues(zodError) {
  return zodError.issues.map((issue) => ({
    field: issue.path.length > 0 ? issue.path.join('.') : 'body',
    message: issue.message,
  }));
}

/**
 * Global Express error-handling middleware.
 * Ensures uniform error envelope: { error: { code, message, details?, request_id } }.
 */
function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  const requestId = req.requestId || 'unknown';

  // Malformed JSON body from express.json()
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({
      error: {
        code: 'BAD_REQUEST',
        message: 'Body JSON tidak valid atau salah format.',
        request_id: requestId,
      },
    });
  }

  if (err instanceof ZodError) {
    return res.status(422).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Data tidak valid.',
        details: formatZodIssues(err),
        request_id: requestId,
      },
    });
  }

  if (err instanceof AppError) {
    const payload = {
      code: err.code,
      message: err.message,
      request_id: requestId,
    };
    if (err.details && err.details.length > 0) {
      payload.details = err.details;
    }
    return res.status(err.statusCode).json({ error: payload });
  }

  // Unexpected internal error: log full context server-side, return safe message
  console.error(`[${requestId}] Unhandled error:`, err);
  return res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'Terjadi kesalahan pada server.',
      request_id: requestId,
    },
  });
}

module.exports = { errorHandler };
