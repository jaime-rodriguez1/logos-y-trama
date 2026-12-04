// Vercel Serverless Function: Real AI Mentor with strict 100% Free-Tier guardrails
// Supports Groq Free Tier (primary, up to 14,400 req/day on 8B + 1,000 req/day on 70B, no credit card)
// and Google Gemini Free Tier (fallback/alternative, no billing required).

const DEFAULT_DAILY_LIMIT_PER_USER = Math.min(
  Math.max(Number(process.env.AI_DAILY_LIMIT_PER_USER) || 120, 10),
  300
);
const GLOBAL_DAILY_HARD_CAP = Math.min(
  Math.max(Number(process.env.AI_GLOBAL_DAILY_CAP) || 900, 50),
  5000
);
const PER_MINUTE_LIMIT_PER_USER = 12;
const MAX_OUTPUT_TOKENS = 850;
const MAX_PROMPT_CHARS = 3000;
const MAX_CONTEXT_CHARS = 3500;

// In-memory warm-instance rate limiter (protects free-tier RPM/RPD quotas alongside provider hard caps)
const usageState = {
  dayKey: '',
  globalCount: 0,
  byKey: new Map(),
};

function getUtcDayKey() {
  return new Date().toISOString().slice(0, 10);
}

function getClientKey(req, userEmail) {
  const ip =
    (req.headers['x-forwarded-for'] || '').split(',')[0].trim() ||
    req.socket?.remoteAddress ||
    'anon';
  const normalizedEmail = String(userEmail || '').trim().toLowerCase().slice(0, 80);
  return normalizedEmail ? `${normalizedEmail}|${ip}` : ip;
}

function checkAndIncrementQuota(clientKey) {
  const today = getUtcDayKey();
  if (usageState.dayKey !== today) {
    usageState.dayKey = today;
    usageState.globalCount = 0;
    usageState.byKey.clear();
  }

  if (usageState.globalCount >= GLOBAL_DAILY_HARD_CAP) {
    return {
      allowed: false,
      status: 429,
      error:
        'Se alcanzó el límite diario gratuito global del servidor para garantizar costo $0. Se restablece automáticamente mañana (00:00 UTC).',
      remaining: 0,
      limit: DEFAULT_DAILY_LIMIT_PER_USER,
    };
  }

  const now = Date.now();
  const entry = usageState.byKey.get(clientKey) || { dayCount: 0, minuteTimestamps: [] };
  entry.minuteTimestamps = entry.minuteTimestamps.filter((ts) => now - ts < 60_000);

  if (entry.minuteTimestamps.length >= PER_MINUTE_LIMIT_PER_USER) {
    return {
      allowed: false,
      status: 429,
      error:
        'Vas muy rápido: espera unos segundos para mantener el uso dentro del plan 100 % gratuito.',
      remaining: Math.max(0, DEFAULT_DAILY_LIMIT_PER_USER - entry.dayCount),
      limit: DEFAULT_DAILY_LIMIT_PER_USER,
    };
  }

  if (entry.dayCount >= DEFAULT_DAILY_LIMIT_PER_USER) {
    return {
      allowed: false,
      status: 429,
      error: `Has alcanzado tu cuota generosa de ${DEFAULT_DAILY_LIMIT_PER_USER} consultas gratuitas hoy. Se reinicia mañana a las 00:00 UTC para mantener todo 100 % gratis.`,
      remaining: 0,
      limit: DEFAULT_DAILY_LIMIT_PER_USER,
    };
  }

  entry.dayCount += 1;
  entry.minuteTimestamps.push(now);
  usageState.byKey.set(clientKey, entry);
  usageState.globalCount += 1;

  return {
    allowed: true,
    remaining: Math.max(0, DEFAULT_DAILY_LIMIT_PER_USER - entry.dayCount),
    limit: DEFAULT_DAILY_LIMIT_PER_USER,
  };
}

