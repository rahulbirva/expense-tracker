import 'dotenv/config';
import { createApp } from './app.js';
import { ExpenseDatabase } from './db.js';

const PORT = Number(process.env.PORT) || 3001;
const HOST = process.env.HOST || '0.0.0.0';
const DATABASE_PATH = process.env.DATABASE_PATH || 'data/expenses.db';
const INGEST_API_KEY = process.env.INGEST_API_KEY || '';
const OLLAMA_BASE_URL =
  process.env.OLLAMA_BASE_URL?.trim() ??
  (process.env.NODE_ENV !== 'production' ? 'http://127.0.0.1:11434' : '');
const OLLAMA_MODEL = process.env.OLLAMA_MODEL?.trim() || 'qwen2.5:7b';
const GROQ_API_KEY = process.env.GROQ_API_KEY?.trim() || '';
const GROQ_MODEL = process.env.GROQ_MODEL?.trim() || 'llama-3.1-8b-instant';

if (!INGEST_API_KEY) {
  console.info(
    '[server] INGEST_API_KEY is not set; POST /api/expenses/ingest will resolve users via per-user webhook_token.'
  );
}

async function startServer() {
  const db = new ExpenseDatabase(DATABASE_PATH);
  await db.init();
  console.log(
    `[db] Initialized ${db.isTurso ? 'Turso libSQL' : `local SQLite (${DATABASE_PATH})`}`
  );

  const app = createApp({
    db,
    ingestApiKey: INGEST_API_KEY,
    llmConfig: {
      ollamaBaseUrl: OLLAMA_BASE_URL,
      ollamaModel: OLLAMA_MODEL,
      groqApiKey: GROQ_API_KEY,
      groqModel: GROQ_MODEL,
    },
  });

  const server = app.listen(PORT, HOST, () => {
    console.log(`Expense Tracker API listening on http://${HOST}:${PORT}`);
  });

  const shutdown = () => {
    server.close(() => {
      db.close();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

startServer().catch((error) => {
  console.error('[server] Fatal startup error:', error);
  process.exit(1);
});
