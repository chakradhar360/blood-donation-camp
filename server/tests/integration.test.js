import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../src/app.js';
import { User } from '../src/models/User.js';
import { Camp } from '../src/models/Camp.js';
import { Slot } from '../src/models/Slot.js';
import { Booking } from '../src/models/Booking.js';
import { seedDatabase } from '../src/seed.js';

let replSet;
let server;
let baseUrl;

async function api(path, { method = 'GET', body, cookie } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers['Cookie'] = cookie;

  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const setCookie = res.headers.get('set-cookie');
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await res.json()
    : await res.arrayBuffer();

  return { status: res.status, data, cookie: setCookie ? setCookie.split(';')[0] : cookie };
}

async function registerAndLogin(name, email, password = 'Password123!') {
  const res = await api('/api/auth/register', {
    method: 'POST',
    body: { name, email, password, bloodGroup: 'O+' },
  });
  assert.equal(res.status, 201);
  return { user: res.data.user, cookie: res.cookie };
}

async function createUserWithRole(name, email, role) {
  const reg = await registerAndLogin(name, email);
  await User.updateOne({ _id: reg.user._id }, { $set: { role } });
  const login = await api('/api/auth/login', {
    method: 'POST',
    body: { email, password: 'Password123!' },
  });
  assert.equal(login.status, 200);
  return { user: login.data.user, cookie: login.cookie };
}

