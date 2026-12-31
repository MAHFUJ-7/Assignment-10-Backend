import { ObjectId } from 'mongodb';
import Stripe from 'stripe';
import { col } from '../../config/db.js';
import { env, primaryClientUrl } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';
import { paginationMeta, parsePagination } from '../../utils/pagination.js';

const MIN_FUND = 10;
const MAX_FUND = 100000;

let stripeClient = null;

function getStripe() {
  if (!env.stripeSecretKey) return null;
  if (!stripeClient) stripeClient = new Stripe(env.stripeSecretKey);
  return stripeClient;
}

function toObjectId(id) {
  if (!ObjectId.isValid(id)) throw new ApiError(400, 'Invalid fund id');
  return new ObjectId(id);
}

function serializeFund(doc) {
  return {
    id: String(doc._id),
    userName: doc.userName || 'Supporter',
    amount: Number(doc.amount) || 0,
    currency: doc.currency || 'BDT',
    provider: doc.provider || 'sandbox',
    paymentStatus: doc.paymentStatus || 'pending',
    paidAt: doc.paidAt || null,
    createdAt: doc.createdAt || null,
  };
}

export async function listFunds(query = {}) {
  const { page, limit, skip } = parsePagination(query, { defaultLimit: 10, maxLimit: 50 });
  const funds = col('funds');
  const match = { paymentStatus: 'paid' };

  const [docs, total, totals] = await Promise.all([
    funds.find(match).sort({ paidAt: -1, createdAt: -1 }).skip(skip).limit(limit).toArray(),
    funds.countDocuments(match),
    funds
      .aggregate([
        { $match: match },
        { $group: { _id: null, totalAmount: { $sum: '$amount' } } },
      ])
      .toArray(),
  ]);

  return {
    items: docs.map(serializeFund),
    totalAmount: totals[0]?.totalAmount || 0,
    ...paginationMeta(total, page, limit),
  };
}

function validateAmount(amountRaw) {
  const amount = Number(amountRaw);
  if (!Number.isFinite(amount) || amount < MIN_FUND || amount > MAX_FUND) {
    throw new ApiError(400, `Fund amount must be between ${MIN_FUND} and ${MAX_FUND} BDT`);
  }
  return Math.round(amount * 100) / 100;
}

async function createSandboxCheckout(user, amount) {
  const now = new Date();
  const doc = {
    userEmail: user.email,
    userName: user.name,
    amount,
    currency: 'BDT',
    provider: 'sandbox',
    paymentStatus: 'pending',
    createdAt: now,
    updatedAt: now,
  };
  const result = await col('funds').insertOne(doc);
  const fundId = String(result.insertedId);
  return {
    provider: 'sandbox',
    url: `/payment/sandbox?fund_id=${fundId}`,
    fundId,
  };
}

export async function createCheckout(user, amountRaw) {
  const amount = validateAmount(amountRaw);
  const stripe = getStripe();

  if (!stripe) {
    return createSandboxCheckout(user, amount);
  }

  const now = new Date();
  const funds = col('funds');
  const doc = {
    userEmail: user.email,
    userName: user.name,
    amount,
    currency: 'BDT',
    provider: 'stripe',
    paymentStatus: 'pending',
    createdAt: now,
    updatedAt: now,
  };
  const insert = await funds.insertOne(doc);
  const fundId = String(insert.insertedId);

  try {
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      payment_method_types: ['card'],
      customer_email: user.email,
      client_reference_id: fundId,
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: env.stripeCurrency,
            unit_amount: Math.round(amount * 100),
            product_data: {
              name: 'Hemora — Blood Donation Fund',
              description: `Contribution from ${user.name}`,
            },
          },
        },
      ],
      metadata: {
        fundId,
        userEmail: user.email,
        userName: user.name,
      },
      success_url: `${primaryClientUrl}/funding?status=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${primaryClientUrl}/funding?status=cancelled`,
    });

    await funds.updateOne(
      { _id: insert.insertedId },
      { $set: { stripeSessionId: session.id, updatedAt: new Date() } },
    );

    return { provider: 'stripe', url: session.url, sessionId: session.id, fundId };
  } catch (error) {
    console.error('Stripe checkout creation failed:', error.message);
    await funds.updateOne(
      { _id: insert.insertedId },
      { $set: { paymentStatus: 'failed', updatedAt: new Date() } },
    );
    throw new ApiError(502, 'Could not create a secure checkout session. Please try again.');
  }
}

