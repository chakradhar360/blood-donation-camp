import express from 'express';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { Camp } from '../models/Camp.js';
import { Slot } from '../models/Slot.js';
import { Booking } from '../models/Booking.js';
import { User } from '../models/User.js';
import { requireAuth, requireRole, requireCampAccess } from '../middleware/auth.js';
import { buildDonorQueueSnapshot, emitCampUpdates } from '../services/deskService.js';
import { initSSEHeaders, registerDonorClient, sendSSEEvent } from '../utils/sse.js';

const router = express.Router();

async function attachSlotsToCamps(camps) {
  if (!camps.length) return [];
  const campIds = camps.map((c) => c._id);
  const [slots, waitlists] = await Promise.all([
    Slot.find({ campId: { $in: campIds } }).sort({ startTime: 1 }).lean(),
    Booking.aggregate([
      { $match: { campId: { $in: campIds }, status: 'waitlisted' } },
      { $group: { _id: '$slotId', count: { $sum: 1 } } },
    ]),
  ]);

  const waitlistMap = new Map(waitlists.map((w) => [String(w._id), w.count]));
  const slotsByCamp = new Map();
  for (const s of slots) {
    const key = String(s.campId);
    if (!slotsByCamp.has(key)) slotsByCamp.set(key, []);
    slotsByCamp.get(key).push({
      ...s,
      availableSeats: Math.max(0, s.capacity - s.bookedCount),
      waitlistCount: waitlistMap.get(String(s._id)) || 0,
    });
  }

  return camps.map((c) => ({
    ...c,
    slots: slotsByCamp.get(String(c._id)) || [],
  }));
}

// Browse camps by date and venue
router.get('/', async (req, res, next) => {
  try {
    const { date, venue, status } = req.query;
    const filter = {};
    if (date) filter.date = String(date).trim();
    if (status) filter.status = String(status).trim();
    if (venue) {
      const rx = new RegExp(String(venue).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ venue: rx }, { city: rx }, { title: rx }];
    }
    const camps = await Camp.find(filter).sort({ date: 1, startTime: 1 }).lean();
    const enriched = await attachSlotsToCamps(camps);
    res.json({ camps: enriched });
  } catch (err) {
    next(err);
  }
});

// Organiser / volunteer camps
router.get('/mine', requireAuth, requireRole('organiser', 'volunteer'), async (req, res, next) => {
  try {
    const camps = await Camp.find({
      $or: [{ organiserId: req.user._id }, { volunteerIds: req.user._id }],
    })
      .sort({ date: 1, startTime: 1 })
      .lean();
    const enriched = await attachSlotsToCamps(camps);
    res.json({ camps: enriched });
  } catch (err) {
    next(err);
  }
});

// Single camp details
router.get('/:id', async (req, res, next) => {
  try {
    const camp = await Camp.findById(req.params.id).lean();
    if (!camp) return res.status(404).json({ error: 'Camp not found' });
    const [enriched] = await attachSlotsToCamps([camp]);
    res.json({ camp: enriched });
  } catch (err) {
    next(err);
  }
});

// Donor live queue SSE stream for a camp (non-personal queue numbers + pause state)
router.get('/:id/queue-stream', async (req, res, next) => {
  try {
    const snapshot = await buildDonorQueueSnapshot(req.params.id);
    if (!snapshot) return res.status(404).json({ error: 'Camp not found' });

    initSSEHeaders(res);
    sendSSEEvent(res, 'queue_update', snapshot);
    registerDonorClient(req.params.id, res);
  } catch (err) {
    next(err);
  }
});

// Create a new camp with slots (organiser only)
router.post('/', requireAuth, requireRole('organiser'), async (req, res, next) => {
  const session = await mongoose.startSession();
  try {
    const { title, venue, city = 'Bengaluru', date, startTime = '09:00', endTime = '17:00', description = '', slots = [] } = req.body || {};
    if (!title || !venue || !date || !Array.isArray(slots) || slots.length === 0) {
      return res.status(400).json({ error: 'Title, venue, date, and at least one slot are required' });
    }

    let createdCamp = null;
    let createdSlots = [];

    await session.withTransaction(async () => {
      const [camp] = await Camp.create(
        [
          {
            title: String(title).trim(),
            venue: String(venue).trim(),
            city: String(city).trim(),
            date: String(date).trim(),
            startTime,
            endTime,
            description: String(description).trim(),
            organiserId: req.user._id,
          },
        ],
        { session }
      );
      createdCamp = camp;

      const slotDocs = slots.map((s) => ({
        campId: camp._id,
        label: String(s.label || `${s.startTime} – ${s.endTime}`).trim(),
        startTime: String(s.startTime).trim(),
        endTime: String(s.endTime).trim(),
        capacity: Math.max(1, Number(s.capacity) || 10),
        bookedCount: 0,
      }));
      createdSlots = await Slot.insertMany(slotDocs, { session });
    });

    res.status(201).json({
      camp: {
        ...createdCamp.toObject(),
        slots: createdSlots.map((s) => ({
          ...s.toObject(),
          availableSeats: s.capacity,
          waitlistCount: 0,
        })),
      },
    });
  } catch (err) {
    next(err);
  } finally {
    await session.endSession();
  }
});

// Assign or create a volunteer for a camp (camp organiser only)
router.post('/:id/volunteers', requireAuth, requireRole('organiser'), requireCampAccess({ allowVolunteer: false }), async (req, res, next) => {
  try {
    const { email, name, password } = req.body || {};
    if (!email) {
      return res.status(400).json({ error: 'Volunteer email is required' });
    }
    const normalizedEmail = String(email).toLowerCase().trim();
    let user = await User.findOne({ email: normalizedEmail });

    if (!user) {
      if (!name || !password) {
        return res.status(400).json({ error: 'Name and password are required to create a new volunteer account' });
      }
      const passwordHash = await bcrypt.hash(String(password), 10);
      user = await User.create({
        name: String(name).trim(),
        email: normalizedEmail,
        passwordHash,
        role: 'volunteer',
      });
    } else if (user.role === 'donor') {
      user.role = 'volunteer';
      await user.save();
    }

    await Camp.updateOne(
      { _id: req.camp._id },
      { $addToSet: { volunteerIds: user._id } }
    );

    await emitCampUpdates(req.camp._id);
    res.status(201).json({
      volunteer: { _id: user._id, name: user.name, email: user.email, role: user.role },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
