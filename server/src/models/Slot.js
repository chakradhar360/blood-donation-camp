import mongoose from 'mongoose';

const slotSchema = new mongoose.Schema(
  {
    campId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Camp',
      required: true,
      index: true,
    },
    label: { type: String, required: true, trim: true },
    startTime: { type: String, required: true }, // HH:mm in Asia/Kolkata
    endTime: { type: String, required: true },   // HH:mm in Asia/Kolkata
    capacity: { type: Number, required: true, min: 1 },
    bookedCount: { type: Number, required: true, default: 0, min: 0 },
  },
  { timestamps: true }
);

slotSchema.index({ campId: 1, startTime: 1 });

export const Slot = mongoose.model('Slot', slotSchema);
