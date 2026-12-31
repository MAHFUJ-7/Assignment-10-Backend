/**
 * Hemora API smoke test.
 *
 * Usage:
 *   1. Start the API server (npm run dev)
 *   2. Run: npm run smoke
 *
 * Creates temporary users/requests/funds in MongoDB, signs JWTs with the same
 * secret as the API, exercises the main endpoints, then removes all test data.
 */
import dotenv from 'dotenv';
import jwt from 'jsonwebtoken';
import { MongoClient } from 'mongodb';

dotenv.config();

const BASE = (process.env.SMOKE_BASE_URL || `http://localhost:${process.env.PORT || 5000}`).replace(/\/+$/, '');
const MONGO_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017';
const DB_NAME = process.env.DB_NAME || 'hemora';
const JWT_SECRET = process.env.JWT_SECRET || 'hemora-dev-jwt-secret-change-in-production';
const JWT_ISSUER = process.env.JWT_ISSUER || 'hemora:auth';
const JWT_AUDIENCE = process.env.JWT_AUDIENCE || 'hemora:api';

const runId = Date.now().toString(36);
const emails = {
  admin: `smoke-admin-${runId}@hemora.test`,
  donor1: `smoke-donor1-${runId}@hemora.test`,
  donor2: `smoke-donor2-${runId}@hemora.test`,
  volunteer: `smoke-volunteer-${runId}@hemora.test`,
};

const results = [];
let failed = 0;

