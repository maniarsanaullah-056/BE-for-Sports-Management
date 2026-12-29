import mongoose from 'mongoose';

export async function connectDatabase(config) {
  const db = mongoose.createConnection(config.uri, {
    dbName: config.dbName, serverSelectionTimeoutMS: 15000, connectTimeoutMS: 15000,
    autoIndex: false, autoCreate: false, maxPoolSize: 15,
  });
  try {
    await db.asPromise();
    const topology = await db.db.admin().command({ hello: 1 });
    if (!topology.setName) throw new Error('A MongoDB replica set is required.');
    return db;
  } catch (error) {
    await db.close().catch(() => {});
    if (error.message === 'A MongoDB replica set is required.') throw error;
    throw new Error('Could not connect to MongoDB. Check the connection and permissions.', { cause: error });
  }
}
