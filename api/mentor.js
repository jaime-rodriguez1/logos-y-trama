// Vercel Serverless Function: Real AI Mentor with strict 100% Free-Tier guardrails
// Uses Google Gemini Free Tier only (no billing required), with per-request timeouts,
// quick retry on 503 overload, stable flash-model fallbacks and quota refunds on failure.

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

// Total time budget for all Gemini attempts. Must stay safely below vercel.json maxDuration (30 s)
// so the function ALWAYS answers with clean JSON instead of a Vercel 504 timeout page.
const TOTAL_BUDGET_MS = Math.min(Math.max(Number(process.env.AI_TOTAL_BUDGET_MS) || 24_000, 8_000), 27_000);
const PER_ATTEMPT_MAX_MS = 15_000;
const MAX_MODEL_ATTEMPTS = 4;
const DISCOVERY_TTL_MS = 30 * 60_000;

let discoveryCache = { at: 0, models: [] };
const deadModels = new Set(); // models that answered 404 for this key (never retry them on this instance)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(500, timeoutMs));
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

// Only stable, fast, free-tier friendly models (no -exp / preview / pro / thinking / image / live models,
// which have zero or tiny free quotas and frequently return 429/503/404).
export function filterStableFreeModels(names) {
  const usable = names.filter(
    (n) =>
      /^gemini-/i.test(n) &&
      /flash/i.test(n) &&
      !/embedding|imagen|veo|tts|audio|robotics|computer-use|image|live|exp|preview|thinking|pro|learnlm|\d{3,}$/i.test(n)
  );
  // Newest stable versions first (e.g. 2.5 before 2.0), full flash before lite
  return usable.sort((a, b) => {
    const va = parseFloat((a.match(/(\d+(?:\.\d+)?)/) || [0, 0])[1]);
    const vb = parseFloat((b.match(/(\d+(?:\.\d+)?)/) || [0, 0])[1]);
    if (vb !== va) return vb - va;
    return Number(/lite/i.test(a)) - Number(/lite/i.test(b));
  });
}

