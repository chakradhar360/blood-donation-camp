import mongoose from 'mongoose';

export async function connectDB(uri) {
  const isProd = process.env.NODE_ENV === 'production';
  const mongoUri = uri || process.env.MONGODB_URI;

  if (!mongoUri) {
    if (isProd) {
      throw new Error('MONGODB_URI environment variable is required in production');
    }
    return mongoose.connect('mongodb://127.0.0.1:27017/blood_camp?replicaSet=rs0');
  }

  mongoose.set('strictQuery', true);
  await mongoose.connect(mongoUri);
  return mongoose.connection;
}