function buildMessages({ mode, question, docTitle, docCategory, docThesis, focusPassage, history }) {
  const modeDescriptions = {
    socratic:
      'Modo Preguntas Socráticas: formula 3 a 4 preguntas filosóficas incisivas que desafíen supuestos implícitos del texto y abran nuevas vetas de pensamiento.',
    psychology:
      'Modo Profundidad Psicológica: analiza el subtexto emocional, sesgos cognitivos, mecanismos de defensa o motivaciones profundas presentes en el texto.',
    next_step:
      'Modo Sugerir Siguiente Paso: propone 3 movimientos estructurales, argumentativos o narrativos concretos para continuar el escrito con fuerza.',
    chat:
      'Modo Consulta Libre: el usuario puede preguntarte sobre CUALQUIER tema (filosofía, psicología, narrativa, ciencia, historia, edición, lluvia de ideas o cualquier duda general). Si la pregunta se relaciona con su escrito actual, intégralo de forma inteligente; si es sobre otro tema general, responde de forma directa, completa y clara.',
  };

  const systemPrompt = [
    'Eres el Mentor IA de "Logos & Trama", un asistente intelectual culto, claro, empático y versátil en español.',
    'Puedes responder preguntas sobre CUALQUIER tema que el usuario consulte, además de ayudar a profundizar reflexiones filosóficas, análisis psicológicos e historias narrativas.',
    modeDescriptions[mode] || modeDescriptions.chat,
    'Responde en español bien redactado, conciso pero sustancioso (máximo ~350 palabras salvo que pidan desarrollo), usando viñetas limpias cuando ayude a la claridad.',
  ].join('\n');

  const safeTitle = String(docTitle || 'Sin título').slice(0, 180);
  const safeCategory = String(docCategory || 'General').slice(0, 60);
  const safeThesis = String(docThesis || '').slice(0, 500);
  const safePassage = String(focusPassage || '').slice(0, MAX_CONTEXT_CHARS);
  const safeQuestion = String(question || '').trim().slice(0, MAX_PROMPT_CHARS);

  const contextBlock = safePassage
    ? `Contexto del documento activo en el editor:\n- Título: "${safeTitle}" (${safeCategory})${safeThesis ? `\n- Tesis/Rumbo: "${safeThesis}"` : ''}\n- Fragmento/Texto:\n"""\n${safePassage}\n"""`
    : `Documento activo: "${safeTitle}" (${safeCategory}).`;

  const cleanHistory = Array.isArray(history)
    ? history
        .slice(-6)
        .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
        .map((m) => ({ role: m.role, content: m.content.slice(0, 1200) }))
    : [];

  let userPrompt = safeQuestion;
  if (!userPrompt) {
    userPrompt =
      mode === 'socratic'
        ? 'Analiza el fragmento anterior y ofréceme preguntas socráticas profundas.'
        : mode === 'psychology'
          ? 'Analiza la profundidad psicológica, motivaciones y subtexto del fragmento anterior.'
          : 'Sugiéreme los mejores siguientes pasos estructurales o narrativos para continuar este escrito.';
  }

  const combinedSystemPrompt = `${systemPrompt}\n\n${contextBlock}`;

  return {
    systemPrompt: combinedSystemPrompt,
    messages: [
      { role: 'system', content: combinedSystemPrompt },
      ...cleanHistory,
      { role: 'user', content: userPrompt },
    ],
    geminiPrompt: `${cleanHistory
      .map((m) => `${m.role === 'user' ? 'Usuario' : 'Mentor'}: ${m.content}`)
      .join('\n\n')}${cleanHistory.length ? '\n\n' : ''}${userPrompt}`,
  };
}

let cachedDiscoveredModels = null;

