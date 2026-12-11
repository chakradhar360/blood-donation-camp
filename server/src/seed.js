import 'dotenv/config';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { connectDB } from './config/db.js';
import { User } from './models/User.js';
import { Camp } from './models/Camp.js';
import { Slot } from './models/Slot.js';
import { Booking } from './models/Booking.js';
import { generateQrToken, getTodayIST, addDaysIST } from './utils/tokens.js';

async function upsertUser({ name, email, password, role, bloodGroup = 'Unknown', phone = '' }) {
  const normalizedEmail = email.toLowerCase().trim();
  const existing = await User.findOne({ email: normalizedEmail });
  if (existing) {
    existing.name = name;
    existing.role = role;
    existing.bloodGroup = bloodGroup;
    existing.phone = phone;
    await existing.save();
    return existing;
  }
  const passwordHash = await bcrypt.hash(password, 10);
  return User.create({
    name,
    email: normalizedEmail,
    passwordHash,
    role,
    bloodGroup,
    phone,
  });
}

export async function seedDatabase() {
  const password = 'DemoPass123!';

  const organiser = await upsertUser({
    name: 'Dr. Kavita Rao',
    email: 'organiser@bloodcamp.in',
    password,
    role: 'organiser',
    phone: '9845000001',
  });

  await upsertUser({
    name: 'Vikram Menon',
    email: 'other.organiser@bloodcamp.in',
    password,
    role: 'organiser',
    phone: '9845000002',
  });

  const volunteer = await upsertUser({
    name: 'Ananya Hegde',
    email: 'volunteer@bloodcamp.in',
    password,
    role: 'volunteer',
    phone: '9845000003',
  });

  const aarav = await upsertUser({
    name: 'Aarav Sharma',
    email: 'aarav@donor.in',
    password,
    role: 'donor',
    bloodGroup: 'O+',
    phone: '9845011223',
  });

  const diya = await upsertUser({
    name: 'Diya Nair',
    email: 'diya@donor.in',
    password,
    role: 'donor',
    bloodGroup: 'A+',
    phone: '9845022334',
  });

  const rohan = await upsertUser({
    name: 'Rohan Kulkarni',
    email: 'rohan@donor.in',
    password,
    role: 'donor',
    bloodGroup: 'B+',
    phone: '9845033445',
  });

  const meera = await upsertUser({
    name: 'Meera Joshi',
    email: 'meera@donor.in',
    password,
    role: 'donor',
    bloodGroup: 'AB+',
    phone: '9845044556',
  });

  const karthik = await upsertUser({
    name: 'Karthik Gowda',
    email: 'karthik@donor.in',
    password,
    role: 'donor',
    bloodGroup: 'O-',
    phone: '9845055667',
  });

  const todayIST = getTodayIST();
  const upcomingIST = addDaysIST(todayIST, 5);

  // Idempotent Camp 1: Today in Bengaluru
  let todayCamp = await Camp.findOne({
    title: 'Bengaluru Campus Blood Drive',
    organiserId: organiser._id,
  });

  if (!todayCamp) {
    todayCamp = await Camp.create({
      title: 'Bengaluru Campus Blood Drive',
      venue: 'ATRIA INSTITUTE OF TECHNOLOGY ANANDNAGAR HEBBALA',
      city: 'Bengaluru',
      date: todayIST,
      startTime: '09:00',
      endTime: '17:00',
      description: 'Annual campus blood donation drive. Please carry a valid college or government ID.',
      organiserId: organiser._id,
      volunteerIds: [volunteer._id],
      status: 'open',
      nextQueueNumber: 1,
      nowServingNumber: 0,
    });
  } else {
    todayCamp.venue = 'ATRIA INSTITUTE OF TECHNOLOGY ANANDNAGAR HEBBALA';
    todayCamp.date = todayIST;
    todayCamp.volunteerIds = [volunteer._id];
    await todayCamp.save();
  }

  // Ensure slots for Camp 1 exist
  const existingSlots1 = await Slot.find({ campId: todayCamp._id }).sort({ startTime: 1 });
  let slots1 = existingSlots1;
  if (existingSlots1.length === 0) {
    slots1 = await Slot.insertMany([
      {
        campId: todayCamp._id,
        label: '09:00 AM – 10:00 AM IST',
        startTime: '09:00',
        endTime: '10:00',
        capacity: 2,
        bookedCount: 2, // Full slot with waitlist
      },
      {
        campId: todayCamp._id,
        label: '10:00 AM – 11:00 AM IST',
        startTime: '10:00',
        endTime: '11:00',
        capacity: 5,
        bookedCount: 4, // Nearly full slot (1 seat left)
      },
      {
        campId: todayCamp._id,
        label: '11:00 AM – 12:00 PM IST',
        startTime: '11:00',
        endTime: '12:00',
        capacity: 8,
        bookedCount: 0,
      },
      {
        campId: todayCamp._id,
        label: '02:00 PM – 03:00 PM IST',
        startTime: '14:00',
        endTime: '15:00',
        capacity: 10,
        bookedCount: 0,
      },
    ]);
  }

  const [fullSlot, nearlyFullSlot] = slots1;

  // Idempotent demo bookings for Camp 1
  const existingBookings = await Booking.countDocuments({ campId: todayCamp._id });
  if (existingBookings === 0) {
    await Booking.create([
      // Confirmed donor ready to scan!
      {
        campId: todayCamp._id,
        slotId: nearlyFullSlot._id,
        donorId: aarav._id,
        bookingRef: 'BDC-DEMO01',
        qrToken: generateQrToken(),
        status: 'confirmed',
        isActive: true,
      },
      // Already checked in (Queue #01) so desk queue is populated
      {
        campId: todayCamp._id,
        slotId: nearlyFullSlot._id,
        donorId: diya._id,
        bookingRef: 'BDC-DEMO02',
        qrToken: generateQrToken(),
        status: 'checked_in',
        isActive: true,
        queueNumber: 1,
        checkedInAt: new Date(),
        checkedInBy: volunteer._id,
      },
      // Confirmed in full slot
      {
        campId: todayCamp._id,
        slotId: fullSlot._id,
        donorId: rohan._id,
        bookingRef: 'BDC-DEMO03',
        qrToken: generateQrToken(),
        status: 'confirmed',
        isActive: true,
      },
      // Waitlisted #1 in full slot
      {
        campId: todayCamp._id,
        slotId: fullSlot._id,
        donorId: meera._id,
        bookingRef: 'BDC-WAIT01',
        qrToken: generateQrToken(),
        status: 'waitlisted',
        isActive: true,
      },
      // Waitlisted #2 in full slot
      {
        campId: todayCamp._id,
        slotId: fullSlot._id,
        donorId: karthik._id,
        bookingRef: 'BDC-WAIT02',
        qrToken: generateQrToken(),
        status: 'waitlisted',
        isActive: true,
      },
    ]);
  }

  // Idempotent Camp 2: Upcoming camp in Bengaluru
  let upcomingCamp = await Camp.findOne({
    title: 'Indiranagar Community Blood Camp',
    organiserId: organiser._id,
  });

  if (!upcomingCamp) {
    upcomingCamp = await Camp.create({
      title: 'Indiranagar Community Blood Camp',
      venue: 'CMH Road Community Hall, Indiranagar',
      city: 'Bengaluru',
      date: upcomingIST,
      startTime: '09:30',
      endTime: '15:30',
      description: 'Weekend neighbourhood blood donation camp open to all eligible donors.',
      organiserId: organiser._id,
      volunteerIds: [volunteer._id],
      status: 'open',
    });

    await Slot.insertMany([
      {
        campId: upcomingCamp._id,
        label: '09:30 AM – 11:00 AM IST',
        startTime: '09:30',
        endTime: '11:00',
        capacity: 10,
        bookedCount: 0,
      },
      {
        campId: upcomingCamp._id,
        label: '11:00 AM – 12:30 PM IST',
        startTime: '11:00',
        endTime: '12:30',
        capacity: 10,
        bookedCount: 0,
      },
      {
        campId: upcomingCamp._id,
        label: '02:00 PM – 03:30 PM IST',
        startTime: '14:00',
        endTime: '15:30',
        capacity: 10,
        bookedCount: 0,
      },
    ]);
  } else {
    upcomingCamp.date = upcomingIST;
    await upcomingCamp.save();
  }

  return { todayCamp, upcomingCamp };
}

// Allow running directly via `node src/seed.js`
if (process.argv[1] && process.argv[1].endsWith('seed.js')) {
  connectDB()
    .then(async () => {
      await seedDatabase();
      console.log('Seed completed successfully.');
      console.log('Demo Organiser: organiser@bloodcamp.in / DemoPass123!');
      console.log('Demo Volunteer: volunteer@bloodcamp.in / DemoPass123!');
      console.log('Demo Donor (ready to scan): aarav@donor.in / DemoPass123! (Ref: BDC-DEMO01)');
      await mongoose.disconnect();
    })
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    });
}
