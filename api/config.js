function readFirebaseConfigFromEnv() {
  if (process.env.FIREBASE_CONFIG_JSON) {
    try {
      const parsed = JSON.parse(process.env.FIREBASE_CONFIG_JSON);
      if (parsed && parsed.apiKey && parsed.projectId) {
        return parsed;
      }
    } catch {
      // Ignore malformed JSON and try individual env vars below
    }
  }

  const apiKey = process.env.FIREBASE_API_KEY || process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  const projectId = process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  if (!apiKey || !projectId) return null;

  return {
    apiKey,
    authDomain:
      process.env.FIREBASE_AUTH_DOMAIN ||
      process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ||
      `${projectId}.firebaseapp.com`,
    projectId,
    storageBucket:
      process.env.FIREBASE_STORAGE_BUCKET ||
      process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ||
      `${projectId}.firebasestorage.app`,
    messagingSenderId:
      process.env.FIREBASE_MESSAGING_SENDER_ID ||
      process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ||
      '',
    appId: process.env.FIREBASE_APP_ID || process.env.NEXT_PUBLIC_FIREBASE_APP_ID || '',
  };
}

export default function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Método no permitido' });
  }

  const firebaseConfig = readFirebaseConfigFromEnv();
  const hasGroq = Boolean(process.env.GROQ_API_KEY || process.env.LOGOS_Y_TRAMA);
  const hasGemini = Boolean(process.env.GEMINI_API_KEY);
  const dailyLimit = Math.min(
    Math.max(Number(process.env.AI_DAILY_LIMIT_PER_USER) || 120, 10),
    300
  );

  return res.status(200).json({
    firebaseConfig,
    firebaseConfigured: Boolean(firebaseConfig),
    aiEnabled: hasGroq || hasGemini,
    aiProviders: [
      ...(hasGroq ? ['Groq Free (Llama 3.3 / 3.1)'] : []),
      ...(hasGemini ? ['Google Gemini Free (2.5 Flash)'] : []),
    ],
    dailyLimit,
  });
}
