const express = require('express');
const { requireAuthOrInternalKey } = require('../middlewares/internalAuth');
const { apiLimiter } = require('../middlewares/rateLimiter');
const {
  uuidSchema,
  createOrderBodySchema,
  updateOrderBodySchema,
  addOrderItemsBodySchema,
  addOrderMessagesBodySchema,
  listOrdersQuerySchema,
} = require('../validators/orders.validator');
const {
  createOrder,
  listOrders,
  getOrderById,
  updateOrder,
  addItemsToOrder,
  getOrderMessages,
  addMessagesToOrder,
} = require('../services/orders.service');

const router = express.Router();

router.use(requireAuthOrInternalKey, apiLimiter);

/**
 * GET /api/v1/orders
 */
router.get('/', async (req, res) => {
  const query = listOrdersQuerySchema.parse(req.query);
  const result = await listOrders(query);
  res.status(200).json(result);
});

/**
 * GET /api/v1/orders/:id
 */
router.get('/:id', async (req, res) => {
  const id = uuidSchema.parse(req.params.id);
  const order = await getOrderById(id);
  res.status(200).json({ data: order });
});

/**
 * POST /api/v1/orders
 */
router.post('/', async (req, res) => {
  const body = createOrderBodySchema.parse(req.body);
  const { order, created } = await createOrder(body, {
    authType: req.auth?.type || 'admin',
    requestId: req.requestId,
  });

  if (created) {
    res.setHeader('Location', `${req.baseUrl}/${order.id}`);
    return res.status(201).json({ data: order });
  }
  return res.status(200).json({ data: order });
});

/**
 * PATCH /api/v1/orders/:id
 */
router.patch('/:id', async (req, res) => {
  const id = uuidSchema.parse(req.params.id);
  const body = updateOrderBodySchema.parse(req.body);
  const order = await updateOrder(id, body);
  res.status(200).json({ data: order });
});

/**
 * PUT /api/v1/orders/:id
 */
router.put('/:id', async (req, res) => {
  const id = uuidSchema.parse(req.params.id);
  const body = updateOrderBodySchema.parse(req.body);
  const order = await updateOrder(id, body);
  res.status(200).json({ data: order });
});

/**
 * POST /api/v1/orders/:id/items
 */
router.post('/:id/items', async (req, res) => {
  const id = uuidSchema.parse(req.params.id);
  const parsed = addOrderItemsBodySchema.parse(req.body);
  const rawItems = Array.isArray(parsed.items) ? parsed.items : [parsed];

  const order = await addItemsToOrder(id, rawItems, {
    authType: req.auth?.type || 'admin',
    requestId: req.requestId,
    raw_whatsapp_message: parsed.raw_whatsapp_message,
    chat_messages: parsed.chat_messages,
  });
  res.status(201).json({ data: order });
});

/**
 * GET /api/v1/orders/:id/messages
 */
router.get('/:id/messages', async (req, res) => {
  const id = uuidSchema.parse(req.params.id);
  const result = await getOrderMessages(id);
  res.status(200).json({ data: result });
});

/**
 * POST /api/v1/orders/:id/messages
 */
router.post('/:id/messages', async (req, res) => {
  const id = uuidSchema.parse(req.params.id);
  const body = addOrderMessagesBodySchema.parse(req.body);
  const result = await addMessagesToOrder(id, body);
  res.status(201).json({ data: result });
});

module.exports = router;
