import express from 'express';
import mongoose from 'mongoose';
import PDFDocument from 'pdfkit';
import { Camp } from '../models/Camp.js';
import { Slot } from '../models/Slot.js';
import { Booking } from '../models/Booking.js';
import { requireAuth } from '../middleware/auth.js';
import { generateBookingRef, generateQrToken, formatQueueNumber } from '../utils/tokens.js';
import { emitCampUpdates } from '../services/deskService.js';

const router = express.Router();

async function enrichBookingPass(booking) {
  const [camp, slot, waitingBefore, waitlistAhead] = await Promise.all([
    Camp.findById(booking.campId).lean(),
    Slot.findById(booking.slotId).lean(),
    booking.status === 'checked_in' && booking.queueNumber != null
      ? Booking.countDocuments({
          campId: booking.campId,
          status: 'checked_in',
          queueNumber: { $lt: booking.queueNumber },
        })
      : Promise.resolve(0),
    booking.status === 'waitlisted'
      ? Booking.countDocuments({
          slotId: booking.slotId,
          status: 'waitlisted',
          createdAt: { $lt: booking.createdAt },
        })
      : Promise.resolve(0),
  ]);

  return {
    ...booking,
    camp,
    slot,
    peopleAhead: booking.status === 'checked_in' ? waitingBefore : null,
    waitlistPosition: booking.status === 'waitlisted' ? waitlistAhead + 1 : null,
  };
}

// List logged-in donor's bookings
router.get('/mine', requireAuth, async (req, res, next) => {
  try {
    const bookings = await Booking.find({ donorId: req.user._id })
      .sort({ createdAt: -1 })
      .lean();
    const enriched = await Promise.all(bookings.map(enrichBookingPass));
    res.json({ bookings: enriched });
  } catch (err) {
    next(err);
  }
});

// Get single booking pass
router.get('/:id', requireAuth, async (req, res, next) => {
  try {
    const booking = await Booking.findById(req.params.id).lean();
    if (!booking) return res.status(404).json({ error: 'Booking not found' });

    const isOwner = booking.donorId && String(booking.donorId) === String(req.user._id);
    if (!isOwner && req.user.role === 'donor') {
      return res.status(403).json({ error: 'Access denied' });
    }
    const enriched = await enrichBookingPass(booking);
    res.json({ booking: enriched });
  } catch (err) {
    next(err);
  }
});

// Book a slot (or join waitlist if full)
router.post('/', requireAuth, async (req, res, next) => {
  const session = await mongoose.startSession();
  try {
    const { campId, slotId, joinWaitlist = false } = req.body || {};
    if (!campId || !slotId) {
      return res.status(400).json({ error: 'campId and slotId are required' });
    }

    let createdBooking = null;
    let outcomeError = null;

    await session.withTransaction(async () => {
      const camp = await Camp.findById(campId).session(session);
      if (!camp) {
        outcomeError = { status: 404, body: { error: 'Camp not found' } };
        return;
      }
      if (camp.status !== 'open') {
        outcomeError = { status: 400, body: { error: 'This camp is closed for bookings' } };
        return;
      }

      const slotExists = await Slot.findOne({ _id: slotId, campId }).session(session);
      if (!slotExists) {
        outcomeError = { status: 404, body: { error: 'Slot not found for this camp' } };
        return;
      }

      // Conditional atomic seat allocation in MongoDB
      const allocatedSlot = await Slot.findOneAndUpdate(
        {
          _id: slotId,
          campId,
          $expr: { $lt: ['$bookedCount', '$capacity'] },
        },
        { $inc: { bookedCount: 1 } },
        { new: true, session }
      );

      if (!allocatedSlot && !joinWaitlist) {
        outcomeError = {
          status: 409,
          body: { error: 'This slot is full', code: 'SLOT_FULL', canWaitlist: true },
        };
        return;
      }

      const status = allocatedSlot ? 'confirmed' : 'waitlisted';
      const [booking] = await Booking.create(
        [
          {
            campId,
            slotId,
            donorId: req.user._id,
            bookingRef: generateBookingRef(),
            qrToken: generateQrToken(),
            status,
            isActive: true,
          },
        ],
        { session }
      );
      createdBooking = booking;
    });

    if (outcomeError) {
      return res.status(outcomeError.status).json(outcomeError.body);
    }

    await emitCampUpdates(campId);
    const enriched = await enrichBookingPass(createdBooking.toObject());
    res.status(201).json({ booking: enriched });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({
        error: 'You already have an active booking for this camp',
        code: 'DUPLICATE_ACTIVE_BOOKING',
      });
    }
    next(err);
  } finally {
    await session.endSession();
  }
});

