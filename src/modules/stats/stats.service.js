import { col } from '../../config/db.js';
import { REQUEST_STATUSES } from '../../utils/constants.js';

const DAY_MS = 24 * 60 * 60 * 1000;

function startOfUtcDay(date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function startOfUtcWeek(date) {
  const dayStart = startOfUtcDay(date);
  const weekday = dayStart.getUTCDay(); // 0 = Sunday
  const diff = (weekday + 6) % 7; // Monday start
  return new Date(dayStart.getTime() - diff * DAY_MS);
}

function dayKey(date) {
  return startOfUtcDay(date).toISOString().slice(0, 10);
}

function weekKey(date) {
  return startOfUtcWeek(date).toISOString().slice(0, 10);
}

function monthKey(date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function shortDateLabel(date) {
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

function monthLabel(date) {
  return date.toLocaleDateString('en-US', {
    month: 'short',
    year: '2-digit',
    timeZone: 'UTC',
  });
}

function buildCharts(requests, now) {
  const today = startOfUtcDay(now);

  // Daily — last 7 days including today
  const daily = [];
  const dailyMap = new Map();
  for (let i = 6; i >= 0; i -= 1) {
    const date = new Date(today.getTime() - i * DAY_MS);
    const key = dayKey(date);
    const entry = { key, label: shortDateLabel(date), count: 0 };
    daily.push(entry);
    dailyMap.set(key, entry);
  }

  // Weekly — last 8 weeks including current week
  const currentWeekStart = startOfUtcWeek(now);
  const weekly = [];
  const weeklyMap = new Map();
  for (let i = 7; i >= 0; i -= 1) {
    const weekStart = new Date(currentWeekStart.getTime() - i * 7 * DAY_MS);
    const key = weekKey(weekStart);
    const entry = { key, label: shortDateLabel(weekStart), count: 0 };
    weekly.push(entry);
    weeklyMap.set(key, entry);
  }

  // Monthly — last 12 months including current month
  const monthly = [];
  const monthlyMap = new Map();
  for (let i = 11; i >= 0; i -= 1) {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const key = monthKey(date);
    const entry = {
      key,
      label: i === 0 ? 'This month' : monthLabel(date),
      count: 0,
    };
    monthly.push(entry);
    monthlyMap.set(key, entry);
  }

  for (const request of requests) {
    if (!request.createdAt) continue;
    const created = new Date(request.createdAt);
    if (Number.isNaN(created.getTime())) continue;

    const dEntry = dailyMap.get(dayKey(created));
    if (dEntry) dEntry.count += 1;

    const wEntry = weeklyMap.get(weekKey(created));
    if (wEntry) wEntry.count += 1;

    const mEntry = monthlyMap.get(monthKey(created));
    if (mEntry) mEntry.count += 1;
  }

  return { daily, weekly, monthly };
}

export async function getDashboardStats() {
  const now = new Date();
  const users = col('users');
  const requests = col('donation_requests');
  const funds = col('funds');

  const [totalUsers, totalDonors, totalRequests, paidTotals, statusRows, requestTimes, recentDocs] =
    await Promise.all([
      users.countDocuments({}),
      users.countDocuments({ role: 'donor' }),
      requests.countDocuments({}),
      funds
        .aggregate([
          { $match: { paymentStatus: 'paid' } },
          { $group: { _id: null, total: { $sum: '$amount' } } },
        ])
        .toArray(),
      requests
        .aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }])
        .toArray(),
      requests
        .find({}, { projection: { createdAt: 1 } })
        .toArray(),
      requests
        .find({})
        .sort({ createdAt: -1 })
        .limit(5)
        .project({
          recipientName: 1,
          bloodGroup: 1,
          status: 1,
          donationDate: 1,
          createdAt: 1,
        })
        .toArray(),
    ]);

  const statusBreakdown = Object.fromEntries(REQUEST_STATUSES.map((status) => [status, 0]));
  for (const row of statusRows) {
    if (row._id && Object.prototype.hasOwnProperty.call(statusBreakdown, row._id)) {
      statusBreakdown[row._id] = row.count;
    }
  }

  const charts = buildCharts(requestTimes, now);

  return {
    totals: {
      totalUsers,
      totalDonors,
      totalFunding: paidTotals[0]?.total || 0,
      totalRequests,
    },
    statusBreakdown,
    charts,
    recentRequests: recentDocs.map((doc) => ({
      id: String(doc._id),
      recipientName: doc.recipientName || '',
      bloodGroup: doc.bloodGroup || '',
      status: doc.status || 'pending',
      donationDate: doc.donationDate || '',
      createdAt: doc.createdAt || null,
    })),
  };
}
