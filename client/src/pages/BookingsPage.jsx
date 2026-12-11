import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest, formatISTDate, formatQueueNum } from '../api.js';

export default function BookingsPage() {
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    apiRequest('/api/bookings/mine')
      .then((data) => setBookings(data.bookings))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="container" style={{ maxWidth: '820px' }}>
      <div className="card-header" style={{ marginBottom: '1.25rem' }}>
        <h1 style={{ margin: 0 }}>My Bookings &amp; Passes</h1>
        <Link to="/" className="btn btn-secondary btn-sm">
          Browse Camps
        </Link>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {loading ? (
        <p className="muted">Loading your bookings...</p>
      ) : bookings.length === 0 ? (
        <div className="card">
          <p className="muted" style={{ marginBottom: '0.75rem' }}>
            You haven&apos;t booked any blood donation slots yet.
          </p>
          <Link to="/" className="btn btn-primary">
            Find a Camp
          </Link>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {bookings.map((b) => (
            <div key={b._id} className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.25rem' }}>
                  <span className={`badge badge-${b.status}`}>{b.status.replace('_', ' ')}</span>
                  <span className="mono" style={{ fontWeight: 700 }}>{b.bookingRef}</span>
                  {b.queueNumber != null && (
                    <span className="mono" style={{ fontWeight: 800, color: 'var(--accent)' }}>
                      Queue #{formatQueueNum(b.queueNumber)}
                    </span>
                  )}
                </div>
                <div style={{ fontWeight: 700, fontSize: '1.05rem' }}>{b.camp?.title}</div>
                <div className="small muted">
                  {formatISTDate(b.camp?.date)} &middot; {b.slot?.label} &middot; {b.camp?.venue}
                </div>
              </div>

              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <Link to={`/pass/${b._id}`} className="btn btn-primary btn-sm">
                  Open Pass
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
