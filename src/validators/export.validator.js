const { z } = require('zod');

const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

function isValidCalendarDate(str) {
  if (!dateRegex.test(str)) return false;
  const [year, month, day] = str.split('-').map(Number);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

const emptyToUndefined = (schema) =>
  z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
    schema
  );

const calendarDateSchema = z
  .string()
  .regex(dateRegex, 'Parameter tanggal harus berformat YYYY-MM-DD.')
  .refine(isValidCalendarDate, 'Tanggal kalender tidak valid.');

const exportQuerySchema = z
  .object({
    format: z.enum(['xlsx', 'csv']).default('xlsx'),
    template: z.enum(['customs', 'legacy']).default('customs'),
    order_id: emptyToUndefined(
      z.string().uuid('Parameter order_id harus berupa UUID yang valid.').optional()
    ),
    from: emptyToUndefined(calendarDateSchema.optional()),
    to: emptyToUndefined(calendarDateSchema.optional()),
  })
  .refine((data) => !data.from || !data.to || data.from <= data.to, {
    message: 'Parameter from tidak boleh lebih besar dari to.',
    path: ['from'],
  });

module.exports = { exportQuerySchema, isValidCalendarDate };
