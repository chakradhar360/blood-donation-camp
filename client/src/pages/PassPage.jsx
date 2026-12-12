import { useEffect, useState, useCallback } from 'react';
import { Link, useParams } from 'react-router-dom';
import { API_BASE, apiRequest, formatISTDate, formatQueueNum } from '../api.js';
import QrCodeBox from '../components/QrCodeBox.jsx';

export default function PassPage() {
  const { id } = useParams();
  const [booking, setBooking] = useState(null);
  const [queueState, setQueueState] = useState(null);
  const [campSlots, setCampSlots] = useState([]);
  const [showReschedule, setShowReschedule] = useState(false);
  const [selectedSlotId, setSelectedSlotId] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  const loadBooking = useCallback(async () => {
    try {
      const data = await apiRequest(`/api/bookings/${id}`);
      setBooking(data.booking);
      if (data.booking?.camp?._id) {
        const campData = await apiRequest(`/api/camps/${data.booking.camp._id}`);
        setCampSlots(campData.camp?.slots || []);
      }
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadBooking();
  }, [loadBooking]);

  // Subscribe to live camp queue SSE so donor's phone updates in real time
  useEffect(() => {
    if (!booking?.camp?._id) return undefined;
    const es = new EventSource(`${API_BASE}/api/camps/${booking.camp._id}/queue-stream`, {
      withCredentials: true,
    });

    es.onopen = () => {
      loadBooking();
    };

    es.addEventListener('queue_update', (evt) => {
      try {
        const payload = JSON.parse(evt.data);
        setQueueState(payload);
        // Refresh booking if status might have changed (e.g. waitlist promoted, checked in, serving, completed)
        loadBooking();
      } catch {
        // Ignore parse error
      }
    });

    return () => es.close();
  }, [booking?.camp?._id, loadBooking]);

  async function handleCancel() {
    if (!window.confirm('Cancel this booking? If you have a confirmed seat, it will be released to the waitlist.')) {
      return;
    }
    setBusy(true);
    setFeedback({ type: '', text: '' });
    try {
      await apiRequest(`/api/bookings/${id}/cancel`, { method: 'POST' });
      setFeedback({ type: 'success', text: 'Booking cancelled. You may rebook another slot if needed.' });
      await loadBooking();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function handleReschedule(e) {
    e.preventDefault();
    if (!selectedSlotId) return;
    setBusy(true);
    setFeedback({ type: '', text: '' });
    try {
      await apiRequest(`/api/bookings/${id}/reschedule`, {
        method: 'POST',
        body: { newSlotId: selectedSlotId },
      });
      setShowReschedule(false);
      setFeedback({ type: 'success', text: 'Slot rescheduled! Your QR pass has been updated.' });
      await loadBooking();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function handleDownloadCertificate() {
    setBusy(true);
    setFeedback({ type: '', text: '' });
    try {
      const res = await fetch(`${API_BASE}/api/bookings/${booking._id}/certificate`, {
        credentials: 'include',
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `Download failed (${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `certificate-${booking.bookingRef}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="container-narrow">
        <p className="muted">Loading your pass...</p>
      </div>
    );
  }

  if (!booking) {
    return (
      <div className="container-narrow">
        <div className="alert alert-error">{feedback.text || 'Pass not found'}</div>
        <Link to="/bookings" className="btn btn-secondary">
          Back to My Bookings
        </Link>
      </div>
    );
  }

  const nowServing = queueState?.nowServingNumber ?? booking.camp?.nowServingNumber ?? 0;
  const isPaused = queueState?.checkInPaused ?? booking.camp?.checkInPaused ?? false;
  const pauseMsg = queueState?.pauseMessage || booking.camp?.pauseMessage || '';

  let aheadCount = booking.peopleAhead ?? 0;
  if (queueState?.waitingQueueNumbers && booking.queueNumber != null) {
    aheadCount = queueState.waitingQueueNumbers.filter((n) => n < booking.queueNumber).length;
  }

  const availableRescheduleSlots = campSlots.filter(
    (s) => String(s._id) !== String(booking.slotId) && s.availableSeats > 0
  );

  return (
    <div className="container-narrow">
      <div style={{ marginBottom: '0.75rem' }}>
        <Link to="/bookings" className="small">
          &larr; All My Bookings
        </Link>
      </div>

      {feedback.text && (
        <div className={`alert ${feedback.type === 'error' ? 'alert-error' : 'alert-success'}`}>
          {feedback.text}
        </div>
      )}

      {isPaused && (
        <div className="alert alert-warning">
          <strong>Desk Paused:</strong> {pauseMsg || 'Check-in is temporarily paused. Your place is safe.'}
        </div>
      )}

      <div className="pass-card">
        <div className="pass-header">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
            <span className="small" style={{ opacity: 0.9, fontWeight: 600 }}>
              DONOR PASS &middot; IST
            </span>
            <span className={`badge badge-${booking.status}`}>{booking.status.replace('_', ' ')}</span>
          </div>
          <h2>{booking.camp?.title}</h2>
          <div className="small" style={{ opacity: 0.95 }}>
            {booking.camp?.venue}
          </div>
        </div>

        <div className="pass-body">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '1rem' }}>
            <div>
              <div className="small muted">Date</div>
              <div style={{ fontWeight: 700 }}>{formatISTDate(booking.camp?.date)}</div>
            </div>
            <div>
              <div className="small muted">Time Slot (IST)</div>
              <div style={{ fontWeight: 700 }}>{booking.slot?.label}</div>
            </div>
          </div>

          {booking.status === 'checked_in' && booking.queueNumber != null && (
            <div className="live-queue-box">
              <div className="small muted" style={{ fontWeight: 600 }}>
                LIVE QUEUE STATUS
              </div>
              <div className="live-queue-big mono">#{formatQueueNum(booking.queueNumber)}</div>
              <p style={{ margin: '0.4rem 0 0', fontWeight: 600 }}>
                Your number is {booking.queueNumber}. Now serving {nowServing || 'none yet'}.{' '}
                {aheadCount === 0
                  ? 'You are next in line!'
                  : `${aheadCount} ${aheadCount === 1 ? 'person is' : 'people are'} ahead of you.`}
              </p>
            </div>
          )}

          {booking.status === 'serving' && (
            <div className="live-queue-box" style={{ background: 'var(--accent-soft)', borderColor: 'var(--accent)' }}>
              <div className="live-queue-big mono">#{formatQueueNum(booking.queueNumber)}</div>
              <p style={{ margin: '0.4rem 0 0', fontWeight: 700, color: 'var(--accent)' }}>
                Now serving you! Please proceed to the donation desk.
              </p>
            </div>
          )}

          {booking.status === 'completed' && (
            <div className="alert alert-success" style={{ textAlign: 'center' }}>
              <strong>Visit Completed!</strong> Thank you for attending.
              <div style={{ marginTop: '0.75rem' }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={busy}
                  onClick={handleDownloadCertificate}
                >
                  {busy ? 'Downloading...' : 'Download Attendance Certificate (PDF)'}
                </button>
              </div>
            </div>
          )}

          {booking.status === 'waitlisted' && (
            <div className="alert alert-warning">
              <strong>You are on the Waitlist (#{booking.waitlistPosition || 1}).</strong>
              <div className="small" style={{ marginTop: '0.25rem' }}>
                If a confirmed donor cancels, you will be promoted automatically and your QR pass will activate here.
              </div>
            </div>
          )}

          {['confirmed', 'checked_in', 'serving'].includes(booking.status) && (
            <div className="qr-frame">
              <QrCodeBox value={booking.qrToken} size={220} />
              <div className="pass-ref mono">{booking.bookingRef}</div>
              <div className="small muted" style={{ marginTop: '0.25rem' }}>
                Random pass token &middot; No personal details in QR
              </div>
            </div>
          )}

          {['confirmed', 'waitlisted'].includes(booking.status) && booking.camp?.status === 'open' && (
            <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', marginTop: '1rem' }}>
              {booking.status === 'confirmed' && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ flex: 1 }}
                  disabled={busy}
                  onClick={() => {
                    setShowReschedule((v) => !v);
                    if (availableRescheduleSlots[0]) setSelectedSlotId(availableRescheduleSlots[0]._id);
                  }}
                >
                  Reschedule Slot
                </button>
              )}
              <button
                type="button"
                className="btn btn-danger-outline"
                style={{ flex: 1 }}
                disabled={busy}
                onClick={handleCancel}
              >
                Cancel Booking
              </button>
            </div>
          )}

          {showReschedule && booking.status === 'confirmed' && (
            <form
              onSubmit={handleReschedule}
              style={{
                marginTop: '1rem',
                padding: '0.9rem',
                background: 'var(--bg)',
                borderRadius: '10px',
                border: '1px solid var(--border)',
              }}
            >
              <div className="field">
                <label htmlFor="reschedule-slot">Switch to another slot</label>
                {availableRescheduleSlots.length === 0 ? (
                  <p className="small muted" style={{ margin: 0 }}>
                    No other slots currently have open seats.
                  </p>
                ) : (
                  <select
                    id="reschedule-slot"
                    className="select"
                    value={selectedSlotId}
                    onChange={(e) => setSelectedSlotId(e.target.value)}
                  >
                    {availableRescheduleSlots.map((s) => (
                      <option key={s._id} value={s._id}>
                        {s.label} ({s.availableSeats} seats left)
                      </option>
                    ))}
                  </select>
                )}
              </div>
              {availableRescheduleSlots.length > 0 && (
                <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
                  {busy ? 'Switching...' : 'Confirm Reschedule'}
                </button>
              )}
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