export async function settleFundPaid(filter) {
  const funds = col('funds');
  const existing = await funds.findOne(filter);
  if (!existing) return null;
  if (existing.paymentStatus === 'paid') return serializeFund(existing);

  const now = new Date();
  await funds.updateOne(
    { _id: existing._id, paymentStatus: { $ne: 'paid' } },
    { $set: { paymentStatus: 'paid', paidAt: now, updatedAt: now } },
  );
  const updated = await funds.findOne({ _id: existing._id });
  return serializeFund(updated);
}

export async function confirmStripeCheckout(user, sessionIdRaw) {
  const sessionId = String(sessionIdRaw || '').trim();
  if (!sessionId || !sessionId.startsWith('cs_')) {
    throw new ApiError(400, 'A valid Stripe session id is required');
  }

  const stripe = getStripe();
  if (!stripe) throw new ApiError(400, 'Stripe is not configured on this server');

  const session = await stripe.checkout.sessions.retrieve(sessionId);
  if (!session || session.payment_status !== 'paid') {
    throw new ApiError(400, 'Payment is not completed yet');
  }

  const funds = col('funds');
  let fund = await funds.findOne({ stripeSessionId: sessionId });
  if (!fund && session.metadata?.fundId && ObjectId.isValid(session.metadata.fundId)) {
    fund = await funds.findOne({ _id: new ObjectId(session.metadata.fundId) });
  }
  if (!fund) throw new ApiError(404, 'Funding record not found');
  if (String(fund.userEmail).toLowerCase() !== String(user.email).toLowerCase()) {
    throw new ApiError(403, 'This payment belongs to another account');
  }

  const settled = await settleFundPaid({ _id: fund._id });
  return {
    message: 'Payment confirmed. Thank you for your contribution!',
    fund: settled,
  };
}

export async function getFundById(user, idRaw) {
  const _id = toObjectId(idRaw);
  const funds = col('funds');
  const fund = await funds.findOne({ _id });
  if (!fund) throw new ApiError(404, 'Funding record not found');

  const isOwner = String(fund.userEmail).toLowerCase() === String(user.email).toLowerCase();
  if (!isOwner && user.role !== 'admin') {
    throw new ApiError(403, 'Forbidden: you can only view your own funding records');
  }

  return {
    fund: {
      ...serializeFund(fund),
      userEmail: fund.userEmail || '',
      updatedAt: fund.updatedAt || null,
    },
  };
}

export async function confirmSandboxPayment(user, fundIdRaw) {
  const _id = toObjectId(fundIdRaw);
  const funds = col('funds');
  const fund = await funds.findOne({ _id });
  if (!fund) throw new ApiError(404, 'Funding record not found');
  if (String(fund.userEmail).toLowerCase() !== String(user.email).toLowerCase()) {
    throw new ApiError(403, 'This payment belongs to another account');
  }
  if (fund.provider !== 'sandbox') {
    throw new ApiError(400, 'This payment must be completed through Stripe checkout');
  }

  const settled = await settleFundPaid({ _id });
  return { message: 'Sandbox payment confirmed. Thank you!', fund: settled };
}

export async function handleStripeWebhook(rawBody, signature) {
  if (!env.stripeWebhookSecret) {
    throw new ApiError(503, 'Stripe webhook secret is not configured');
  }
  const stripe = getStripe();
  if (!stripe) throw new ApiError(503, 'Stripe is not configured');

  let event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, env.stripeWebhookSecret);
  } catch (error) {
    throw new ApiError(400, `Invalid Stripe webhook signature: ${error.message}`);
  }

  if (
    event.type === 'checkout.session.completed' ||
    event.type === 'checkout.session.async_payment_succeeded'
  ) {
    const session = event.data.object;
    if (session?.id) {
      await settleFundPaid({ stripeSessionId: session.id });
    }
  }

  return { received: true };
}