async function discoverGeminiModels(apiKey) {
  if (Date.now() - discoveryCache.at < DISCOVERY_TTL_MS) return discoveryCache.models;
  try {
    const resp = await fetchWithTimeout(
      `https://generativelanguage.googleapis.com/v1beta/models?pageSize=200&key=${encodeURIComponent(apiKey)}`,
      {},
      2_500
    );
    if (!resp.ok) {
      discoveryCache = { at: Date.now(), models: [] };
      return [];
    }
    const data = await resp.json();
    const names = (data.models || [])
      .filter(
        (m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent')
      )
      .map((m) => String(m.name).replace(/^models\//, ''));
    discoveryCache = { at: Date.now(), models: filterStableFreeModels(names).slice(0, 4) };
    return discoveryCache.models;
  } catch {
    discoveryCache = { at: Date.now(), models: [] };
    return [];
  }
}

export function extractGeminiText(data) {
  const parts = data?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';
  return parts
    .filter((p) => p && typeof p.text === 'string' && !p.thought)
    .map((p) => p.text)
    .join('')
    .trim();
}

// Maps the last technical failure to a clear Spanish message for the user
export function describeProviderFailure(kind, detail = '') {
  switch (kind) {
    case 'overloaded':
      return {
        status: 503,
        retryAfter: 20,
        error:
          'Los servidores gratuitos de Google Gemini están saturados en este momento (error 503 "UNAVAILABLE / model overloaded"). No es un fallo de tu cuenta ni de la app: es una congestión temporal de Google. Intenta de nuevo en 20–60 segundos; tu consulta no se descontó de la cuota.',
      };
    case 'rate_limited':
      return {
        status: 429,
        retryAfter: 60,
        error:
          'Google Gemini aplicó su límite gratuito por minuto/día a la clave del servidor (error 429). Espera alrededor de un minuto y vuelve a intentarlo; tu consulta no se descontó de la cuota.',
      };
    case 'timeout':
      return {
        status: 504,
        retryAfter: 15,
        error:
          'Google Gemini tardó demasiado en responder (posible congestión temporal). Intenta de nuevo en unos segundos o formula una pregunta más breve; tu consulta no se descontó de la cuota.',
      };
    case 'blocked':
      return {
        status: 422,
        retryAfter: 0,
        error: `Gemini no generó texto para esta consulta (${detail || 'filtro de seguridad'}). Reformula la pregunta e inténtalo de nuevo.`,
      };
    default:
      return {
        status: 502,
        retryAfter: 15,
        error: `No se pudo obtener respuesta de Gemini en este momento. Intenta nuevamente en unos segundos. (Detalle técnico: ${String(detail).slice(0, 160)})`,
      };
  }
}

export async function callGemini(systemPrompt, geminiPrompt, { fetchImpl, budgetMs = TOTAL_BUDGET_MS } = {}) {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim().replace(/^["']|["']$/g, '');
  if (!apiKey) return { text: null, kind: 'config', error: 'Falta GEMINI_API_KEY en Vercel' };

  const doFetch = fetchImpl || fetchWithTimeout;
  const startedAt = Date.now();
  const remainingMs = () => budgetMs - (Date.now() - startedAt);

  const baseModels = ['gemini-flash-latest', 'gemini-flash-lite-latest'];
  const discovered = fetchImpl ? [] : await discoverGeminiModels(apiKey);
  const models = [...new Set([...baseModels, ...discovered])]
    .filter((m) => !deadModels.has(m))
    .slice(0, MAX_MODEL_ATTEMPTS);

  const seenKinds = new Set();
  let lastDetail = '';

  for (const model of models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const left = remainingMs();
      if (left < 2_500) break;
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const generationConfig = { temperature: 0.72, maxOutputTokens: 2048 };
        // Gemini 2.5 Flash "thinking" eats output tokens and adds latency; disable it on explicit 2.5 flash models.
        if (/^gemini-2\.5-flash/i.test(model)) generationConfig.thinkingConfig = { thinkingBudget: 0 };

        const resp = await doFetch(
          url,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemPrompt }] },
              contents: [{ role: 'user', parts: [{ text: geminiPrompt }] }],
              generationConfig,
            }),
          },
          Math.min(PER_ATTEMPT_MAX_MS, left - 500)
        );

        if (resp.ok) {
          const data = await resp.json();
          const text = extractGeminiText(data);
          if (text) return { text, provider: 'Gemini Free', model };
          const finishReason = data?.candidates?.[0]?.finishReason || data?.promptFeedback?.blockReason || 'vacío';
          lastDetail = `${model} sin texto (${finishReason})`;
          if (/SAFETY|BLOCK|PROHIBITED|RECITATION/i.test(finishReason)) {
            return { text: null, kind: 'blocked', error: finishReason };
          }
          seenKinds.add('other');
          break; // try next model
        }

        const errBody = await resp.text().catch(() => '');
        lastDetail = `Gemini ${resp.status} (${model}): ${errBody.slice(0, 160)}`;

        if (resp.status === 401 || resp.status === 403) {
          return {
            text: null,
            kind: 'auth',
            error: `Clave GEMINI_API_KEY rechazada por Google (${resp.status}). Verifica que sea una clave gratuita válida de Google AI Studio.`,
          };
        }
        if (resp.status === 404) {
          deadModels.add(model);
          seenKinds.add('other');
          break;
        }
        if (resp.status === 429) {
          seenKinds.add('rate_limited');
          break; // each model has its own free quota → jump to the next one
        }
        if (resp.status >= 500) {
          seenKinds.add('overloaded');
          if (attempt === 0 && remainingMs() > 8_000) {
            await sleep(800);
            continue; // one quick retry on the same model
          }
          break;
        }
        seenKinds.add('other');
        break;
      } catch (e) {
        if (e?.name === 'AbortError') {
          seenKinds.add('timeout');
          lastDetail = `${model} superó el tiempo de espera`;
        } else {
          seenKinds.add('other');
          lastDetail = `Gemini red (${model}): ${e?.message || e}`;
        }
        break;
      }
    }
    if (remainingMs() < 2_500) {
      seenKinds.add('timeout');
      break;
    }
  }

  const kind = seenKinds.has('overloaded')
    ? 'overloaded'
    : seenKinds.has('rate_limited')
      ? 'rate_limited'
      : seenKinds.has('timeout')
        ? 'timeout'
        : 'other';
  return { text: null, kind, error: lastDetail || 'sin detalle' };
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

  let body = {};
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    if (!body || typeof body !== 'object' || Array.isArray(body)) body = {};
  } catch {
    return res.status(400).json({ error: 'Solicitud inválida: el cuerpo no es JSON válido.', code: 'BAD_REQUEST' });
  }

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

  // Failed calls never count against the user's free quota
  const refundQuota = () => {
    const entry = usageState.byKey.get(clientKey);
    if (entry) {
      if (entry.dayCount > 0) entry.dayCount -= 1;
      entry.minuteTimestamps.pop();
    }
    if (usageState.globalCount > 0) usageState.globalCount -= 1;
  };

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
      refundQuota();
      console.error('Mentor IA Gemini error:', geminiRes.kind, geminiRes.error);

      if (geminiRes.kind === 'auth' || geminiRes.kind === 'config') {
        return res.status(503).json({
          error: geminiRes.error,
          code: 'AI_NOT_CONFIGURED',
          remaining: Math.min(DEFAULT_DAILY_LIMIT_PER_USER, quota.remaining + 1),
          limit: quota.limit,
        });
      }

      const failure = describeProviderFailure(geminiRes.kind, geminiRes.error);
      if (failure.retryAfter) res.setHeader('Retry-After', String(failure.retryAfter));
      return res.status(failure.status).json({
        error: failure.error,
        code: geminiRes.kind === 'blocked' ? 'CONTENT_BLOCKED' : 'PROVIDER_BUSY',
        reason: geminiRes.kind,
        retryAfter: failure.retryAfter,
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
    refundQuota();
    console.error('Mentor IA error:', err);
    return res.status(502).json({
      error: 'No se pudo contactar al Mentor IA en este momento. Intenta nuevamente en unos segundos.',
      code: 'PROVIDER_BUSY',
      reason: 'other',
      remaining: Math.min(DEFAULT_DAILY_LIMIT_PER_USER, quota.remaining + 1),
      limit: quota.limit,
    });
  }
}
