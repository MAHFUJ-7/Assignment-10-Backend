import { asyncHandler } from '../../utils/ApiError.js';
import * as fundsService from './funds.service.js';

export const list = asyncHandler(async (req, res) => {
  res.json(await fundsService.listFunds(req.query));
});

export const checkout = asyncHandler(async (req, res) => {
  const result = await fundsService.createCheckout(req.user, req.body?.amount);
  res.status(201).json(result);
});

export const confirm = asyncHandler(async (req, res) => {
  const result = await fundsService.confirmStripeCheckout(req.user, req.body?.sessionId);
  res.json(result);
});

export const sandboxConfirm = asyncHandler(async (req, res) => {
  const result = await fundsService.confirmSandboxPayment(req.user, req.body?.fundId);
  res.json(result);
});

export const getOne = asyncHandler(async (req, res) => {
  res.json(await fundsService.getFundById(req.user, req.params.id));
});

export const webhook = asyncHandler(async (req, res) => {
  const signature = req.headers['stripe-signature'];
  const result = await fundsService.handleStripeWebhook(req.body, signature);
  res.json(result);
});
