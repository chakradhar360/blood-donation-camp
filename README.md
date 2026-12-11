# Simple Blood Donation Camp Organiser

A complete MERN (MongoDB, Express.js, React + Vite, Node.js) web application for organising blood donation camps, booking donor slots with QR passes, and running a live organiser/volunteer check-in desk with real-time Server-Sent Events (SSE).

## Live Cloud Deployment
- **Live Frontend (Vercel):** https://blood-donation-camp-three.vercel.app
- **Live Backend API (Render):** https://blood-donation-camp-2f8z.onrender.com (`GET /api/health`)
- **Database:** MongoDB Atlas (Free M0 Replica Set)
- **Cloud Setup Guide:** See [DEPLOYMENT.md](./DEPLOYMENT.md)

> **Note on Render Free Tier:** The backend spins down after 15 minutes of inactivity; the first request after idle may take ~30–50 seconds to wake up.

## Tech Stack
- **Database:** MongoDB (Replica Set for multi-document ACID transactions) + Mongoose
- **Backend:** Express.js (JavaScript), JWT in `HttpOnly` cookies, `bcryptjs`, `pdfkit` (attendance certificates), native Server-Sent Events (SSE)
- **Frontend:** React 19 + Vite (JavaScript), `react-router-dom`, `qrcode`, `jsqr`, plain CSS (`client/src/styles/app.css`)

## Folder Structure
```text
blood/
├── client/          # React + Vite frontend (phone-friendly donor pass + laptop desk)
├── server/          # Express + Mongoose backend, seed script, and integration tests
└── README.md
```

---

## Local Setup (Windows PowerShell)

MongoDB transactions require a **replica set** (`rs0`). Start a single-node local replica set in PowerShell:

### 1. Start MongoDB as a Replica Set
```powershell
# Create a local data directory
New-Item -ItemType Directory -Force -Path C:\data\bloodcamp-db

# Start mongod with replica set rs0 (keep this terminal open)
mongod --replSet rs0 --dbpath C:\data\bloodcamp-db --port 27017 --bind_ip 127.0.0.1
```

In a **second PowerShell terminal**, initialize the replica set (only needed once):
```powershell
mongosh --eval "rs.initiate({_id: 'rs0', members: [{_id: 0, host: '127.0.0.1:27017'}]})"
```

### 2. Configure Environment & Seed Demo Data
```powershell
# Server
cd server
Copy-Item .env.example .env
npm install
npm run seed
npm run dev
```

In a **third PowerShell terminal**, start the Vite frontend:
```powershell
cd client
Copy-Item .env.example .env
npm install
npm run dev
```

Open **http://localhost:5173** in your browser.

---

## Demo Credentials & Usable Booking Reference

| Role | Email | Password | Notes |
|---|---|---|---|
| **Organiser** | `organiser@bloodcamp.in` | `DemoPass123!` | Owns today's Bengaluru camp & upcoming camp |
| **Volunteer** | `volunteer@bloodcamp.in` | `DemoPass123!` | Assigned to today's Bengaluru camp |
| **Donor (Ready to Scan)** | `aarav@donor.in` | `DemoPass123!` | Confirmed in 10–11 AM IST slot · Ref: **`BDC-DEMO01`** |
| **Donor (Checked In)** | `diya@donor.in` | `DemoPass123!` | Already in queue as **`Queue #01`** |
| **Donor (Waitlisted)** | `meera@donor.in` | `DemoPass123!` | #1 on waitlist for the full 09–10 AM IST slot |

> **Idempotent Seeding:** `npm run seed` is safe to rerun at any time without duplicating users, camps, or bookings.

---

## Running Integration Tests & Production Build

The integration tests spin up an in-memory MongoDB 7 replica set (`MongoMemoryReplSet`) so they test real multi-document transactions, partial unique indexes, and concurrency races:

```powershell
# Run backend integration tests
cd server
npm test

# Run client production build
cd ..\client
npm run build
```

---

## 3-Minute Demo Walkthrough

