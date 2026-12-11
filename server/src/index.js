import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDB } from './config/db.js';
import { createApp } from './app.js';
import { getJwtSecret } from './middleware/auth.js';

const PORT = Number(process.env.PORT) || 5000;
const HOST = '0.0.0.0';

async function start() {
  // Fail fast in production if required secrets are missing
  getJwtSecret();

  await connectDB();
  console.log('Connected to MongoDB');

  const app = createApp();
  const server = app.listen(PORT, HOST, () => {
    console.log(`Blood Camp Server listening on http://${HOST}:${PORT}`);
  });

  const shutdown = async (signal) => {
    console.log(`${signal} received, shutting down gracefully...`);
    server.close(async () => {
      await mongoose.connection.close();
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
