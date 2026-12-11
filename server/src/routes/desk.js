import express from 'express';
import mongoose from 'mongoose';
import { Camp } from '../models/Camp.js';
import { Slot } from '../models/Slot.js';
import { Booking } from '../models/Booking.js';
import { requireAuth, requireCampAccess } from '../middleware/auth.js';
import { buildDeskSnapshot, emitCampUpdates } from '../services/deskService.js';
import { initSSEHeaders, registerDeskClient, sendSSEEvent } from '../utils/sse.js';
import { generateBookingRef, generateQrToken, formatQueueNumber } from '../utils/tokens.js';

const router = express.Router();

// Fresh desk snapshot for organiser or assigned volunteer
router.get(
  '/:campId/snapshot',
  requireAuth,
  requireCampAccess({ allowVolunteer: true }),
  async (req, res, next) => {
    try {
      const snapshot = await buildDeskSnapshot(req.camp._id);
      res.json(snapshot);
    } catch (err) {
      next(err);
    }
  }
);

// Restricted SSE stream for the camp's organiser and assigned volunteers
router.get(
  '/:campId/stream',
  requireAuth,
  requireCampAccess({ allowVolunteer: true }),
  async (req, res, next) => {
    try {
      const snapshot = await buildDeskSnapshot(req.camp._id);
      initSSEHeaders(res);
      sendSSEEvent(res, 'desk_snapshot', snapshot);
      registerDeskClient(req.camp._id, res);
    } catch (err) {
      next(err);
    }
  }
);

// Check in a donor by QR token or manual booking reference
router.post(
  '/:campId/checkin',
  requireAuth,
  requireCampAccess({ allowVolunteer: true }),
  async (req, res, next) => {
    const session = await mongoose.startSession();
    try {
      const { qrToken, bookingRef } = req.body || {};
      if (!qrToken && !bookingRef) {
        return res.status(400).json({ error: 'Provide a QR token or booking reference' });
      }

      let result = null;
      let outcomeError = null;

      await session.withTransaction(async () => {
        const camp = await Camp.findById(req.camp._id).session(session);
        if (!camp) {
          outcomeError = { status: 404, body: { error: 'Camp not found' } };
          return;
        }

        const query = qrToken
          ? { qrToken: String(qrToken).trim() }
          : { bookingRef: String(bookingRef).trim().toUpperCase() };

        const booking = await Booking.findOne(query)
          .populate('donorId', 'name email phone bloodGroup')
          .session(session);

        if (!booking) {
          outcomeError = { status: 404, body: { error: 'Pass not found' } };
          return;
        }

        if (String(booking.campId) !== String(camp._id)) {
          outcomeError = {
            status: 400,
            body: { error: 'This pass belongs to another camp', code: 'WRONG_CAMP' },
          };
          return;
        }

        if (camp.status === 'closed') {
          outcomeError = { status: 400, body: { error: 'This camp is already closed' } };
          return;
        }

        // Idempotent repeat scan: return original queue number without changing counts
        if (['checked_in', 'serving', 'completed'].includes(booking.status)) {
          result = {
            alreadyCheckedIn: true,
            queueNumber: booking.queueNumber,
            message: `Already checked in · Queue #${formatQueueNumber(booking.queueNumber)}`,
            booking,
          };
          return;
        }

        if (camp.checkInPaused) {
          outcomeError = {
            status: 409,
            body: {
              error: camp.pauseMessage || 'Check-in is currently paused',
              code: 'CHECKIN_PAUSED',
            },
          };
          return;
        }

        if (booking.status === 'waitlisted') {
          outcomeError = {
            status: 400,
            body: { error: 'Donor is on the waitlist and does not have a confirmed seat' },
          };
          return;
        }

        if (booking.status === 'cancelled') {
          outcomeError = { status: 400, body: { error: 'This booking was cancelled' } };
          return;
        }

        const updatedCamp = await Camp.findOneAndUpdate(
          { _id: camp._id },
          { $inc: { nextQueueNumber: 1 } },
          { new: true, session }
        );

        booking.status = 'checked_in';
        booking.queueNumber = updatedCamp.nextQueueNumber;
        booking.checkedInAt = new Date();
        booking.checkedInBy = req.user._id;
        await booking.save({ session });

        result = {
          alreadyCheckedIn: false,
          queueNumber: booking.queueNumber,
          message: `Checked in · Queue #${formatQueueNumber(booking.queueNumber)}`,
          booking,
        };
      });

      if (outcomeError) {
        return res.status(outcomeError.status).json(outcomeError.body);
      }

      if (!result.alreadyCheckedIn) {
        await emitCampUpdates(req.camp._id);
      }

      res.json(result);
    } catch (err) {
      next(err);
    } finally {
      await session.endSession();
    }
  }
);

