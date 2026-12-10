import 'dotenv/config';
import { createApp } from './app.js';
import { ExpenseDatabase } from './db.js';

const PORT = Number(process.env.PORT) || 3001;
const DATABASE_PATH = process.env.DATABASE_PATH || 'data/expenses.db';
const INGEST_API_KEY = process.env.INGEST_API_KEY || '';
const OLLAMA_BASE_URL = process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434';

if (!INGEST_API_KEY) {
  console.warn(
    '[server] Warning: INGEST_API_KEY is not set. POST /api/expenses/ingest will reject all requests with 401.'
  );
}

const db = new ExpenseDatabase(DATABASE_PATH);
const app = createApp({
  db,
  ingestApiKey: INGEST_API_KEY,
  ollamaBaseUrl: OLLAMA_BASE_URL,
});

const server = app.listen(PORT, () => {
  console.log(`Expense Tracker API listening on http://localhost:${PORT}`);
});

const shutdown = () => {
  server.close(() => {
    db.close();
    process.exit(0);
  });
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