async function discoverGeminiModels(apiKey) {
  if (Array.isArray(cachedDiscoveredModels) && cachedDiscoveredModels.length > 0) {
    return cachedDiscoveredModels;
  }
  try {
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`
    );
    if (!resp.ok) return [];
    const data = await resp.json();
    const candidates = (data.models || [])
      .filter(
        (m) =>
          Array.isArray(m.supportedGenerationMethods) &&
          m.supportedGenerationMethods.includes('generateContent') &&
          /gemini/i.test(m.name || '') &&
          !/embedding|imagen|veo|tts|audio|robotics|computer-use/i.test(m.name || '')
      )
      .map((m) => String(m.name).replace(/^models\//, ''));

    // Prefer flash models first (fastest & most generous free tier)
    const flashFirst = [
      ...candidates.filter((n) => /flash/i.test(n)),
      ...candidates.filter((n) => !/flash/i.test(n)),
    ];
    cachedDiscoveredModels = flashFirst.slice(0, 6);
    return cachedDiscoveredModels;
  } catch {
    return [];
  }
}

async function callGemini(systemPrompt, geminiPrompt) {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim().replace(/^["']|["']$/g, '');
  if (!apiKey) return { text: null, error: 'Falta GEMINI_API_KEY en Vercel' };

  const baseModels = ['gemini-flash-latest', 'gemini-flash-lite-latest'];
  const discovered = await discoverGeminiModels(apiKey);
  const models = [...new Set([...baseModels, ...discovered])];
  let lastError = '';

  for (const model of models) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: geminiPrompt }] }],
          generationConfig: {
            temperature: 0.72,
            maxOutputTokens: 1500,
          },
        }),
      });

      if (resp.ok) {
        const data = await resp.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (text) {
          return { text, provider: 'Gemini Free', model };
        }
        const finishReason = data?.candidates?.[0]?.finishReason || data?.promptFeedback?.blockReason || 'vacío';
        lastError = `Gemini (${model}) sin texto (${finishReason})`;
        continue;
      }

      const errBody = await resp.text().catch(() => '');
      lastError = `Gemini ${resp.status} (${model}): ${errBody.slice(0, 140)}`;
      if (resp.status === 401 || resp.status === 403) {
        return {
          text: null,
          error: `Clave GEMINI_API_KEY rechazada por Google (${resp.status}). Verifica que sea una clave gratuita de Google AI Studio.`,
        };
      }
    } catch (e) {
      lastError = `Gemini red (${model}): ${e.message}`;
    }
  }

  return { text: null, error: lastError };
}

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método no permitido' });
  }

  const hasGemini = Boolean((process.env.GEMINI_API_KEY || '').trim().replace(/^["']|["']$/g, ''));
  if (!hasGemini) {
    return res.status(503).json({
      error:
        'Falta configurar GEMINI_API_KEY en Vercel (es 100 % gratis en aistudio.google.com/app/apikey).',
      code: 'AI_NOT_CONFIGURED',
    });
  }

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  const clientKey = getClientKey(req, body.userEmail);
  const quota = checkAndIncrementQuota(clientKey);
  if (!quota.allowed) {
    return res.status(quota.status).json({
      error: quota.error,
      code: 'FREE_QUOTA_REACHED',
      remaining: quota.remaining,
      limit: quota.limit,
    });
  }

  try {
    const built = buildMessages({
      mode: body.mode || 'chat',
      question: body.question || '',
      docTitle: body.docTitle,
      docCategory: body.docCategory,
      docThesis: body.docThesis,
      focusPassage: body.focusPassage,
      history: body.history,
    });

    const geminiRes = await callGemini(built.systemPrompt, built.geminiPrompt);
    if (!geminiRes.text) {
      const entry = usageState.byKey.get(clientKey);
      if (entry && entry.dayCount > 0) entry.dayCount -= 1;
      if (usageState.globalCount > 0) usageState.globalCount -= 1;

      console.error('Mentor IA Gemini error:', geminiRes.error);
      return res.status(502).json({
        error: `${geminiRes.error || 'No se pudo obtener respuesta de Gemini'}.`,
        code: 'PROVIDER_ERROR',
        remaining: Math.min(DEFAULT_DAILY_LIMIT_PER_USER, quota.remaining + 1),
        limit: quota.limit,
      });
    }

    return res.status(200).json({
      text: geminiRes.text,
      provider: geminiRes.provider,
      model: geminiRes.model,
      remaining: quota.remaining,
      limit: quota.limit,
    });
  } catch (err) {
    console.error('Mentor IA error:', err);
    return res.status(502).json({
      error: 'No se pudo contactar al Mentor IA en este momento. Intenta nuevamente.',
      remaining: quota.remaining,
      limit: quota.limit,
    });
  }
}
