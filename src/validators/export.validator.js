const { z } = require('zod');

const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

const exportQuerySchema = z.object({
  format: z.enum(['xlsx', 'csv']).default('xlsx'),
  from: z
    .string()
    .regex(dateRegex, 'Parameter from harus berformat YYYY-MM-DD.')
    .optional(),
  to: z
    .string()
    .regex(dateRegex, 'Parameter to harus berformat YYYY-MM-DD.')
    .optional(),
});

module.exports = { exportQuerySchema };
