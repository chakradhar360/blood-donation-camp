import { Camp } from '../models/Camp.js';
import { Slot } from '../models/Slot.js';
import { Booking } from '../models/Booking.js';
import { User } from '../models/User.js';
import { broadcastToDesk, broadcastToDonors } from '../utils/sse.js';

function formatBookingForDesk(b, slotMap) {
  const slot = slotMap.get(String(b.slotId));
  const donorName = b.isWalkIn
    ? b.walkInName || 'Walk-in Donor'
    : b.donorId?.name || 'Donor';
  const donorBloodGroup = b.isWalkIn
    ? b.walkInBloodGroup || 'Unknown'
    : b.donorId?.bloodGroup || 'Unknown';
  const donorPhone = b.isWalkIn
    ? b.walkInPhone || ''
    : b.donorId?.phone || '';

  return {
    _id: b._id,
    bookingRef: b.bookingRef,
    status: b.status,
    isWalkIn: b.isWalkIn,
    donorName,
    donorBloodGroup,
    donorPhone,
    slotId: b.slotId,
    slotLabel: slot ? slot.label : '',
    queueNumber: b.queueNumber,
    checkedInAt: b.checkedInAt,
    checkedInByName: b.checkedInBy?.name || null,
    calledAt: b.calledAt,
    completedAt: b.completedAt,
    createdAt: b.createdAt,
  };
}

export async function buildDeskSnapshot(campId) {
  const camp = await Camp.findById(campId).lean();
  if (!camp) return null;

  const [slots, bookings, volunteers] = await Promise.all([
    Slot.find({ campId }).sort({ startTime: 1 }).lean(),
    Booking.find({ campId, status: { $ne: 'cancelled' } })
      .populate('donorId', 'name email phone bloodGroup')
      .populate('checkedInBy', 'name role')
      .sort({ queueNumber: 1, createdAt: 1 })
      .lean(),
    camp.volunteerIds?.length
      ? User.find({ _id: { $in: camp.volunteerIds } }).select('name email role').lean()
      : Promise.resolve([]),
  ]);

  const slotMap = new Map(slots.map((s) => [String(s._id), s]));
  const waitlistBySlot = new Map();
  for (const b of bookings) {
    if (b.status === 'waitlisted') {
      const key = String(b.slotId);
      waitlistBySlot.set(key, (waitlistBySlot.get(key) || 0) + 1);
    }
  }

  const slotSummaries = slots.map((s) => ({
    _id: s._id,
    label: s.label,
    startTime: s.startTime,
    endTime: s.endTime,
    capacity: s.capacity,
    bookedCount: s.bookedCount,
    availableSeats: Math.max(0, s.capacity - s.bookedCount),
    waitlistCount: waitlistBySlot.get(String(s._id)) || 0,
  }));

  const waitingQueue = [];
  let currentlyServing = null;
  const completedList = [];
  let confirmedBookings = 0;
  let arrivals = 0;
  let completed = 0;
  let noShows = 0;
  let waitlisted = 0;
  let walkInCount = 0;

  const hourCounts = new Map();
  let totalWaitMs = 0;
  let waitSamples = 0;

  for (const b of bookings) {
    if (b.status === 'waitlisted') {
      waitlisted += 1;
      continue;
    }

    // Active non-waitlisted booking counts toward confirmed/occupied
    confirmedBookings += 1;
    if (b.isWalkIn) walkInCount += 1;

    const slot = slotMap.get(String(b.slotId));
    if (slot) {
      hourCounts.set(slot.label, (hourCounts.get(slot.label) || 0) + 1);
    }

    if (b.status === 'confirmed') {
      if (camp.status === 'closed') noShows += 1;
    } else if (b.status === 'checked_in') {
      arrivals += 1;
      waitingQueue.push(formatBookingForDesk(b, slotMap));
    } else if (b.status === 'serving') {
      arrivals += 1;
      currentlyServing = formatBookingForDesk(b, slotMap);
    } else if (b.status === 'completed') {
      arrivals += 1;
      completed += 1;
      completedList.push(formatBookingForDesk(b, slotMap));
    }

    if (b.checkedInAt && b.calledAt) {
      const diff = new Date(b.calledAt).getTime() - new Date(b.checkedInAt).getTime();
      if (diff >= 0) {
        totalWaitMs += diff;
        waitSamples += 1;
      }
    }
  }

  let busiestHour = null;
  for (const [label, count] of hourCounts.entries()) {
    if (!busiestHour || count > busiestHour.count) {
      busiestHour = { label, count };
    }
  }

  const averageWaitMinutes =
    waitSamples > 0 ? Math.round((totalWaitMs / waitSamples / 60000) * 10) / 10 : null;

  return {
    camp: {
      _id: camp._id,
      title: camp.title,
      venue: camp.venue,
      city: camp.city,
      date: camp.date,
      startTime: camp.startTime,
      endTime: camp.endTime,
      description: camp.description,
      status: camp.status,
      checkInPaused: camp.checkInPaused,
      pauseMessage: camp.pauseMessage,
      nextQueueNumber: camp.nextQueueNumber,
      nowServingNumber: camp.nowServingNumber,
      closedAt: camp.closedAt,
      organiserId: camp.organiserId,
    },
    volunteers,
    slots: slotSummaries,
    waitingQueue,
    currentlyServing,
    completedList: completedList.slice(-20).reverse(),
    counts: {
      confirmedBookings,
      arrivals,
      completed,
      waitingInQueue: waitingQueue.length,
      noShows,
      waitlisted,
      walkInCount,
    },
    analytics: {
      busiestHour,
      walkInCount,
      averageWaitMinutes,
      waitSamples,
    },
  };
}

export async function buildDonorQueueSnapshot(campId) {
  const camp = await Camp.findById(campId).lean();
  if (!camp) return null;

  const waiting = await Booking.find({ campId, status: 'checked_in' })
    .select('queueNumber')
    .sort({ queueNumber: 1 })
    .lean();

  return {
    campId: String(camp._id),
    status: camp.status,
    checkInPaused: camp.checkInPaused,
    pauseMessage: camp.pauseMessage,
    nowServingNumber: camp.nowServingNumber,
    waitingQueueNumbers: waiting.map((w) => w.queueNumber).filter((n) => n != null),
  };
}

export async function emitCampUpdates(campId) {
  const [deskSnapshot, donorSnapshot] = await Promise.all([
    buildDeskSnapshot(campId),
    buildDonorQueueSnapshot(campId),
  ]);
  if (deskSnapshot) {
    broadcastToDesk(campId, 'desk_snapshot', deskSnapshot);
  }
  if (donorSnapshot) {
    broadcastToDonors(campId, 'queue_update', donorSnapshot);
  }
}
