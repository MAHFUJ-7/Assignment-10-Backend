import { pathToFileURL } from 'node:url';
import app from './app.js';
import { env } from './config/env.js';
import { closeMongoDB, connectToMongoDB } from './config/db.js';

export async function startServer() {
  try {
    await connectToMongoDB();
  } catch (error) {
    console.error('Initial MongoDB connection failed:', error.message);
  }

  const server = app.listen(env.port, () => {
    console.log(`Hemora API listening on port ${env.port}`);
  });

  const shutdown = (signal) => {
    console.log(`${signal} received — closing server.`);
    const forceExit = setTimeout(() => process.exit(1), 10000);
    forceExit.unref();
    server.close(async () => {
      try {
        await closeMongoDB();
      } finally {
        process.exit(0);
      }
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  return server;
}

const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  startServer();
}
