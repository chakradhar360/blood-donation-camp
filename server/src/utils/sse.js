// Native Server-Sent Events (SSE) hub per camp
// Separates:
// 1. deskClients: restricted to the camp's organiser and assigned volunteers (full desk snapshot)
// 2. donorClients: public/donor queue status for a camp (non-personal queue numbers & pause status)

const deskClients = new Map(); // campId -> Set<res>
const donorClients = new Map(); // campId -> Set<res>

function addClient(map, campId, res) {
  const key = String(campId);
  if (!map.has(key)) map.set(key, new Set());
  map.get(key).add(res);
}

function removeClient(map, campId, res) {
  const key = String(campId);
  const set = map.get(key);
  if (!set) return;
  set.delete(res);
  if (set.size === 0) map.delete(key);
}

export function initSSEHeaders(res) {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }
}

export function sendSSEEvent(res, event, data) {
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

export function registerDeskClient(campId, res) {
  addClient(deskClients, campId, res);
  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(heartbeat);
      removeClient(deskClients, campId, res);
    }
  }, 25000);

  const cleanup = () => {
    clearInterval(heartbeat);
    removeClient(deskClients, campId, res);
  };

  res.on('close', cleanup);
  res.on('error', cleanup);
}

export function registerDonorClient(campId, res) {
  addClient(donorClients, campId, res);
  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(heartbeat);
      removeClient(donorClients, campId, res);
    }
  }, 25000);

  const cleanup = () => {
    clearInterval(heartbeat);
    removeClient(donorClients, campId, res);
  };

  res.on('close', cleanup);
  res.on('error', cleanup);
}

export function broadcastToDesk(campId, event, payload) {
  const set = deskClients.get(String(campId));
  if (!set) return;
  for (const res of set) {
    try {
      sendSSEEvent(res, event, payload);
    } catch {
      // Ignore broken pipes; 'close' handler cleans up
    }
  }
}

export function broadcastToDonors(campId, event, payload) {
  const set = donorClients.get(String(campId));
  if (!set) return;
  for (const res of set) {
    try {
      sendSSEEvent(res, event, payload);
    } catch {
      // Ignore broken pipes
    }
  }
}
