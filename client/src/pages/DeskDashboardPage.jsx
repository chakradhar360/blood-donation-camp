import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest, formatISTDate } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';

export default function DeskDashboardPage() {
  const { user } = useAuth();
  const [camps, setCamps] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState('');
  const [venue, setVenue] = useState('');
  const [city, setCity] = useState('Bengaluru');
  const [date, setDate] = useState('');
  const [slots, setSlots] = useState([
    { label: '09:00 AM – 10:00 AM IST', startTime: '09:00', endTime: '10:00', capacity: 10 },
    { label: '10:00 AM – 11:00 AM IST', startTime: '10:00', endTime: '11:00', capacity: 10 },
  ]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function loadMyCamps() {
    setLoading(true);
    try {
      const data = await apiRequest('/api/camps/mine');
      setCamps(data.camps);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadMyCamps();
  }, []);

  function addSlotRow() {
    setSlots((prev) => [
      ...prev,
      { label: '11:00 AM – 12:00 PM IST', startTime: '11:00', endTime: '12:00', capacity: 10 },
    ]);
  }

  function updateSlot(idx, field, value) {
    setSlots((prev) => prev.map((s, i) => (i === idx ? { ...s, [field]: value } : s)));
  }

  function removeSlot(idx) {
    setSlots((prev) => prev.filter((_, i) => i !== idx));
  }

  async function handleCreateCamp(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await apiRequest('/api/camps', {
        method: 'POST',
        body: { title, venue, city, date, slots },
      });
      setShowCreate(false);
      setTitle('');
      setVenue('');
      setDate('');
      await loadMyCamps();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="container">
      <div className="card-header" style={{ marginBottom: '1.25rem' }}>
        <div>
          <h1 style={{ marginBottom: '0.2rem' }}>Organiser &amp; Volunteer Desk</h1>
          <p className="muted" style={{ margin: 0 }}>
            Select a camp to open its live check-in desk and queue.
          </p>
        </div>
        {user?.role === 'organiser' && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setShowCreate((v) => !v)}
          >
            {showCreate ? 'Close Form' : '+ Create New Camp'}
          </button>
        )}
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {showCreate && user?.role === 'organiser' && (
        <form className="card" style={{ marginBottom: '1.5rem' }} onSubmit={handleCreateCamp}>
          <h2 style={{ fontSize: '1.15rem' }}>Create New Blood Donation Camp</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.75rem' }}>
            <div className="field">
              <label htmlFor="camp-title">Camp Title</label>
              <input
                id="camp-title"
                className="input"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Koramangala Tech Park Drive"
              />
            </div>
            <div className="field">
              <label htmlFor="camp-venue">Venue</label>
              <input
                id="camp-venue"
                className="input"
                required
                value={venue}
                onChange={(e) => setVenue(e.target.value)}
                placeholder="e.g. Atrium Hall, Block B"
              />
            </div>
            <div className="field">
              <label htmlFor="camp-city">City</label>
              <input
                id="camp-city"
                className="input"
                required
                value={city}
                onChange={(e) => setCity(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="camp-date">Date (IST)</label>
              <input
                id="camp-date"
                type="date"
                className="input"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
          </div>

          <div style={{ marginTop: '0.5rem', marginBottom: '0.75rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
              <strong>Time Slots (IST)</strong>
              <button type="button" className="btn btn-secondary btn-sm" onClick={addSlotRow}>
                + Add Slot
              </button>
            </div>
            {slots.map((slot, idx) => (
              <div
                key={idx}
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1.5fr 110px 110px 100px auto',
                  gap: '0.5rem',
                  marginBottom: '0.5rem',
                  alignItems: 'center',
                }}
              >
                <input
                  className="input"
                  value={slot.label}
                  onChange={(e) => updateSlot(idx, 'label', e.target.value)}
                  placeholder="Label (e.g. 09:00 AM – 10:00 AM IST)"
                  required
                />
                <input
                  type="time"
                  className="input"
                  value={slot.startTime}
                  onChange={(e) => updateSlot(idx, 'startTime', e.target.value)}
                  required
                />
                <input
                  type="time"
                  className="input"
                  value={slot.endTime}
                  onChange={(e) => updateSlot(idx, 'endTime', e.target.value)}
                  required
                />
                <input
                  type="number"
                  min={1}
                  className="input"
                  value={slot.capacity}
                  onChange={(e) => updateSlot(idx, 'capacity', Number(e.target.value))}
                  required
                />
                {slots.length > 1 && (
                  <button type="button" className="btn btn-danger-outline btn-sm" onClick={() => removeSlot(idx)}>
                    Remove
                  </button>
                )}
              </div>
            ))}
          </div>

          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Creating...' : 'Create Camp'}
          </button>
        </form>
      )}

      {loading ? (
        <p className="muted">Loading your camps...</p>
      ) : camps.length === 0 ? (
        <div className="card">
          <p className="muted" style={{ margin: 0 }}>
            No camps assigned to your account yet.
          </p>
        </div>
      ) : (
        <div className="camps-grid">
          {camps.map((camp) => (
            <div key={camp._id} className="card">
              <div className="card-header">
                <div>
                  <h2 style={{ fontSize: '1.15rem', marginBottom: '0.2rem' }}>{camp.title}</h2>
                  <div className="small muted">{camp.venue}</div>
                </div>
                <span className={`badge badge-${camp.status}`}>{camp.status}</span>
              </div>
              <div className="small" style={{ marginBottom: '1rem' }}>
                <strong>{formatISTDate(camp.date)}</strong> &middot; {camp.slots?.length || 0} slots
              </div>
              <Link to={`/desk/${camp._id}`} className="btn btn-primary" style={{ width: '100%' }}>
                Open Live Camp Desk
              </Link>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
