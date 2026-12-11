# Cloud Deployment Guide — Simple Blood Donation Camp Organiser

**Target Architecture (100% Free-Tier Compatible):**
- **Frontend:** Vercel (`client/`)
- **Backend:** Render Web Service (`server/`)
- **Database:** MongoDB Atlas (M0 Free Tier — 3-node replica set, supports multi-document ACID transactions)
- **Repository:** `https://github.com/chakradhar360/blood-donation-camp`

---

## 1. Push Code to GitHub

Review your changes locally first, then commit and push to GitHub:

```powershell
git status
git add .
git commit -m "Prepare MERN app for Vercel, Render, and MongoDB Atlas deployment"
git push origin main
```

---

## 2. Create & Configure MongoDB Atlas (Free M0)

1. Sign in to [MongoDB Atlas](https://cloud.mongodb.com/) and create a **Free M0** cluster (select a region close to your Render region, e.g., **Mumbai `ap-south-1`** or **Singapore `ap-southeast-1`**).
2. **Database User:**
   - Go to **Database Access → Add New Database User**.
   - Choose **Password** authentication, create a username (e.g., `bloodcamp_user`) and a strong password (avoid special characters like `@`, `:`, `/` or URL-encode them).
   - Grant **Read and write to any database**.
3. **Network Access (Required for Render):**
   - Go to **Network Access → Add IP Address**.
   - Click **Allow Access from Anywhere (`0.0.0.0/0`)** because Render Free Web Services use dynamic outbound IPs.
4. **Get Connection String:**
   - Go to **Database → Connect → Drivers (Node.js)** and copy the SRV URI:
     ```text
     mongodb+srv://bloodcamp_user:<PASSWORD>@cluster0.xxxxx.mongodb.net/blood_camp?retryWrites=true&w=majority
     ```
   - Ensure `/blood_camp` is included before `?retryWrites=true`.
   - MongoDB Atlas M0 clusters run as a replica set by default, so all Mongoose transactions (`session.withTransaction`) and partial unique indexes work out of the box.

---

## 3. Deploy Backend on Render (Free Web Service)

You can deploy either via **Blueprint** (using `render.yaml` in the repo root) or **Manual Web Service**:

### Render Service Settings
- **Repository:** `chakradhar360/blood-donation-camp`
- **Root Directory:** `server`
- **Runtime:** `Node`
- **Build Command:** `npm install`
- **Start Command:** `npm start`
- **Plan:** `Free`
- **Health Check Path:** `/api/health`

### Render Environment Variables
| Key | Example Value | Notes |
|---|---|---|
| `NODE_ENV` | `production` | Enables production cookie & secret checks |
| `MONGODB_URI` | `mongodb+srv://...` | Your MongoDB Atlas URI |
| `JWT_SECRET` | *(32+ char random string)* | Generate with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `CLIENT_ORIGIN` | `https://your-app.vercel.app` | Exact Vercel URL, **no trailing slash** (update after Step 4) |
| `COOKIE_SAMESITE` | `none` | Required for cross-site `vercel.app` → `onrender.com` cookies |

Once deployed, note your Render URL (e.g., `https://blood-camp-api.onrender.com`) and verify `https://blood-camp-api.onrender.com/api/health` returns `{"ok":true,"db":"connected",...}`.

---

## 4. Deploy Frontend on Vercel

1. Go to [Vercel](https://vercel.com/) → **Add New Project** → import `chakradhar360/blood-donation-camp`.
2. Configure **Project Settings**:
   - **Framework Preset:** `Vite`
   - **Root Directory:** `client`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
3. Add **Environment Variables**:
   | Key | Example Value | Notes |
   |---|---|---|
   | `VITE_API_URL` | `https://blood-camp-api.onrender.com` | Exact Render backend URL, **no trailing slash** |
   | `VITE_ENABLE_DEMO_LOGIN` | `true` *(or `false`)* | Set `true` only if you want 1-click demo buttons visible to recruiters |
4. Deploy. `client/vercel.json` automatically handles React Router SPA routing so refreshing `/desk/:campId` or `/pass/:id` never returns a 404.
5. **Important:** Copy your live Vercel URL (e.g., `https://blood-donation-camp.vercel.app`), go back to **Render → Environment → `CLIENT_ORIGIN`**, set it to that exact Vercel URL (no trailing slash), and trigger a **Manual Deploy / Restart** on Render.

---

## 5. Safe Demo Data Seeding (Manual, Idempotent)

The server **never** seeds automatically on startup. To populate demo data in MongoDB Atlas safely from your machine:

```powershell
cd server
$env:MONGODB_URI="mongodb+srv://bloodcamp_user:<PASSWORD>@cluster0.xxxxx.mongodb.net/blood_camp?retryWrites=true&w=majority"
npm run seed
```

`seed.js` is idempotent — it checks for existing users/camps before inserting, so it will not overwrite production data if rerun.

---

## 6. Production Authentication & Safari/Incognito Note

- **Default Cross-Site Mode (`VITE_API_URL=https://...onrender.com`, `COOKIE_SAMESITE=none`):** Works over HTTPS in Chrome, Edge, and Firefox. All `fetch` calls and `EventSource` SSE connections send `credentials: 'include'` / `withCredentials: true`, and the server enforces `Origin` checks on mutating requests.
- **If Safari / Strict Privacy Mode Blocks Third-Party Cookies:** Add an `/api/:path*` rewrite before the SPA fallback in `client/vercel.json`:
  ```json
  {
    "rewrites": [
      { "source": "/api/:path*", "destination": "https://blood-camp-api.onrender.com/api/:path*" },
      { "source": "/(.*)", "destination": "/index.html" }
    ]
  }
  ```
  Then set `VITE_API_URL` to empty (`""`) on Vercel and `COOKIE_SAMESITE=lax` on Render. (Note: Vercel's proxy may close long-idle SSE streams after ~5 minutes, after which `EventSource` automatically reconnects and fetches a fresh snapshot.)

---

## 7. Troubleshooting

- **CORS Error in Browser Console:** Ensure `CLIENT_ORIGIN` on Render matches your Vercel URL **exactly** (`https://...` with no trailing `/`).
- **401 Unauthorized after Login:** Confirm `NODE_ENV=production` and `COOKIE_SAMESITE=none` are set on Render, and both Vercel & Render are using `https://`.
- **SSE Disconnecting / Cold Starts:** Render's free tier spins down after 15 minutes of inactivity (first request takes ~30–50s to wake up). The backend sends a `: ping` heartbeat every 25s, and both `LiveDeskPage` and `PassPage` automatically reconnect and fetch a fresh snapshot on `es.onopen`.
- **MongoDB Transaction Error (`Transaction numbers are only allowed on a replica set`):** Ensure you are using MongoDB Atlas (or local `mongod --replSet rs0`), not a standalone local `mongod`.
- **Webcam QR Scanner Not Opening:** Browsers require **HTTPS** for `navigator.mediaDevices.getUserMedia` (Vercel provides HTTPS automatically). Manual booking reference entry always works as fallback.

---

## 8. Post-Deployment Verification Checklist

- [ ] `GET https://<render-url>/api/health` returns `200` with `{"ok":true,"db":"connected"}`.
- [ ] `https://<vercel-url>/` loads seeded camps with IST slot times.
- [ ] Refreshing `https://<vercel-url>/bookings` or `/desk` does not 404.
- [ ] Donor registration, login, slot booking, and QR pass rendering work.
- [ ] Organiser login opens Live Camp Desk with `● Live SSE Connected`.
- [ ] Two-tab check-in updates the second tab live without refresh.
- [ ] Repeat scan shows `Already checked in · Queue #XX`.
- [ ] Completing a visit unlocks **Download Attendance Certificate (PDF)**.
