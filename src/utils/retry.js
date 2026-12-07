/**
 * Retries an async operation with configurable delay schedule.
 *
 * @template T
 * @param {() => Promise<T>} fn
 * @param {object} options
 * @param {number[]} [options.delaysMs=[1000, 3000]] - Delay before each retry attempt
 * @param {(err: unknown) => boolean} [options.shouldRetry] - Predicate to decide if error is retryable
 * @returns {Promise<T>}
 */
async function withRetry(fn, { delaysMs = [1000, 3000], shouldRetry = () => true } = {}) {
  let lastError;
  for (let attempt = 0; attempt <= delaysMs.length; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const isLastAttempt = attempt === delaysMs.length;
      if (isLastAttempt || !shouldRetry(err)) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, delaysMs[attempt]));
    }
  }
  throw lastError;
}

module.exports = { withRetry };