function check(name, condition, detail = '') {
  if (condition) {
    results.push(`  PASS  ${name}`);
  } else {
    failed += 1;
    results.push(`  FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

async function api(method, path, { token, body } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

function tokenFor(user) {
  return jwt.sign(
    { uid: String(user._id), email: user.email, name: user.name, role: user.role },
    JWT_SECRET,
    { expiresIn: '10m', issuer: JWT_ISSUER, audience: JWT_AUDIENCE },
  );
}

const sampleRequest = {
  recipientName: 'Smoke Test Patient',
  recipientDistrict: 'Bagerhat',
  recipientUpazila: 'Bagerhat Sadar',
  hospitalName: 'Hemora Test Hospital',
  fullAddress: 'House 12, Road 3, Bagerhat Sadar, Bagerhat',
  bloodGroup: 'O+',
  donationDate: '2027-01-15',
  donationTime: '10:30',
  requestMessage: 'This is an automated smoke test request. Please ignore.',
};

async function main() {
  const health = await api('GET', '/health').catch(() => null);
  if (!health || health.status !== 200) {
    console.error(`API is not reachable at ${BASE}. Start the server first (npm run dev).`);
    process.exit(1);
  }

  const client = new MongoClient(MONGO_URI, { serverSelectionTimeoutMS: 10000 });
  await client.connect();
  const db = client.db(DB_NAME);
  const users = db.collection('users');

  const now = new Date();
  const baseUser = {
    emailVerified: false,
    image: '',
    bloodGroup: 'O+',
    district: 'Bagerhat',
    upazila: 'Bagerhat Sadar',
    status: 'active',
    createdAt: now,
    updatedAt: now,
  };

  const docs = {
    admin: { ...baseUser, name: 'Smoke Admin', email: emails.admin, role: 'admin' },
    donor1: { ...baseUser, name: 'Smoke Donor One', email: emails.donor1, role: 'donor' },
    donor2: { ...baseUser, name: 'Smoke Donor Two', email: emails.donor2, role: 'donor', bloodGroup: 'O-' },
    volunteer: { ...baseUser, name: 'Smoke Volunteer', email: emails.volunteer, role: 'volunteer', bloodGroup: 'A+' },
  };

  const createdUsers = {};
  let requestId = null;

  try {
    for (const [key, doc] of Object.entries(docs)) {
      const insert = await users.insertOne(doc);
      createdUsers[key] = { ...doc, _id: insert.insertedId };
    }
    const tokens = Object.fromEntries(
      Object.entries(createdUsers).map(([key, user]) => [key, tokenFor(user)]),
    );

    // Health & public reads
    check('GET /health returns ok', health.data?.ok === true);
    const publicBefore = await api('GET', '/api/donation-requests/public?limit=5');
    check('GET /api/donation-requests/public is public', publicBefore.status === 200 && Array.isArray(publicBefore.data?.items));
    const summaryBefore = await api('GET', '/api/donation-requests/public/summary');
    check(
      'GET /api/donation-requests/public/summary returns aggregate-only counts',
      summaryBefore.status === 200 &&
        Number.isInteger(summaryBefore.data?.total) &&
        Number.isInteger(summaryBefore.data?.byBloodGroup?.['O+']) &&
        Object.keys(summaryBefore.data || {}).sort().join(',') === 'byBloodGroup,total' &&
        Object.keys(summaryBefore.data.byBloodGroup).sort().join(',') ===
          'A+,A-,AB+,AB-,B+,B-,O+,O-',
    );

    const badSearch = await api('GET', '/api/donors/search?district=Bagerhat');
    check('GET /api/donors/search validates blood group', badSearch.status === 400);
    const search = await api('GET', '/api/donors/search?bloodGroup=O%2B&district=Bagerhat&upazila=Bagerhat%20Sadar');
    check(
      'GET /api/donors/search finds matching active donors',
      search.status === 200 && search.data.items.some((item) => item.email === emails.donor1),
    );

    // Request creation and ownership
    const anonCreate = await api('POST', '/api/donation-requests', { body: sampleRequest });
    check('POST /api/donation-requests requires auth', anonCreate.status === 401);

    const create = await api('POST', '/api/donation-requests', {
      token: tokens.donor1,
      body: { ...sampleRequest, status: 'done', requesterEmail: 'spoof@evil.test' },
    });
    requestId = create.data?.request?.id;
    const summaryAfterCreate = await api('GET', '/api/donation-requests/public/summary');
    check(
      'Public request summary includes newly created pending request without identity fields',
      summaryAfterCreate.status === 200 &&
        summaryAfterCreate.data.total === summaryBefore.data.total + 1 &&
        summaryAfterCreate.data.byBloodGroup['O+'] ===
          summaryBefore.data.byBloodGroup['O+'] + 1 &&
        Object.keys(summaryAfterCreate.data).sort().join(',') === 'byBloodGroup,total' &&
        Object.keys(summaryAfterCreate.data.byBloodGroup).sort().join(',') ===
          'A+,A-,AB+,AB-,B+,B-,O+,O-',
    );
    check(
      'Donor can create a pending request with server-owned identity',
      create.status === 201 &&
        create.data.request.status === 'pending' &&
        create.data.request.requesterEmail === emails.donor1,
    );

    const mine = await api('GET', '/api/donation-requests/my?status=pending&page=1&limit=10', { token: tokens.donor1 });
    check('GET /my returns own filtered requests with pagination', mine.status === 200 && mine.data.items.some((r) => r.id === requestId) && mine.data.total >= 1);

    const recent = await api('GET', '/api/donation-requests/recent?limit=3', { token: tokens.donor1 });
    check('GET /recent returns at most 3 own requests', recent.status === 200 && recent.data.items.length <= 3);

    const summary = await api('GET', '/api/donation-requests/my-summary', { token: tokens.donor1 });
    check('GET /my-summary returns status counts', summary.status === 200 && summary.data.total >= 1 && summary.data.counts.pending >= 1);

    const publicAfter = await api('GET', '/api/donation-requests/public?limit=30');
    check('New pending request appears on public list', publicAfter.status === 200 && publicAfter.data.items.some((r) => r.id === requestId));

    const detail = await api('GET', `/api/donation-requests/${requestId}`, { token: tokens.donor2 });
    check('GET /:id requires auth and returns details', detail.status === 200 && detail.data.request.recipientName === 'Smoke Test Patient');

    // Donate flow
    const selfDonate = await api('PATCH', `/api/donation-requests/${requestId}/donate`, { token: tokens.donor1 });
    check('Owner cannot donate to own request', selfDonate.status === 400);
    const donate = await api('PATCH', `/api/donation-requests/${requestId}/donate`, { token: tokens.donor2 });
    check(
      'Another donor can donate and moves request to inprogress',
      donate.status === 200 &&
        donate.data.request.status === 'inprogress' &&
        donate.data.request.donorEmail === emails.donor2,
    );
    const donateAgain = await api('PATCH', `/api/donation-requests/${requestId}/donate`, { token: tokens.volunteer });
    check('Cannot donate to non-pending request', donateAgain.status === 400);

    const outsiderStatus = await api('PATCH', `/api/donation-requests/${requestId}/status`, {
      token: tokens.donor2,
      body: { status: 'done' },
    });
    check('Non-owner donor cannot change status', outsiderStatus.status === 403);

    const ownerDone = await api('PATCH', `/api/donation-requests/${requestId}/status`, {
      token: tokens.donor1,
      body: { status: 'done' },
    });
    check('Owner can mark in-progress request done', ownerDone.status === 200 && ownerDone.data.request.status === 'done');

    const ownerInvalid = await api('PATCH', `/api/donation-requests/${requestId}/status`, {
      token: tokens.donor1,
      body: { status: 'pending' },
    });
    check('Owner cannot reopen a done request', ownerInvalid.status === 403);

    const volunteerStatus = await api('PATCH', `/api/donation-requests/${requestId}/status`, {
      token: tokens.volunteer,
      body: { status: 'pending' },
    });
    check(
      'Volunteer can update any status and reopening clears donor',
      volunteerStatus.status === 200 &&
        volunteerStatus.data.request.status === 'pending' &&
        volunteerStatus.data.request.donorEmail === '',
    );

    const badStatus = await api('PATCH', `/api/donation-requests/${requestId}/status`, {
      token: tokens.volunteer,
      body: { status: 'archived' },
    });
    check('Invalid status value is rejected', badStatus.status === 400);

    // Edit / access control
    const donorEdit = await api('PUT', `/api/donation-requests/${requestId}`, {
      token: tokens.donor2,
      body: sampleRequest,
    });
    check('Non-owner donor cannot edit request', donorEdit.status === 403);

    const ownerEdit = await api('PUT', `/api/donation-requests/${requestId}`, {
      token: tokens.donor1,
      body: { ...sampleRequest, hospitalName: 'Hemora Updated Hospital' },
    });
    check('Owner can edit request', ownerEdit.status === 200 && ownerEdit.data.request.hospitalName === 'Hemora Updated Hospital');

    const donorAll = await api('GET', '/api/donation-requests', { token: tokens.donor1 });
    check('Donor cannot list all requests', donorAll.status === 403);
    const adminAll = await api('GET', `/api/donation-requests?search=Updated&status=pending&limit=5`, { token: tokens.admin });
    check('Admin can search all requests', adminAll.status === 200 && adminAll.data.items.some((r) => r.id === requestId));

    // Users admin
    const myProfile = await api('GET', '/api/users/me', { token: tokens.volunteer });
    check('GET /api/users/me returns current user', myProfile.status === 200 && myProfile.data.user.role === 'volunteer');

    const donorUsers = await api('GET', '/api/users', { token: tokens.donor1 });
    check('Donor cannot list users', donorUsers.status === 403);

    const userList = await api('GET', `/api/users?search=${encodeURIComponent(runId)}&limit=20`, { token: tokens.admin });
    check('Admin can search users', userList.status === 200 && userList.data.items.length >= 4);

    const block = await api('PATCH', `/api/users/${createdUsers.donor2._id}/status`, {
      token: tokens.admin,
      body: { status: 'blocked' },
    });
    check('Admin can block a user', block.status === 200 && block.data.user.status === 'blocked');

    const blockedMe = await api('GET', '/api/users/me', { token: tokens.donor2 });
    check('Blocked user token is rejected immediately', blockedMe.status === 403);

    const unblock = await api('PATCH', `/api/users/${createdUsers.donor2._id}/status`, {
      token: tokens.admin,
      body: { status: 'active' },
    });
    check('Admin can unblock a user', unblock.status === 200 && unblock.data.user.status === 'active');

    const selfBlock = await api('PATCH', `/api/users/${createdUsers.admin._id}/status`, {
      token: tokens.admin,
      body: { status: 'blocked' },
    });
    check('Admin cannot block self', selfBlock.status === 400);

    const promote = await api('PATCH', `/api/users/${createdUsers.donor2._id}/role`, {
      token: tokens.admin,
      body: { role: 'volunteer' },
    });
    check('Admin can promote donor to volunteer', promote.status === 200 && promote.data.user.role === 'volunteer');

    const nowVolunteer = await api('GET', '/api/donation-requests?limit=1', { token: tokens.donor2 });
    check('Promoted volunteer gains staff access without new token', nowVolunteer.status === 200);

    // Funding
    const funds = await api('GET', '/api/funds?limit=5', { token: tokens.donor1 });
    check('Authenticated donor can view funding ledger', funds.status === 200 && typeof funds.data.totalAmount === 'number');
    const beforeTotal = funds.data.totalAmount;

    const checkout = await api('POST', '/api/funds/checkout', { token: tokens.donor1, body: { amount: 250 } });
    check('Sandbox checkout creates pending fund', checkout.status === 201 && checkout.data.provider === 'sandbox' && checkout.data.url.startsWith('/payment/sandbox'));

    const wrongConfirm = await api('POST', '/api/funds/sandbox-confirm', {
      token: tokens.donor2,
      body: { fundId: checkout.data.fundId },
    });
    check("Cannot confirm another user's sandbox payment", wrongConfirm.status === 403);

    const confirm = await api('POST', '/api/funds/sandbox-confirm', {
      token: tokens.donor1,
      body: { fundId: checkout.data.fundId },
    });
    check('Owner can confirm sandbox payment', confirm.status === 200 && confirm.data.fund.paymentStatus === 'paid');

    const fundDetail = await api('GET', `/api/funds/${checkout.data.fundId}`, { token: tokens.donor1 });
    check('Owner can read own funding record', fundDetail.status === 200 && fundDetail.data.fund.id === checkout.data.fundId);
    const fundDetailOther = await api('GET', `/api/funds/${checkout.data.fundId}`, { token: tokens.donor2 });
    check('Another user cannot read funding record', fundDetailOther.status === 403);

    const fundsAfter = await api('GET', '/api/funds?limit=5', { token: tokens.donor1 });
    check('Funding total increases after payment', fundsAfter.status === 200 && fundsAfter.data.totalAmount === beforeTotal + 250);

    const invalidFund = await api('POST', '/api/funds/checkout', { token: tokens.donor1, body: { amount: 1 } });
    check('Funding amount is validated', invalidFund.status === 400);

    // Stats
    const statsForbidden = await api('GET', '/api/stats', { token: tokens.donor1 });
    check('Donor cannot read dashboard stats', statsForbidden.status === 403);
    const stats = await api('GET', '/api/stats', { token: tokens.admin });
    check(
      'Admin stats include totals and chart buckets',
      stats.status === 200 &&
        stats.data.totals.totalRequests >= 1 &&
        stats.data.charts.daily.length === 7 &&
        stats.data.charts.weekly.length === 8 &&
        stats.data.charts.monthly.length === 12,
    );

    // Contact
    const contact = await api('POST', '/api/contact', {
      body: { name: 'Smoke Tester', email: `smoke-${runId}@hemora.test`, subject: 'Smoke', message: 'Hello from the smoke test script.' },
    });
    check('Public contact form saves message', contact.status === 201 && Boolean(contact.data.contact?.id));
    const contactId = contact.data?.contact?.id;
    const contactForbidden = await api('GET', '/api/contact', { token: tokens.donor1 });
    check('Non-admin cannot read contact messages', contactForbidden.status === 403);
    const contactList = await api('GET', '/api/contact?limit=50', { token: tokens.admin });
    check('Admin can list contact messages', contactList.status === 200 && contactList.data.items.some((m) => m.id === contactId));
    const contactDelete = await api('DELETE', `/api/contact/${contactId}`, { token: tokens.admin });
    check('Admin can delete contact message', contactDelete.status === 200);

    // Delete request
    const deleteForbidden = await api('DELETE', `/api/donation-requests/${requestId}`, { token: tokens.donor2 });
    check('Non-owner cannot delete request', deleteForbidden.status === 403);
    const deleteOk = await api('DELETE', `/api/donation-requests/${requestId}`, { token: tokens.donor1 });
    check('Owner can delete request', deleteOk.status === 200);
    const gone = await api('GET', `/api/donation-requests/${requestId}`, { token: tokens.donor1 });
    check('Deleted request returns 404', gone.status === 404);
    requestId = null;
  } finally {
    const testEmails = Object.values(emails);
    await db.collection('donation_requests').deleteMany({ requesterEmail: { $in: testEmails } });
    await db.collection('funds').deleteMany({ userEmail: { $in: testEmails } });
    await db.collection('contact_messages').deleteMany({ email: `smoke-${runId}@hemora.test` });
    await users.deleteMany({ email: { $in: testEmails } });
    await client.close();
  }

  console.log(`\nHemora API smoke test — ${results.length - failed}/${results.length} passed\n`);
  console.log(results.join('\n'));
  if (failed) {
    console.error(`\n${failed} check(s) failed.`);
    process.exit(1);
  }
  console.log('\nAll checks passed.');
}

main().catch((error) => {
  console.error('Smoke test crashed:', error);
  process.exit(1);
});
