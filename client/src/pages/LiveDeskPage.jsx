import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { apiRequest, formatISTDate, formatQueueNum } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import QrScanner from '../components/QrScanner.jsx';

const API_BASE = import.meta.env.VITE_API_URL || '';

export default function LiveDeskPage() {
  const { campId } = useParams();
  const { user } = useAuth();
  const [snapshot, setSnapshot] = useState(null);
  const [sseConnected, setSseConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Check-in state
  const [manualRef, setManualRef] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [checkinFeedback, setCheckinFeedback] = useState({ type: '', text: '' });
  const [busy, setBusy] = useState(false);

  // Walk-in modal/form state
  const [showWalkIn, setShowWalkIn] = useState(false);
  const [walkInName, setWalkInName] = useState('');
  const [walkInPhone, setWalkInPhone] = useState('');
  const [walkInBg, setWalkInBg] = useState('O+');
  const [walkInSlotId, setWalkInSlotId] = useState('');

  // Pause & Volunteer state
  const [pauseMsg, setPauseMsg] = useState('Check-in resumes at 11:30 AM.');
  const [volEmail, setVolEmail] = useState('');
  const [volName, setVolName] = useState('');
  const [volPassword, setVolPassword] = useState('');

  const fetchSnapshot = useCallback(async () => {
    try {
      const data = await apiRequest(`/api/desk/${campId}/snapshot`);
      setSnapshot(data);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [campId]);

  useEffect(() => {
    fetchSnapshot();

    const es = new EventSource(`${API_BASE}/api/desk/${campId}/stream`, {
      withCredentials: true,
    });

    es.onopen = () => {
      setSseConnected(true);
      // Fetch a fresh snapshot on reconnect
      fetchSnapshot();
    };

    es.addEventListener('desk_snapshot', (evt) => {
      try {
        const data = JSON.parse(evt.data);
        setSnapshot(data);
        setSseConnected(true);
      } catch {
        // Ignore parse error
      }
    });

    es.onerror = () => {
      setSseConnected(false);
    };

    return () => es.close();
  }, [campId, fetchSnapshot]);

  async function submitCheckIn(payload) {
    setBusy(true);
    setCheckinFeedback({ type: '', text: '' });
    try {
      const data = await apiRequest(`/api/desk/${campId}/checkin`, {
        method: 'POST',
        body: payload,
      });
      setCheckinFeedback({
        type: data.alreadyCheckedIn ? 'warning' : 'success',
        text: data.message,
      });
      setManualRef('');
    } catch (err) {
      setCheckinFeedback({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  function handleManualCheckIn(e) {
    e.preventDefault();
    if (!manualRef.trim()) return;
    submitCheckIn({ bookingRef: manualRef.trim() });
  }

  const handleQrScanned = useCallback(
    (token) => {
      setScannerOpen(false);
      submitCheckIn({ qrToken: token });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [campId]
  );

  async function handleCallNext() {
    setBusy(true);
    setCheckinFeedback({ type: '', text: '' });
    try {
      const data = await apiRequest(`/api/desk/${campId}/call-next`, { method: 'POST' });
      setCheckinFeedback({ type: 'success', text: data.message });
    } catch (err) {
      setCheckinFeedback({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function handleCompleteVisit() {
    setBusy(true);
    setCheckinFeedback({ type: '', text: '' });
    try {
      const data = await apiRequest(`/api/desk/${campId}/complete-visit`, { method: 'POST' });
      setCheckinFeedback({ type: 'success', text: data.message });
    } catch (err) {
      setCheckinFeedback({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function handleWalkIn(e) {
    e.preventDefault();
    if (!walkInSlotId) return;
    setBusy(true);
    setCheckinFeedback({ type: '', text: '' });
    try {
      const data = await apiRequest(`/api/desk/${campId}/walkin`, {
        method: 'POST',
        body: {
          name: walkInName,
          phone: walkInPhone,
          bloodGroup: walkInBg,
          slotId: walkInSlotId,
        },
      });
      setCheckinFeedback({ type: 'success', text: data.message });
      setShowWalkIn(false);
      setWalkInName('');
      setWalkInPhone('');
    } catch (err) {
      setCheckinFeedback({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function handleTogglePause(paused) {
    setBusy(true);
    try {
      await apiRequest(`/api/desk/${campId}/pause`, {
        method: 'POST',
        body: { paused, message: pauseMsg },
      });
    } catch (err) {
      setCheckinFeedback({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function handleCloseCamp() {
    if (!window.confirm('Close this camp? Final attendance and no-show counts will be recorded.')) {
      return;
    }
    setBusy(true);
    try {
      const data = await apiRequest(`/api/desk/${campId}/close`, { method: 'POST' });
      setSnapshot(data);
    } catch (err) {
      setCheckinFeedback({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function handleAddVolunteer(e) {
    e.preventDefault();
    setBusy(true);
    setCheckinFeedback({ type: '', text: '' });
    try {
      await apiRequest(`/api/camps/${campId}/volunteers`, {
        method: 'POST',
        body: { email: volEmail, name: volName, password: volPassword },
      });
      setVolEmail('');
      setVolName('');
      setVolPassword('');
      setCheckinFeedback({ type: 'success', text: 'Volunteer assigned to camp.' });
    } catch (err) {
      setCheckinFeedback({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="container">
        <p className="muted">Loading live camp desk...</p>
      </div>
    );
  }

  if (error || !snapshot) {
    return (
      <div className="container">
        <div className="alert alert-error">{error || 'Unable to load camp desk'}</div>
        <Link to="/desk" className="btn btn-secondary">
          Back to Desk List
        </Link>
      </div>
    );
  }

  const { camp, slots, waitingQueue, currentlyServing, counts, analytics, volunteers } = snapshot;
  const isOrganiser = user && String(camp.organiserId) === String(user._id);
  const openSlots = slots.filter((s) => s.availableSeats > 0);

  return (
    <div className="container">
      <div className="desk-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.25rem' }}>
            <Link to="/desk" className="small">
              &larr; All Camps
            </Link>
            <span className={`badge badge-${camp.status}`}>{camp.status}</span>
            <span className="small" style={{ color: sseConnected ? 'var(--success)' : 'var(--warning)', fontWeight: 600 }}>
              {sseConnected ? '● Live SSE Connected' : '○ Reconnecting...'}
            </span>
          </div>
          <h1 style={{ marginBottom: '0.2rem' }}>{camp.title}</h1>
          <div className="small muted">
            {formatISTDate(camp.date)} &middot; {camp.venue}
          </div>
        </div>

        {isOrganiser && camp.status === 'open' && (
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
            {camp.checkInPaused ? (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={busy}
                onClick={() => handleTogglePause(false)}
              >
                Resume Check-in
              </button>
            ) : (
              <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                <input
                  className="input"
                  style={{ width: '230px', padding: '0.35rem 0.6rem', fontSize: '0.85rem' }}
                  value={pauseMsg}
                  onChange={(e) => setPauseMsg(e.target.value)}
                  placeholder="Pause message..."
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={busy}
                  onClick={() => handleTogglePause(true)}
                >
                  Pause Check-in
                </button>
              </div>
            )}
            <button
              type="button"
              className="btn btn-danger-outline btn-sm"
              disabled={busy}
              onClick={handleCloseCamp}
            >
              Close Camp
            </button>
          </div>
        )}
      </div>

      {camp.checkInPaused && (
        <div className="alert alert-warning">
          <strong>Check-in Paused:</strong> {camp.pauseMessage || 'Desk is on a short break.'}
        </div>
      )}

      {camp.status === 'closed' && (
        <div className="card" style={{ marginBottom: '1.25rem', borderColor: 'var(--text)' }}>
          <h2 style={{ fontSize: '1.15rem', marginBottom: '0.75rem' }}>Camp Closure Summary</h2>
          <div className="desk-stats" style={{ marginBottom: 0 }}>
            <div className="stat-card">
              <div className="small muted">Confirmed Bookings</div>
              <div className="stat-value">{counts.confirmedBookings}</div>
            </div>
            <div className="stat-card">
              <div className="small muted">Arrivals</div>
              <div className="stat-value">{counts.arrivals}</div>
            </div>
            <div className="stat-card">
              <div className="small muted">Completed Visits</div>
              <div className="stat-value" style={{ color: 'var(--success)' }}>{counts.completed}</div>
            </div>
            <div className="stat-card">
              <div className="small muted">No-Shows</div>
              <div className="stat-value" style={{ color: 'var(--accent)' }}>{counts.noShows}</div>
            </div>
          </div>
        </div>
      )}

      <div className="desk-stats">
        <div className="stat-card">
          <div className="small muted">Confirmed</div>
          <div className="stat-value">{counts.confirmedBookings}</div>
        </div>
        <div className="stat-card">
          <div className="small muted">Arrivals</div>
          <div className="stat-value">{counts.arrivals}</div>
        </div>
        <div className="stat-card">
          <div className="small muted">Waiting in Queue</div>
          <div className="stat-value" style={{ color: 'var(--accent)' }}>{counts.waitingInQueue}</div>
        </div>
        <div className="stat-card">
          <div className="small muted">Completed Visits</div>
          <div className="stat-value" style={{ color: 'var(--success)' }}>{counts.completed}</div>
        </div>
      </div>

      {/* Side-by-side Check-in and Current Queue */}
      <div className="desk-main-grid">
        {/* Left Column: Check in donor + Walk-in */}
        <div className="card">
          <div className="card-header">
            <h2 style={{ margin: 0, fontSize: '1.2rem' }}>Check in donor</h2>
            {camp.status === 'open' && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setShowWalkIn((v) => !v);
                  if (openSlots[0] && !walkInSlotId) setWalkInSlotId(openSlots[0]._id);
                }}
              >
                {showWalkIn ? 'Hide Walk-in' : '+ Add Walk-in'}
              </button>
            )}
          </div>

          {checkinFeedback.text && (
            <div
              className={`alert ${
                checkinFeedback.type === 'error'
                  ? 'alert-error'
                  : checkinFeedback.type === 'warning'
                  ? 'alert-warning'
                  : 'alert-success'
              }`}
              style={{ fontWeight: 700, fontSize: '1.02rem' }}
            >
              {checkinFeedback.text}
            </div>
          )}

          <form onSubmit={handleManualCheckIn}>
            <div className="field">
              <label htmlFor="manual-ref">Manual Booking Reference</label>
              <input
                id="manual-ref"
                className="input mono"
                placeholder="e.g. BDC-DEMO01"
                value={manualRef}
                onChange={(e) => setManualRef(e.target.value.toUpperCase())}
                disabled={camp.status === 'closed'}
              />
            </div>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button
                type="submit"
                className="btn btn-primary"
                style={{ flex: 1 }}
                disabled={busy || camp.status === 'closed' || !manualRef.trim()}
              >
                Check in donor
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={camp.status === 'closed'}
                onClick={() => setScannerOpen((v) => !v)}
              >
                {scannerOpen ? 'Stop Camera' : 'Scan QR'}
              </button>
            </div>
          </form>

          {scannerOpen && <QrScanner onScan={handleQrScanned} onClose={() => setScannerOpen(false)} />}

          {showWalkIn && camp.status === 'open' && (
            <form
              onSubmit={handleWalkIn}
              style={{
                marginTop: '1.1rem',
                paddingTop: '1rem',
                borderTop: '1px solid var(--border)',
              }}
            >
              <h3 style={{ fontSize: '1rem', marginBottom: '0.65rem' }}>Walk-in Registration</h3>
              <div className="field">
                <label htmlFor="wi-name">Donor Name</label>
                <input
                  id="wi-name"
                  className="input"
                  required
                  value={walkInName}
                  onChange={(e) => setWalkInName(e.target.value)}
                  placeholder="Full name"
                />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 110px', gap: '0.5rem' }}>
                <div className="field">
                  <label htmlFor="wi-phone">Phone</label>
                  <input
                    id="wi-phone"
                    className="input"
                    value={walkInPhone}
                    onChange={(e) => setWalkInPhone(e.target.value)}
                    placeholder="98450..."
                  />
                </div>
                <div className="field">
                  <label htmlFor="wi-bg">Blood</label>
                  <select
                    id="wi-bg"
                    className="select"
                    value={walkInBg}
                    onChange={(e) => setWalkInBg(e.target.value)}
                  >
                    {['Unknown', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((bg) => (
                      <option key={bg} value={bg}>
                        {bg}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="field">
                <label htmlFor="wi-slot">Assign Available Slot</label>
                {openSlots.length === 0 ? (
                  <p className="small muted" style={{ margin: 0 }}>All slots are full.</p>
                ) : (
                  <select
                    id="wi-slot"
                    className="select"
                    value={walkInSlotId}
                    onChange={(e) => setWalkInSlotId(e.target.value)}
                  >
                    {openSlots.map((s) => (
                      <option key={s._id} value={s._id}>
                        {s.label} ({s.availableSeats} left)
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                disabled={busy || openSlots.length === 0}
              >
                Register Walk-in &amp; Assign Queue #
              </button>
            </form>
          )}
        </div>

        {/* Right Column: Now Serving + Waiting Queue */}
        <div className="card">
          <div className="card-header">
            <h2 style={{ margin: 0, fontSize: '1.2rem' }}>Current Queue</h2>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              {camp.status === 'open' && !currentlyServing && (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy || waitingQueue.length === 0}
                  onClick={handleCallNext}
                >
                  Call next
                </button>
              )}
              {camp.status === 'open' && currentlyServing && (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy}
                  onClick={handleCompleteVisit}
                >
                  Complete visit
                </button>
              )}
            </div>
          </div>

          <div className="now-serving-card">
            <div>
              <div className="small muted" style={{ fontWeight: 700, textTransform: 'uppercase' }}>
                Now Serving
              </div>
              {currentlyServing ? (
                <div>
                  <div style={{ fontSize: '1.25rem', fontWeight: 800 }}>
                    {currentlyServing.donorName}
                    {currentlyServing.isWalkIn ? ' (Walk-in)' : ''}
                  </div>
                  <div className="small muted">
                    <span className="mono">{currentlyServing.bookingRef}</span> &middot;{' '}
                    {currentlyServing.donorBloodGroup} &middot; {currentlyServing.slotLabel}
                  </div>
                </div>
              ) : (
                <div className="muted" style={{ fontWeight: 600 }}>
                  Desk idle — click &ldquo;Call next&rdquo; when ready
                </div>
              )}
            </div>
            <div className="queue-number-xl mono">
              #{formatQueueNum(currentlyServing?.queueNumber ?? camp.nowServingNumber)}
            </div>
          </div>

          <h3 style={{ fontSize: '1rem', marginBottom: '0.6rem' }}>
            Waiting Queue ({waitingQueue.length})
          </h3>
          {waitingQueue.length === 0 ? (
            <p className="muted small" style={{ margin: 0 }}>
              No donors waiting in queue.
            </p>
          ) : (
            <div className="queue-list">
              {waitingQueue.map((item) => (
                <div key={item._id} className="queue-item">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.9rem' }}>
                    <div className="queue-number-lg mono">#{formatQueueNum(item.queueNumber)}</div>
                    <div>
                      <div style={{ fontWeight: 700 }}>
                        {item.donorName} {item.isWalkIn && <span className="badge badge-waitlisted">Walk-in</span>}
                      </div>
                      <div className="small muted">
                        <span className="mono">{item.bookingRef}</span> &middot; {item.donorBloodGroup} &middot;{' '}
                        {item.slotLabel}
                      </div>
                    </div>
                  </div>
                  {isOrganiser && item.checkedInByName && (
                    <div className="small muted" style={{ textAlign: 'right' }}>
                      Checked in by <strong>{item.checkedInByName}</strong>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Lower Grid: Slot Occupancy, Analytics, Volunteers */}
      <div className="desk-lower-grid">
        <div className="card">
          <h3 style={{ fontSize: '1.05rem' }}>Slot Occupancy (IST)</h3>
          <div className="slot-list" style={{ marginTop: '0.5rem' }}>
            {slots.map((s) => (
              <div key={s._id} className="slot-row">
                <div>
                  <div style={{ fontWeight: 600, fontSize: '0.92rem' }}>{s.label}</div>
                  <div className="small muted">
                    {s.waitlistCount > 0 ? `${s.waitlistCount} on waitlist` : 'No waitlist'}
                  </div>
                </div>
                <div className="mono" style={{ fontWeight: 700 }}>
                  {s.bookedCount} / {s.capacity}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <h3 style={{ fontSize: '1.05rem' }}>Camp Analytics</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span className="muted">Busiest Hour</span>
              <strong>
                {analytics.busiestHour
                  ? `${analytics.busiestHour.label} (${analytics.busiestHour.count})`
                  : 'No bookings yet'}
              </strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span className="muted">Walk-in Donors</span>
              <strong>{analytics.walkInCount}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span className="muted">Average Wait Time</span>
              <strong>
                {analytics.averageWaitMinutes != null
                  ? `${analytics.averageWaitMinutes} min`
                  : 'Not enough data yet'}
              </strong>
            </div>
          </div>
        </div>

        {isOrganiser && (
          <div className="card">
            <h3 style={{ fontSize: '1.05rem' }}>Volunteers</h3>
            {volunteers.length === 0 ? (
              <p className="small muted">No volunteers assigned yet.</p>
            ) : (
              <ul style={{ paddingLeft: '1.1rem', marginTop: 0, marginBottom: '0.9rem' }}>
                {volunteers.map((v) => (
                  <li key={v._id} className="small">
                    <strong>{v.name}</strong> ({v.email})
                  </li>
                ))}
              </ul>
            )}
            <form onSubmit={handleAddVolunteer}>
              <div className="field">
                <label htmlFor="vol-email">Assign Volunteer by Email</label>
                <input
                  id="vol-email"
                  type="email"
                  className="input"
                  required
                  value={volEmail}
                  onChange={(e) => setVolEmail(e.target.value)}
                  placeholder="volunteer@bloodcamp.in"
                />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', marginBottom: '0.6rem' }}>
                <input
                  className="input"
                  value={volName}
                  onChange={(e) => setVolName(e.target.value)}
                  placeholder="Name (if new user)"
                />
                <input
                  type="password"
                  className="input"
                  value={volPassword}
                  onChange={(e) => setVolPassword(e.target.value)}
                  placeholder="Password (if new)"
                />
              </div>
              <button type="submit" className="btn btn-secondary btn-sm" disabled={busy}>
                Assign Volunteer
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
