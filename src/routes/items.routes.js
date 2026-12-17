const express = require('express');
const { requireAuth } = require('../middlewares/auth');
const { requireAuthOrInternalKey } = require('../middlewares/internalAuth');
const { apiLimiter } = require('../middlewares/rateLimiter');
const {
  uuidSchema,
  itemBodySchema,
  updateItemBodySchema,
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

router.use(apiLimiter);

/**
 * GET /api/v1/items
 */
router.get('/', requireAuthOrInternalKey, async (req, res) => {
  const query = listItemsQuerySchema.parse(req.query);
  const result = await listItems(query);
  res.status(200).json(result);
});

/**
 * GET /api/v1/items/:id
 */
router.get('/:id', requireAuthOrInternalKey, async (req, res) => {
  const id = uuidSchema.parse(req.params.id);
  const item = await getItemById(id);
  res.status(200).json({ data: item });
});

/**
 * POST /api/v1/items
 */
router.post('/', requireAuthOrInternalKey, async (req, res) => {
  const body = itemBodySchema.parse(req.body);
  const item = await createManualItem(body, {
    authType: req.auth?.type || 'admin',
    requestId: req.requestId,
  });
  res.status(201).json({ data: item });
});

async function handleUpdateItem(req, res) {
  const id = uuidSchema.parse(req.params.id);
  const body = updateItemBodySchema.parse(req.body);
  const item = await updateItem(id, body, {
    authType: req.auth?.type || 'admin',
    requestId: req.requestId,
  });
  res.status(200).json({ data: item });
}

/**
 * PUT /api/v1/items/:id
 */
router.put('/:id', requireAuthOrInternalKey, handleUpdateItem);

/**
 * PATCH /api/v1/items/:id
 */
router.patch('/:id', requireAuthOrInternalKey, handleUpdateItem);

/**
 * DELETE /api/v1/items/:id
 */
router.delete('/:id', requireAuth, async (req, res) => {
  const id = uuidSchema.parse(req.params.id);
  await softDeleteItem(id);
  res.status(204).send();
});

/**
 * POST /api/v1/items/:id/approve
 */
router.post('/:id/approve', requireAuth, async (req, res) => {
  const id = uuidSchema.parse(req.params.id);
  const body = approveItemBodySchema.parse(req.body ?? {});
  const item = await approveItem(id, req.user?.id, body.confirm_high_risk);
  res.status(200).json({ data: item });
});

module.exports = router;
