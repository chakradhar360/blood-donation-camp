import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiRequest, formatISTDate } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';

export default function HomePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [camps, setCamps] = useState([]);
  const [venueQuery, setVenueQuery] = useState('');
  const [dateQuery, setDateQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const [busySlotId, setBusySlotId] = useState(null);

  async function loadCamps(venue = venueQuery, date = dateQuery) {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (venue.trim()) params.set('venue', venue.trim());
      if (date.trim()) params.set('date', date.trim());
      const qs = params.toString();
      const data = await apiRequest(`/api/camps${qs ? `?${qs}` : ''}`);
      setCamps(data.camps);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadCamps('', '');
  }, []);

  function handleSearch(e) {
    e.preventDefault();
    loadCamps(venueQuery, dateQuery);
  }

  function handleReset() {
    setVenueQuery('');
    setDateQuery('');
    loadCamps('', '');
  }

  async function handleBook(campId, slotId, joinWaitlist = false) {
    if (!user) {
      navigate('/auth');
      return;
    }
    setBusySlotId(slotId);
    setFeedback({ type: '', text: '' });
    try {
      const data = await apiRequest('/api/bookings', {
        method: 'POST',
        body: { campId, slotId, joinWaitlist },
      });
      navigate(`/pass/${data.booking._id}`);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setBusySlotId(null);
    }
  }

  return (
    <div className="container">
      <div style={{ marginBottom: '1.25rem' }}>
        <h1 style={{ marginBottom: '0.3rem' }}>Upcoming Blood Donation Camps</h1>
        <p className="muted" style={{ margin: 0 }}>
          Browse camps by date and venue. All slot times are in <strong>Asia/Kolkata (IST)</strong>.
        </p>
      </div>

      <form className="card filter-bar" onSubmit={handleSearch}>
        <div className="field" style={{ marginBottom: 0 }}>
          <label htmlFor="venue-filter">Venue, campus, or city</label>
          <input
            id="venue-filter"
            className="input"
            placeholder="e.g. Bengaluru, RV Campus, Indiranagar"
            value={venueQuery}
            onChange={(e) => setVenueQuery(e.target.value)}
          />
        </div>
        <div className="field" style={{ marginBottom: 0 }}>
          <label htmlFor="date-filter">Date (IST)</label>
          <input
            id="date-filter"
            type="date"
            className="input"
            value={dateQuery}
            onChange={(e) => setDateQuery(e.target.value)}
          />
        </div>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button type="submit" className="btn btn-primary">
            Filter
          </button>
          <button type="button" className="btn btn-secondary" onClick={handleReset}>
            Clear
          </button>
        </div>
      </form>

      {feedback.text && (
        <div className={`alert ${feedback.type === 'error' ? 'alert-error' : 'alert-success'}`}>
          {feedback.text}
        </div>
      )}

      {loading ? (
        <p className="muted">Loading camps...</p>
      ) : camps.length === 0 ? (
        <div className="card">
          <p className="muted" style={{ margin: 0 }}>
            No camps match your search. Try clearing the filters.
          </p>
        </div>
      ) : (
        <div className="camps-grid">
          {camps.map((camp) => (
            <div key={camp._id} className="card">
              <div className="card-header">
                <div>
                  <h2 style={{ fontSize: '1.2rem', marginBottom: '0.2rem' }}>{camp.title}</h2>
                  <div className="small muted">{camp.venue}</div>
                </div>
                <span className={`badge badge-${camp.status}`}>{camp.status}</span>
              </div>

              <div className="small" style={{ marginBottom: '0.5rem' }}>
                <strong>{formatISTDate(camp.date)}</strong> &middot; {camp.startTime}–{camp.endTime} IST
              </div>
              {camp.description && (
                <p className="small muted" style={{ marginTop: 0, marginBottom: '0.75rem' }}>
                  {camp.description}
                </p>
              )}

              <div className="slot-list">
                {camp.slots.map((slot) => {
                  const isFull = slot.availableSeats <= 0;
                  return (
                    <div key={slot._id} className="slot-row">
                      <div>
                        <div style={{ fontWeight: 600, fontSize: '0.95rem' }}>{slot.label}</div>
                        <div className="small muted">
                          {isFull ? (
                            <span>
                              Full ({slot.bookedCount}/{slot.capacity})
                              {slot.waitlistCount > 0 ? ` · ${slot.waitlistCount} waitlisted` : ''}
                            </span>
                          ) : (
                            <span>
                              <strong>{slot.availableSeats}</strong> of {slot.capacity} seats left
                            </span>
                          )}
                        </div>
                      </div>

                      {camp.status === 'open' ? (
                        isFull ? (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            disabled={busySlotId === slot._id}
                            onClick={() => handleBook(camp._id, slot._id, true)}
                          >
                            {busySlotId === slot._id ? 'Joining...' : 'Join Waitlist'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={busySlotId === slot._id}
                            onClick={() => handleBook(camp._id, slot._id, false)}
                          >
                            {busySlotId === slot._id ? 'Booking...' : 'Book Slot'}
                          </button>
                        )
                      ) : (
                        <span className="small muted">Closed</span>
                      )}
                    </div>
                  );
                })}
              </div>

              {!user && (
                <p className="small muted" style={{ marginTop: '0.75rem', marginBottom: 0 }}>
                  <Link to="/auth">Sign in or register</Link> to book a slot and get your QR pass.
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
