import mongoose from 'mongoose';

export async function openDatabase({ uri, dbName }) {
  const connection = mongoose.createConnection(uri, {
    dbName, serverSelectionTimeoutMS: 5000, connectTimeoutMS: 5000,
    maxPoolSize: 10, autoIndex: false, autoCreate: false,
  });
  try {
    await connection.asPromise();
    await connection.db.command({ ping: 1 }, { timeoutMS: 2000 });
    return connection;
  } catch {
    await connection.close().catch(() => {});
    throw new Error('MongoDB is unavailable. Check the Sports Management URI, network access and database permissions.');
  }
}
