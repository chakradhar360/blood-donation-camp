import mongoose from 'mongoose';

const bookingSchema = new mongoose.Schema(
  {
    campId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Camp',
      required: true,
      index: true,
    },
    slotId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Slot',
      required: true,
      index: true,
    },
    donorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    isWalkIn: { type: Boolean, default: false },
    walkInName: { type: String, trim: true, default: '' },
    walkInPhone: { type: String, trim: true, default: '' },
    walkInBloodGroup: { type: String, trim: true, default: 'Unknown' },
    bookingRef: { type: String, required: true, unique: true, uppercase: true, trim: true },
    qrToken: { type: String, required: true, unique: true },
    status: {
      type: String,
      enum: ['confirmed', 'waitlisted', 'checked_in', 'serving', 'completed', 'cancelled'],
      required: true,
    },
    isActive: { type: Boolean, default: true },
    queueNumber: { type: Number, default: null },
    checkedInAt: { type: Date, default: null },
    checkedInBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    calledAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

// Enforce one active booking per donor per camp; allows rebooking after cancellation (isActive: false)
bookingSchema.index(
  { campId: 1, donorId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      isActive: true,
      donorId: { $type: 'objectId' },
    },
  }
);

bookingSchema.index({ slotId: 1, status: 1, createdAt: 1 });
bookingSchema.index({ campId: 1, queueNumber: 1 });

export const Booking = mongoose.model('Booking', bookingSchema);
