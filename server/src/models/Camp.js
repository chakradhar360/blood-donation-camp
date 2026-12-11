import mongoose from 'mongoose';

const campSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    venue: { type: String, required: true, trim: true },
    city: { type: String, required: true, trim: true, default: 'Bengaluru' },
    date: { type: String, required: true }, // YYYY-MM-DD in Asia/Kolkata
    startTime: { type: String, required: true, default: '09:00' }, // HH:mm IST
    endTime: { type: String, required: true, default: '17:00' },   // HH:mm IST
    description: { type: String, trim: true, default: '' },
    organiserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    volunteerIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
    ],
    status: {
      type: String,
      enum: ['open', 'closed'],
      default: 'open',
    },
    checkInPaused: { type: Boolean, default: false },
    pauseMessage: { type: String, trim: true, default: '' },
    nextQueueNumber: { type: Number, default: 0 },
    nowServingNumber: { type: Number, default: 0 },
    closedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

campSchema.index({ date: 1, city: 1 });

export const Camp = mongoose.model('Camp', campSchema);