// Cancel a booking before check-in; promotes earliest waitlisted donor if confirmed
router.post('/:id/cancel', requireAuth, async (req, res, next) => {
  const session = await mongoose.startSession();
  try {
    let campIdToEmit = null;
    let promotedDonorId = null;
    let outcomeError = null;
    let updatedBooking = null;

    await session.withTransaction(async () => {
      const booking = await Booking.findById(req.params.id).session(session);
      if (!booking) {
        outcomeError = { status: 404, body: { error: 'Booking not found' } };
        return;
      }
      if (!booking.donorId || String(booking.donorId) !== String(req.user._id)) {
        outcomeError = { status: 403, body: { error: 'You can only cancel your own booking' } };
        return;
      }
      if (!['confirmed', 'waitlisted'].includes(booking.status)) {
        outcomeError = {
          status: 400,
          body: { error: 'Only confirmed or waitlisted bookings can be cancelled before check-in' },
        };
        return;
      }

      const wasConfirmed = booking.status === 'confirmed';
      booking.status = 'cancelled';
      booking.isActive = false;
      await booking.save({ session });
      updatedBooking = booking;
      campIdToEmit = booking.campId;

      if (wasConfirmed) {
        const nextWaitlisted = await Booking.findOne({
          slotId: booking.slotId,
          status: 'waitlisted',
        })
          .sort({ createdAt: 1, _id: 1 })
          .session(session);

        if (nextWaitlisted) {
          nextWaitlisted.status = 'confirmed';
          await nextWaitlisted.save({ session });
          promotedDonorId = nextWaitlisted.donorId;
        } else {
          await Slot.updateOne(
            { _id: booking.slotId, bookedCount: { $gt: 0 } },
            { $inc: { bookedCount: -1 } },
            { session }
          );
        }
      }
    });

    if (outcomeError) {
      return res.status(outcomeError.status).json(outcomeError.body);
    }

    if (campIdToEmit) {
      await emitCampUpdates(campIdToEmit);
    }

    res.json({
      booking: updatedBooking,
      promotedWaitlist: Boolean(promotedDonorId),
    });
  } catch (err) {
    next(err);
  } finally {
    await session.endSession();
  }
});

// Reschedule a confirmed booking to another slot in the same camp
router.post('/:id/reschedule', requireAuth, async (req, res, next) => {
  const session = await mongoose.startSession();
  try {
    const { newSlotId } = req.body || {};
    if (!newSlotId) {
      return res.status(400).json({ error: 'newSlotId is required' });
    }

    let campIdToEmit = null;
    let outcomeError = null;
    let updatedBooking = null;

    await session.withTransaction(async () => {
      const booking = await Booking.findById(req.params.id).session(session);
      if (!booking) {
        outcomeError = { status: 404, body: { error: 'Booking not found' } };
        return;
      }
      if (!booking.donorId || String(booking.donorId) !== String(req.user._id)) {
        outcomeError = { status: 403, body: { error: 'You can only reschedule your own booking' } };
        return;
      }
      if (booking.status !== 'confirmed') {
        outcomeError = {
          status: 400,
          body: { error: 'Only confirmed bookings can be rescheduled' },
        };
        return;
      }
      if (String(booking.slotId) === String(newSlotId)) {
        outcomeError = { status: 400, body: { error: 'You are already booked in this slot' } };
        return;
      }

      const camp = await Camp.findById(booking.campId).session(session);
      if (!camp || camp.status !== 'open') {
        outcomeError = { status: 400, body: { error: 'Camp is closed for rescheduling' } };
        return;
      }

      // Atomically claim seat in new slot; if full, keep original booking intact
      const newSlot = await Slot.findOneAndUpdate(
        {
          _id: newSlotId,
          campId: booking.campId,
          $expr: { $lt: ['$bookedCount', '$capacity'] },
        },
        { $inc: { bookedCount: 1 } },
        { new: true, session }
      );

      if (!newSlot) {
        outcomeError = {
          status: 409,
          body: {
            error: 'New slot is full. Your original booking has been kept.',
            code: 'NEW_SLOT_FULL',
          },
        };
        return;
      }

      const oldSlotId = booking.slotId;
      booking.slotId = newSlot._id;
      await booking.save({ session });
      updatedBooking = booking;
      campIdToEmit = booking.campId;

      // Release old slot seat or promote earliest waitlisted donor on old slot
      const nextWaitlisted = await Booking.findOne({
        slotId: oldSlotId,
        status: 'waitlisted',
      })
        .sort({ createdAt: 1, _id: 1 })
        .session(session);

      if (nextWaitlisted) {
        nextWaitlisted.status = 'confirmed';
        await nextWaitlisted.save({ session });
      } else {
        await Slot.updateOne(
          { _id: oldSlotId, bookedCount: { $gt: 0 } },
          { $inc: { bookedCount: -1 } },
          { session }
        );
      }
    });

    if (outcomeError) {
      return res.status(outcomeError.status).json(outcomeError.body);
    }

    if (campIdToEmit) {
      await emitCampUpdates(campIdToEmit);
    }

    const enriched = await enrichBookingPass(updatedBooking.toObject());
    res.json({ booking: enriched });
  } catch (err) {
    next(err);
  } finally {
    await session.endSession();
  }
});