// Walk-in registration at the desk
router.post(
  '/:campId/walkin',
  requireAuth,
  requireCampAccess({ allowVolunteer: true }),
  async (req, res, next) => {
    const session = await mongoose.startSession();
    try {
      const { name, phone = '', bloodGroup = 'Unknown', slotId } = req.body || {};
      if (!name || !slotId) {
        return res.status(400).json({ error: 'Donor name and slotId are required for walk-in' });
      }

      let createdBooking = null;
      let outcomeError = null;

      await session.withTransaction(async () => {
        const camp = await Camp.findById(req.camp._id).session(session);
        if (!camp || camp.status !== 'open') {
          outcomeError = { status: 400, body: { error: 'Camp is closed' } };
          return;
        }

        const allocatedSlot = await Slot.findOneAndUpdate(
          {
            _id: slotId,
            campId: camp._id,
            $expr: { $lt: ['$bookedCount', '$capacity'] },
          },
          { $inc: { bookedCount: 1 } },
          { new: true, session }
        );

        if (!allocatedSlot) {
          outcomeError = { status: 409, body: { error: 'Selected slot is full' } };
          return;
        }

        const updatedCamp = await Camp.findOneAndUpdate(
          { _id: camp._id },
          { $inc: { nextQueueNumber: 1 } },
          { new: true, session }
        );

        const [booking] = await Booking.create(
          [
            {
              campId: camp._id,
              slotId: allocatedSlot._id,
              donorId: null,
              isWalkIn: true,
              walkInName: String(name).trim(),
              walkInPhone: String(phone).trim(),
              walkInBloodGroup: bloodGroup || 'Unknown',
              bookingRef: generateBookingRef(),
              qrToken: generateQrToken(),
              status: 'checked_in',
              isActive: true,
              queueNumber: updatedCamp.nextQueueNumber,
              checkedInAt: new Date(),
              checkedInBy: req.user._id,
            },
          ],
          { session }
        );
        createdBooking = booking;
      });

      if (outcomeError) {
        return res.status(outcomeError.status).json(outcomeError.body);
      }

      await emitCampUpdates(req.camp._id);
      res.status(201).json({
        booking: createdBooking,
        queueNumber: createdBooking.queueNumber,
        message: `Walk-in added · Queue #${formatQueueNumber(createdBooking.queueNumber)}`,
      });
    } catch (err) {
      next(err);
    } finally {
      await session.endSession();
    }
  }
);

// Call next donor in queue
router.post(
  '/:campId/call-next',
  requireAuth,
  requireCampAccess({ allowVolunteer: true }),
  async (req, res, next) => {
    const session = await mongoose.startSession();
    try {
      let calledBooking = null;
      let outcomeError = null;

      await session.withTransaction(async () => {
        const camp = await Camp.findById(req.camp._id).session(session);
        if (!camp || camp.status !== 'open') {
          outcomeError = { status: 400, body: { error: 'Camp is closed' } };
          return;
        }

        const currentlyServing = await Booking.findOne({
          campId: camp._id,
          status: 'serving',
        }).session(session);

        if (currentlyServing) {
          outcomeError = {
            status: 409,
            body: {
              error: `Complete Queue #${formatQueueNumber(currentlyServing.queueNumber)} before calling next`,
            },
          };
          return;
        }

        const nextInQueue = await Booking.findOne({
          campId: camp._id,
          status: 'checked_in',
        })
          .sort({ queueNumber: 1 })
          .session(session);

        if (!nextInQueue) {
          outcomeError = { status: 404, body: { error: 'No donors waiting in queue' } };
          return;
        }

        nextInQueue.status = 'serving';
        nextInQueue.calledAt = new Date();
        await nextInQueue.save({ session });

        camp.nowServingNumber = nextInQueue.queueNumber;
        await camp.save({ session });
        calledBooking = nextInQueue;
      });

      if (outcomeError) {
        return res.status(outcomeError.status).json(outcomeError.body);
      }

      await emitCampUpdates(req.camp._id);
      res.json({
        booking: calledBooking,
        message: `Now serving Queue #${formatQueueNumber(calledBooking.queueNumber)}`,
      });
    } catch (err) {
      next(err);
    } finally {
      await session.endSession();
    }
  }
);

// Complete current donor visit (records attendance only)
router.post(
  '/:campId/complete-visit',
  requireAuth,
  requireCampAccess({ allowVolunteer: true }),
  async (req, res, next) => {
    try {
      const { bookingId } = req.body || {};
      const filter = bookingId
        ? { _id: bookingId, campId: req.camp._id, status: 'serving' }
        : { campId: req.camp._id, status: 'serving' };

      const booking = await Booking.findOneAndUpdate(
        filter,
        { $set: { status: 'completed', completedAt: new Date() } },
        { new: true }
      );

      if (!booking) {
        return res.status(404).json({ error: 'No donor is currently being served' });
      }

      await emitCampUpdates(req.camp._id);
      res.json({
        booking,
        message: `Completed visit · Queue #${formatQueueNumber(booking.queueNumber)}`,
      });
    } catch (err) {
      next(err);
    }
  }
);

// Pause or resume check-in (camp organiser only)
router.post(
  '/:campId/pause',
  requireAuth,
  requireCampAccess({ allowVolunteer: false }),
  async (req, res, next) => {
    try {
      const { paused, message = '' } = req.body || {};
      const camp = await Camp.findByIdAndUpdate(
        req.camp._id,
        {
          $set: {
            checkInPaused: Boolean(paused),
            pauseMessage: Boolean(paused) ? String(message).trim() : '',
          },
        },
        { new: true }
      );

      await emitCampUpdates(req.camp._id);
      res.json({ camp });
    } catch (err) {
      next(err);
    }
  }
);

// Close camp and return summary (camp organiser only)
router.post(
  '/:campId/close',
  requireAuth,
  requireCampAccess({ allowVolunteer: false }),
  async (req, res, next) => {
    try {
      await Camp.updateOne(
        { _id: req.camp._id },
        {
          $set: {
            status: 'closed',
            closedAt: new Date(),
            checkInPaused: false,
            pauseMessage: '',
          },
        }
      );

      await emitCampUpdates(req.camp._id);
      const snapshot = await buildDeskSnapshot(req.camp._id);
      res.json(snapshot);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