1. **Browse & Book (Donor Phone / Tab 1):**
   - Open `http://localhost:5173`. Show today's **Bengaluru Campus Blood Drive** and the upcoming **Indiranagar Community Blood Camp** (all times in `Asia/Kolkata`).
   - Point out the **09:00 AM – 10:00 AM IST** slot is **Full** with 2 waitlisted donors, and **10:00 AM – 11:00 AM IST** has **1 seat left**.
   - Click **Sign in / Register** and use the quick **Demo Donor (Aarav Sharma)** button, then open **My Bookings → Open Pass** to view the mobile QR pass (`BDC-DEMO01`).
   - Show that the QR code encodes only a random `qrToken` (no personal details).

2. **Live Check-In & Two-Tab SSE Sync (Organiser Laptop / Tab 2 & Tab 3):**
   - Open an incognito window (or another browser) and sign in as **Demo Organiser (`organiser@bloodcamp.in`)**.
   - Open **Live Camp Desk** for **Bengaluru Campus Blood Drive** in **two tabs** side by side.
   - In Tab 2, enter **`BDC-DEMO01`** (or scan Aarav's QR pass via webcam) and click **Check in donor**.
   - Observe `"Checked in · Queue #02"` in Tab 2, instant live queue update in Tab 3, and Aarav's phone pass updating live to `"Your number is 2. Now serving none yet. 1 person is ahead of you."`
   - Scan/enter **`BDC-DEMO01`** a second time to show `"Already checked in · Queue #02"` with unchanged counts.

3. **Queue Progression, Walk-in & Attendance Certificate:**
   - Click **Add Walk-in**, register a walk-in donor, and watch them receive `Queue #03`.
   - Click **Call next** (`Queue #01` moves to **Now Serving**), then **Complete visit**.
   - Click **Pause Check-in** (`"Check-in resumes at 11:30 AM."`) and show the pause banner appearing live on the donor's pass.
   - Switch to `diya@donor.in` (or complete Aarav's visit) and click **Download Attendance Certificate (PDF)**.
   - Click **Close Camp** to view final confirmed bookings, arrivals, completed visits, no-shows, and camp analytics.

---

## Backend Concurrency & Security Notes (For Interviews)

1. **Preventing Overbooking:** Seat allocation uses a conditional atomic update (`Slot.findOneAndUpdate({ _id, campId, $expr: { $lt: ['$bookedCount', '$capacity'] } }, { $inc: { bookedCount: 1 } }, { session })`) inside a MongoDB transaction (`session.withTransaction`). If two donors request the last seat simultaneously, MongoDB's document-level write lock ensures only one succeeds; the second receives `409 SLOT_FULL`.
2. **Waitlist Promotion & Rescheduling:** Cancellation and rescheduling run inside `session.withTransaction`. Cancelling a confirmed booking atomically promotes the earliest `waitlisted` booking (`sort({ createdAt: 1, _id: 1 })`) without releasing the seat to the public pool. Rescheduling claims the new slot first; if the new slot is full, the transaction aborts and the original booking remains untouched.
3. **Simultaneous Duplicate Check-In:** Check-in runs inside `session.withTransaction`. If two desk tabs scan the same pass at the exact same millisecond, MongoDB's snapshot isolation triggers a `WriteConflict` on the second writer; `withTransaction` automatically retries it, sees `status === 'checked_in'`, and returns `"Already checked in · Queue #XX"` with the original queue number.
4. **One Active Booking Per Donor Per Camp:** Enforced in MongoDB via a unique partial index on `Booking`: `{ campId: 1, donorId: 1 }` with `partialFilterExpression: { isActive: true, donorId: { $type: 'objectId' } }`. Cancelling sets `isActive: false`, allowing rebooking.
5. **Auth & Ownership:** Passwords are hashed with `bcryptjs`; sessions use `HttpOnly`, `SameSite=Lax` JWT cookies; SSE streams and desk mutations verify both user role and camp ownership (`organiserId` or assigned `volunteerIds`) on the server.