describe('Blood Camp Organiser Integration Tests (MongoDB Replica Set)', () => {
  before(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
    const uri = replSet.getUri();
    await mongoose.connect(uri);

    const app = createApp();
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
    if (replSet) await replSet.stop();
  });

  beforeEach(async () => {
    await Promise.all([
      User.deleteMany({}),
      Camp.deleteMany({}),
      Slot.deleteMany({}),
      Booking.deleteMany({}),
    ]);
  });

  it('prevents overbooking when two donors request the last seat simultaneously', async () => {
    const org = await createUserWithRole('Org', 'org1@test.in', 'organiser');
    const d1 = await registerAndLogin('Donor 1', 'd1@test.in');
    const d2 = await registerAndLogin('Donor 2', 'd2@test.in');

    const campRes = await api('/api/camps', {
      method: 'POST',
      cookie: org.cookie,
      body: {
        title: 'Last Seat Camp',
        venue: 'RV Campus',
        date: '2026-12-15',
        slots: [{ label: '10-11 AM', startTime: '10:00', endTime: '11:00', capacity: 1 }],
      },
    });
    assert.equal(campRes.status, 201);
    const campId = campRes.data.camp._id;
    const slotId = campRes.data.camp.slots[0]._id;

    const [r1, r2] = await Promise.all([
      api('/api/bookings', { method: 'POST', cookie: d1.cookie, body: { campId, slotId } }),
      api('/api/bookings', { method: 'POST', cookie: d2.cookie, body: { campId, slotId } }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    assert.deepEqual(statuses, [201, 409]);

    const slot = await Slot.findById(slotId);
    assert.equal(slot.bookedCount, 1);
  });

  it('enforces one active booking per donor per camp and allows rebooking after cancel', async () => {
    const org = await createUserWithRole('Org', 'org2@test.in', 'organiser');
    const d1 = await registerAndLogin('Donor 1', 'd1b@test.in');

    const campRes = await api('/api/camps', {
      method: 'POST',
      cookie: org.cookie,
      body: {
        title: 'Unique Index Camp',
        venue: 'Hall A',
        date: '2026-12-15',
        slots: [
          { label: '09-10 AM', startTime: '09:00', endTime: '10:00', capacity: 5 },
          { label: '10-11 AM', startTime: '10:00', endTime: '11:00', capacity: 5 },
        ],
      },
    });
    const campId = campRes.data.camp._id;
    const [slot1, slot2] = campRes.data.camp.slots;

    const b1 = await api('/api/bookings', {
      method: 'POST',
      cookie: d1.cookie,
      body: { campId, slotId: slot1._id },
    });
    assert.equal(b1.status, 201);

    const bDup = await api('/api/bookings', {
      method: 'POST',
      cookie: d1.cookie,
      body: { campId, slotId: slot2._id },
    });
    assert.equal(bDup.status, 409);
    assert.equal(bDup.data.code, 'DUPLICATE_ACTIVE_BOOKING');

    const cancel = await api(`/api/bookings/${b1.data.booking._id}/cancel`, {
      method: 'POST',
      cookie: d1.cookie,
    });
    assert.equal(cancel.status, 200);

    const bRebook = await api('/api/bookings', {
      method: 'POST',
      cookie: d1.cookie,
      body: { campId, slotId: slot2._id },
    });
    assert.equal(bRebook.status, 201);
  });

  it('promotes the earliest waitlisted donor on cancellation', async () => {
    const org = await createUserWithRole('Org', 'org3@test.in', 'organiser');
    const d1 = await registerAndLogin('Donor 1', 'w1@test.in');
    const d2 = await registerAndLogin('Donor 2', 'w2@test.in');
    const d3 = await registerAndLogin('Donor 3', 'w3@test.in');

    const campRes = await api('/api/camps', {
      method: 'POST',
      cookie: org.cookie,
      body: {
        title: 'Waitlist Camp',
        venue: 'Auditorium',
        date: '2026-12-15',
        slots: [{ label: '09-10 AM', startTime: '09:00', endTime: '10:00', capacity: 1 }],
      },
    });
    const campId = campRes.data.camp._id;
    const slotId = campRes.data.camp.slots[0]._id;

    const b1 = await api('/api/bookings', { method: 'POST', cookie: d1.cookie, body: { campId, slotId } });
    assert.equal(b1.data.booking.status, 'confirmed');

    const b2 = await api('/api/bookings', {
      method: 'POST',
      cookie: d2.cookie,
      body: { campId, slotId, joinWaitlist: true },
    });
    assert.equal(b2.data.booking.status, 'waitlisted');

    const b3 = await api('/api/bookings', {
      method: 'POST',
      cookie: d3.cookie,
      body: { campId, slotId, joinWaitlist: true },
    });
    assert.equal(b3.data.booking.status, 'waitlisted');

    const cancelRes = await api(`/api/bookings/${b1.data.booking._id}/cancel`, {
      method: 'POST',
      cookie: d1.cookie,
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.data.promotedWaitlist, true);

    const b2Updated = await Booking.findById(b2.data.booking._id);
    const b3Updated = await Booking.findById(b3.data.booking._id);
    assert.equal(b2Updated.status, 'confirmed');
    assert.equal(b3Updated.status, 'waitlisted');
  });

  it('handles simultaneous duplicate check-in idempotently with same queue number', async () => {
    const org = await createUserWithRole('Org', 'org4@test.in', 'organiser');
    const d1 = await registerAndLogin('Donor 1', 'ci1@test.in');

    const campRes = await api('/api/camps', {
      method: 'POST',
      cookie: org.cookie,
      body: {
        title: 'Checkin Race Camp',
        venue: 'Campus',
        date: '2026-12-15',
        slots: [{ label: '10-11 AM', startTime: '10:00', endTime: '11:00', capacity: 5 }],
      },
    });
    const campId = campRes.data.camp._id;
    const slotId = campRes.data.camp.slots[0]._id;

    const b1 = await api('/api/bookings', {
      method: 'POST',
      cookie: d1.cookie,
      body: { campId, slotId },
    });
    const qrToken = b1.data.booking.qrToken;

    const [c1, c2] = await Promise.all([
      api(`/api/desk/${campId}/checkin`, { method: 'POST', cookie: org.cookie, body: { qrToken } }),
      api(`/api/desk/${campId}/checkin`, { method: 'POST', cookie: org.cookie, body: { qrToken } }),
    ]);

    assert.equal(c1.status, 200);
    assert.equal(c2.status, 200);
    assert.equal(c1.data.queueNumber, 1);
    assert.equal(c2.data.queueNumber, 1);

    const alreadyFlags = [c1.data.alreadyCheckedIn, c2.data.alreadyCheckedIn].sort();
    assert.deepEqual(alreadyFlags, [false, true]);

    const camp = await Camp.findById(campId);
    assert.equal(camp.nextQueueNumber, 1);
  });

  it('blocks access by the wrong organiser and rejects passes from another camp', async () => {
    const org1 = await createUserWithRole('Org 1', 'o1@test.in', 'organiser');
    const org2 = await createUserWithRole('Org 2', 'o2@test.in', 'organiser');
    const donor = await registerAndLogin('Donor', 'donor@test.in');

    const camp1Res = await api('/api/camps', {
      method: 'POST',
      cookie: org1.cookie,
      body: {
        title: 'Camp One',
        venue: 'V1',
        date: '2026-12-15',
        slots: [{ label: '10-11 AM', startTime: '10:00', endTime: '11:00', capacity: 5 }],
      },
    });
    const camp2Res = await api('/api/camps', {
      method: 'POST',
      cookie: org2.cookie,
      body: {
        title: 'Camp Two',
        venue: 'V2',
        date: '2026-12-15',
        slots: [{ label: '10-11 AM', startTime: '10:00', endTime: '11:00', capacity: 5 }],
      },
    });

    const camp1Id = camp1Res.data.camp._id;
    const camp2Id = camp2Res.data.camp._id;

    // Wrong organiser tries to access Camp 1 desk
    const wrongSnap = await api(`/api/desk/${camp1Id}/snapshot`, { cookie: org2.cookie });
    assert.equal(wrongSnap.status, 403);

    const wrongStream = await api(`/api/desk/${camp1Id}/stream`, { cookie: org2.cookie });
    assert.equal(wrongStream.status, 403);

    // Donor books Camp 1, Org 2 tries to scan it at Camp 2
    const b1 = await api('/api/bookings', {
      method: 'POST',
      cookie: donor.cookie,
      body: { campId: camp1Id, slotId: camp1Res.data.camp.slots[0]._id },
    });
    const wrongCampScan = await api(`/api/desk/${camp2Id}/checkin`, {
      method: 'POST',
      cookie: org2.cookie,
      body: { bookingRef: b1.data.booking.bookingRef },
    });
    assert.equal(wrongCampScan.status, 400);
    assert.equal(wrongCampScan.data.code, 'WRONG_CAMP');
  });

  it('supports reschedule, walk-in, pause/resume, call-next, complete-visit, PDF certificate, and camp closure', async () => {
    const org = await createUserWithRole('Org', 'fullorg@test.in', 'organiser');
    const donor = await registerAndLogin('Donor', 'fulldonor@test.in');

    const campRes = await api('/api/camps', {
      method: 'POST',
      cookie: org.cookie,
      body: {
        title: 'Full Flow Camp',
        venue: 'Bengaluru',
        date: '2026-12-15',
        slots: [
          { label: '10-11 AM', startTime: '10:00', endTime: '11:00', capacity: 2 },
          { label: '11-12 PM', startTime: '11:00', endTime: '12:00', capacity: 2 },
        ],
      },
    });
    const campId = campRes.data.camp._id;
    const [slot1, slot2] = campRes.data.camp.slots;

    const b = await api('/api/bookings', {
      method: 'POST',
      cookie: donor.cookie,
      body: { campId, slotId: slot1._id },
    });
    assert.equal(b.status, 201);

    // Reschedule to slot2
    const resched = await api(`/api/bookings/${b.data.booking._id}/reschedule`, {
      method: 'POST',
      cookie: donor.cookie,
      body: { newSlotId: slot2._id },
    });
    assert.equal(resched.status, 200);
    assert.equal(String(resched.data.booking.slotId), String(slot2._id));

    // Pause check-in
    const pause = await api(`/api/desk/${campId}/pause`, {
      method: 'POST',
      cookie: org.cookie,
      body: { paused: true, message: 'Check-in resumes at 11:30 AM.' },
    });
    assert.equal(pause.status, 200);

    const blockedCheckin = await api(`/api/desk/${campId}/checkin`, {
      method: 'POST',
      cookie: org.cookie,
      body: { bookingRef: b.data.booking.bookingRef },
    });
    assert.equal(blockedCheckin.status, 409);
    assert.equal(blockedCheckin.data.code, 'CHECKIN_PAUSED');

    // Resume check-in
    await api(`/api/desk/${campId}/pause`, {
      method: 'POST',
      cookie: org.cookie,
      body: { paused: false },
    });

    const okCheckin = await api(`/api/desk/${campId}/checkin`, {
      method: 'POST',
      cookie: org.cookie,
      body: { bookingRef: b.data.booking.bookingRef },
    });
    assert.equal(okCheckin.status, 200);
    assert.equal(okCheckin.data.queueNumber, 1);

    // Walk-in
    const walkin = await api(`/api/desk/${campId}/walkin`, {
      method: 'POST',
      cookie: org.cookie,
      body: { name: 'Walk-in Priya', phone: '9999999999', bloodGroup: 'B+', slotId: slot1._id },
    });
    assert.equal(walkin.status, 201);
    assert.equal(walkin.data.queueNumber, 2);

    // Call next + complete visit
    const call1 = await api(`/api/desk/${campId}/call-next`, { method: 'POST', cookie: org.cookie });
    assert.equal(call1.status, 200);
    assert.equal(call1.data.booking.queueNumber, 1);

    const comp1 = await api(`/api/desk/${campId}/complete-visit`, { method: 'POST', cookie: org.cookie });
    assert.equal(comp1.status, 200);

    // Download PDF certificate
    const cert = await api(`/api/bookings/${b.data.booking._id}/certificate`, { cookie: donor.cookie });
    assert.equal(cert.status, 200);
    assert.ok(cert.data.byteLength > 500);

    // Close camp
    const close = await api(`/api/desk/${campId}/close`, { method: 'POST', cookie: org.cookie });
    assert.equal(close.status, 200);
    assert.equal(close.data.camp.status, 'closed');
    assert.equal(close.data.counts.completed, 1);
    assert.equal(close.data.counts.arrivals, 2);
  });

  it('runs seedDatabase idempotently without duplicating data', async () => {
    await seedDatabase();
    await seedDatabase();

    const camps = await Camp.find({});
    const demoBooking = await Booking.findOne({ bookingRef: 'BDC-DEMO01' });
    assert.equal(camps.length, 2);
    assert.ok(demoBooking);
    assert.equal(demoBooking.status, 'confirmed');
  });
});