// Download personalised PDF attendance certificate after visit completion
router.get('/:id/certificate', requireAuth, async (req, res, next) => {
  try {
    const booking = await Booking.findById(req.params.id)
      .populate('donorId', 'name email bloodGroup')
      .lean();
    if (!booking) return res.status(404).json({ error: 'Booking not found' });

    const isOwner = booking.donorId && String(booking.donorId._id) === String(req.user._id);
    if (!isOwner && req.user.role === 'donor') {
      return res.status(403).json({ error: 'Access denied' });
    }
    if (booking.status !== 'completed') {
      return res.status(400).json({ error: 'Certificate is available after visit completion' });
    }

    const [camp, slot] = await Promise.all([
      Camp.findById(booking.campId).lean(),
      Slot.findById(booking.slotId).lean(),
    ]);

    const donorName = booking.isWalkIn
      ? booking.walkInName || 'Donor'
      : booking.donorId?.name || req.user.name;

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="certificate-${booking.bookingRef}.pdf"`
    );

    const doc = new PDFDocument({ size: 'A4', margin: 56 });
    doc.pipe(res);

    // Warm border
    doc.rect(28, 28, doc.page.width - 56, doc.page.height - 56).lineWidth(2).stroke('#9B1C1C');
    doc.rect(36, 36, doc.page.width - 72, doc.page.height - 72).lineWidth(0.75).stroke('#D6C7B8');

    doc.moveDown(2);
    doc
      .fillColor('#9B1C1C')
      .fontSize(12)
      .font('Helvetica-Bold')
      .text('SIMPLE BLOOD DONATION CAMP ORGANISER', { align: 'center', characterSpacing: 1.5 });

    doc.moveDown(0.8);
    doc
      .fillColor('#1E1E1E')
      .fontSize(28)
      .font('Helvetica-Bold')
      .text('Certificate of Attendance', { align: 'center' });

    doc.moveDown(1.5);
    doc
      .fillColor('#4A4A4A')
      .fontSize(13)
      .font('Helvetica')
      .text('This is to certify that', { align: 'center' });

    doc.moveDown(0.6);
    doc
      .fillColor('#1E1E1E')
      .fontSize(24)
      .font('Helvetica-Bold')
      .text(donorName, { align: 'center' });

    doc.moveDown(0.8);
    doc
      .fillColor('#4A4A4A')
      .fontSize(13)
      .font('Helvetica')
      .text(
        `attended and completed their visit at ${camp?.title || 'Blood Donation Camp'}`,
        { align: 'center' }
      );

    doc.moveDown(0.4);
    doc
      .fillColor('#4A4A4A')
      .fontSize(12)
      .text(`Venue: ${camp?.venue || ''} (${camp?.city || ''})`, { align: 'center' });

    doc.moveDown(0.3);
    doc
      .text(`Date: ${camp?.date || ''}  |  Slot: ${slot?.label || ''} (IST)`, {
        align: 'center',
      });

    doc.moveDown(2);
    doc
      .fillColor('#1E1E1E')
      .fontSize(11)
      .font('Helvetica-Bold')
      .text(`Booking Reference: ${booking.bookingRef}`, { align: 'center' });
    doc
      .font('Helvetica')
      .text(`Queue Number: #${formatQueueNumber(booking.queueNumber)}`, { align: 'center' });

    if (booking.completedAt) {
      const completedIST = new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(booking.completedAt));
      doc.moveDown(0.3);
      doc.text(`Completed At: ${completedIST} IST`, { align: 'center' });
    }

    doc.moveDown(3);
    doc
      .fillColor('#7A7A7A')
      .fontSize(10)
      .text(
        'Note: This certificate records camp attendance only.',
        { align: 'center' }
      );

    doc.end();
  } catch (err) {
    next(err);
  }
});

export default router;
