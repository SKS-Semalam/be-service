const express = require('express');
const { requireAuth } = require('../middlewares/auth');
const { apiLimiter } = require('../middlewares/rateLimiter');
const {
  uuidSchema,
  itemBodySchema,
  listItemsQuerySchema,
  approveItemBodySchema,
} = require('../validators/items.validator');
const {
  listItems,
  getItemById,
  createManualItem,
  updateItem,
  softDeleteItem,
  approveItem,
} = require('../services/items.service');

const router = express.Router();

router.use(requireAuth, apiLimiter);

/**
 * GET /api/v1/items
 */
router.get('/', async (req, res) => {
  const query = listItemsQuerySchema.parse(req.query);
  const result = await listItems(query);
  res.status(200).json(result);
});

/**
 * GET /api/v1/items/:id
 */
router.get('/:id', async (req, res) => {
  const id = uuidSchema.parse(req.params.id);
  const item = await getItemById(id);
  res.status(200).json({ data: item });
});

/**
 * POST /api/v1/items
 */
router.post('/', async (req, res) => {
  const body = itemBodySchema.parse(req.body);
  const item = await createManualItem(body, req.requestId);
  res.status(201).json({ data: item });
});

/**
 * PUT /api/v1/items/:id
 */
router.put('/:id', async (req, res) => {
  const id = uuidSchema.parse(req.params.id);
  const body = itemBodySchema.parse(req.body);
  const item = await updateItem(id, body, req.requestId);
  res.status(200).json({ data: item });
});

/**
 * DELETE /api/v1/items/:id
 */
router.delete('/:id', async (req, res) => {
  const id = uuidSchema.parse(req.params.id);
  await softDeleteItem(id);
  res.status(204).send();
});

/**
 * POST /api/v1/items/:id/approve
 */
router.post('/:id/approve', async (req, res) => {
  const id = uuidSchema.parse(req.params.id);
  const body = approveItemBodySchema.parse(req.body ?? {});
  const item = await approveItem(id, req.user?.id, body.confirm_high_risk);
  res.status(200).json({ data: item });
});

module.exports = router;
