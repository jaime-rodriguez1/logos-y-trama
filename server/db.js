import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'logos-y-trama.db');
export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');

const AVATAR_COLORS = [
  '#B45309',
  '#0F766E',
  '#D97706',
  '#4F46E5',
  '#0D9488',
  '#92400E',
  '#4338CA',
  '#115E59',
];

export function pickColorForEmail(email) {
  let hash = 0;
  for (let i = 0; i < email.length; i += 1) {
    hash = (hash * 31 + email.charCodeAt(i)) >>> 0;
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

export function normalizeEmail(email = '') {
  return String(email).trim().toLowerCase();
}

export function genId(prefix = '') {
  const raw = crypto.randomBytes(8).toString('hex');
  return prefix ? `${prefix}_${raw}` : raw;
}

export function nowIso() {
  return new Date().toISOString();
}

export function countWordsFromHtml(html = '') {
  const text = String(html)
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return 0;
  return text.split(' ').filter(Boolean).length;
}

export function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      email TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      color TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS documents (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      subtitle TEXT NOT NULL DEFAULT '',
      mode TEXT NOT NULL DEFAULT 'reflexion_filosofia',
      status TEXT NOT NULL DEFAULT 'borrador',
      content TEXT NOT NULL DEFAULT '',
      word_goal INTEGER NOT NULL DEFAULT 1000,
      compass_thesis TEXT NOT NULL DEFAULT '',
      compass_tone TEXT NOT NULL DEFAULT '',
      compass_question TEXT NOT NULL DEFAULT '',
      compass_audience TEXT NOT NULL DEFAULT '',
      access_policy TEXT NOT NULL DEFAULT 'restricted',
      owner_email TEXT NOT NULL,
      is_sample INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_edited_by TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS collaborators (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      email TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'editor',
      invited_by TEXT NOT NULL,
      invite_message TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL,
      UNIQUE(document_id, email)
    );

    CREATE TABLE IF NOT EXISTS milestones (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      objective TEXT NOT NULL DEFAULT '',
      phase TEXT NOT NULL DEFAULT 'desarrollo',
      status TEXT NOT NULL DEFAULT 'pendiente',
      position INTEGER NOT NULL DEFAULT 0,
      anchor_heading TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notes (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      category TEXT NOT NULL DEFAULT 'observacion',
      title TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL,
      quote_excerpt TEXT NOT NULL DEFAULT '',
      resolved INTEGER NOT NULL DEFAULT 0,
      author_email TEXT NOT NULL,
      author_name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS influences (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      author TEXT NOT NULL,
      work TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'filosofia',
      key_idea TEXT NOT NULL DEFAULT '',
      impact TEXT NOT NULL DEFAULT '',
      added_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS versions (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      label TEXT NOT NULL,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      word_count INTEGER NOT NULL DEFAULT 0,
      author_email TEXT NOT NULL,
      author_name TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_collab_email ON collaborators(email);
    CREATE INDEX IF NOT EXISTS idx_collab_doc ON collaborators(document_id);
    CREATE INDEX IF NOT EXISTS idx_milestones_doc ON milestones(document_id);
    CREATE INDEX IF NOT EXISTS idx_notes_doc ON notes(document_id);
    CREATE INDEX IF NOT EXISTS idx_influences_doc ON influences(document_id);
    CREATE INDEX IF NOT EXISTS idx_versions_doc ON versions(document_id);
  `);

  seedSampleDocuments();
}

function seedSampleDocuments() {
  const existing = db.prepare('SELECT COUNT(*) as count FROM documents').get();
  if (existing && existing.count > 0) return;

  const t = nowIso();
  const demoEmail = 'taller@logosytrama.app';

  db.prepare(
    `INSERT OR IGNORE INTO users (email, name, color, created_at) VALUES (?, ?, ?, ?)`
  ).run(demoEmail, 'Editorial Logos y Trama', '#B54A2A', t);

  // Sample 1: Filosofía & Psicología
  const doc1Id = 'doc_arquitectura_silencio';
  const doc1Content = `<h2>I. El ruido como refugio involuntario</h2>
<p>Rara vez advertimos hasta qué punto el ruido cotidiano —notificaciones, tareas encadenadas, conversaciones de paso— funciona menos como una distracción externa y más como una <strong>defensa psicológica</strong>. Cuando todo calla, lo que emerge no es la nada, sino aquello que habíamos pospuesto escuchar.</p>
<blockquote>«El hombre que no se atreve a conversar con su propia sombra termina confundiéndola con el mundo exterior.»</blockquote>
<h2>II. La sombra y la escucha atenta</h2>
<p>Desde una mirada psicológica, el silencio actúa como un espejo sin marco. En los primeros minutos genera inquietud porque suspende el personaje social que sostenemos ante los demás. Sin embargo, si permanecemos en ese umbral sin huir hacia el siguiente estímulo, la inquietud se transforma gradualmente en lucidez.</p>
<p>Aquí aparece una tensión fértil: <em>¿buscamos tranquilidad para anestesiar el conflicto, o claridad para comprenderlo?</em> La filosofía estoica y la psicología analítica coinciden en que la serenidad auténtica no nace de evitar la fricción interna, sino de integrarla con conciencia.</p>
<h2>III. Hacia una ética de la pausa</h2>
<p>Escribir sobre lo que pensamos y sentimos es una forma disciplinada de habitar el silencio. Al poner palabras precisas a una emoción difusa, reducimos su poder ciego y la convertimos en territorio explorable.</p>`;

  db.prepare(`
    INSERT INTO documents (
      id, title, subtitle, mode, status, content, word_goal,
      compass_thesis, compass_tone, compass_question, compass_audience,
      access_policy, owner_email, is_sample, created_at, updated_at, last_edited_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
  `).run(
    doc1Id,
    'La arquitectura del silencio y la sombra interior',
    'Notas sobre la resistencia a estar a solas con la propia mente',
    'reflexion_psicologia',
    'en_revision',
    doc1Content,
    900,
    'El silencio no es ausencia de contenido, sino el espacio donde la mente deja de defenderse y permite integrar la sombra personal.',
    'Contemplativo, preciso y cercano, sin tono académico rígido',
    '¿Por qué tememos los espacios sin estímulos y qué se revela cuando sostenemos esa incomodidad?',
    'Lectores interesados en autoconocimiento, filosofía práctica y psicología profunda',
    'link_edit',
    demoEmail,
    t,
    t,
    demoEmail
  );

  const milestones1 = [
    ['ms_1', 'I. El ruido como refugio', 'Mostrar cómo la hiperactividad cotidiana funciona como escudo emocional.', 'apertura', 'pulido', 0, 'I. El ruido como refugio involuntario'],
    ['ms_2', 'II. La sombra y la escucha', 'Conectar la incomodidad inicial del silencio con la integración psicológica.', 'desarrollo', 'en_curso', 1, 'II. La sombra y la escucha atenta'],
    ['ms_3', 'III. Contraargumento: aislamiento vs. soledad', 'Distinguir la soledad fértil de la rumiación obsesiva o el encierro.', 'tension', 'pendiente', 2, ''],
    ['ms_4', 'IV. Ética de la pausa y escritura', 'Cerrar con una práctica concreta: escribir para traducir emoción en conciencia.', 'sintesis', 'en_curso', 3, 'III. Hacia una ética de la pausa'],
  ];

  const insertMs = db.prepare(`
    INSERT INTO milestones (id, document_id, title, objective, phase, status, position, anchor_heading, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const m of milestones1) {
    insertMs.run(m[0], doc1Id, m[1], m[2], m[3], m[4], m[5], m[6], demoEmail, t);
  }

  const insertNote = db.prepare(`
    INSERT INTO notes (id, document_id, category, title, body, quote_excerpt, resolved, author_email, author_name, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
  `);
  insertNote.run(
    'note_1',
    doc1Id,
    'contraargumento',
    'Matizar silencio vs. rumiación',
    'Conviene aclarar que para alguien atravesando ansiedad aguda, el silencio absoluto puede intensificar pensamientos intrusivos. Proponer la escritura estructurada como puente.',
    'si permanecemos en ese umbral sin huir hacia el siguiente estímulo',
    demoEmail,
    'Editorial Logos y Trama',
    t,
    t
  );
  insertNote.run(
    'note_2',
    doc1Id,
    'pregunta',
    'Pregunta socrática para el cierre',
    '¿Qué cambia en nuestras decisiones diarias cuando escuchamos primero lo que evitamos sentir?',
    '',
    demoEmail,
    'Editorial Logos y Trama',
    t,
    t
  );

  const insertInf = db.prepare(`
    INSERT INTO influences (id, document_id, author, work, category, key_idea, impact, added_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertInf.run(
    'inf_1',
    doc1Id,
    'Carl Gustav Jung',
    'Arquetipos e inconsciente colectivo',
    'psicologia',
    'Lo que no se hace consciente regresa en forma de destino o proyección.',
    'Sostiene la metáfora central de la sombra que emerge cuando cede el ruido social.',
    demoEmail,
    t
  );
  insertInf.run(
    'inf_2',
    doc1Id,
    'Séneca',
    'Cartas a Lucilio (Epístola II y LVI)',
    'filosofia',
    'El sosiego no depende del silencio exterior sino de la armonía interior.',
    'Aporta la tensión entre calma superficial y lucidez estoica.',
    demoEmail,
    t
  );
  insertInf.run(
    'inf_3',
    doc1Id,
    'Byung-Chul Han',
    'La sociedad del cansancio',
    'filosofia',
    'La hiperatención fragmenta la vida contemplativa y erosiona la escucha profunda.',
    'Contextualiza por qué el ruido contemporáneo se siente normalizado.',
    demoEmail,
    t
  );

  db.prepare(`
    INSERT INTO versions (id, document_id, label, title, content, word_count, author_email, author_name, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'ver_1',
    doc1Id,
    'Borrador inicial de estructura',
    'La arquitectura del silencio y la sombra interior',
    doc1Content,
    countWordsFromHtml(doc1Content),
    demoEmail,
    'Editorial Logos y Trama',
    t
  );

  // Sample 2: Historia / Narrativa
  const doc2Id = 'doc_cartografo_relojes';
  const doc2Content = `<h2>Escena 1 — La tienda al final de la lluvia</h2>
<p>En la calle de los Talleres había un hombre que no reparaba relojes: los <em>detenía</em> en la hora exacta que cada cliente elegía recordar. Su escaparate no mostraba engranajes brillantes, sino esferas quietas con pequeñas tarjetas escritas a lápiz: <em>17:42, estación del norte</em>; <em>03:15, el fin de la fiebre</em>.</p>
<p>Clara entró con un reloj de bolsillo envuelto en un pañuelo gris. No dijo su nombre. Solo apoyó el metal frío sobre el mostrador de nogal y preguntó si era posible detener un instante que todavía no había ocurrido.</p>
<hr />
<h2>Escena 2 — El precio de fijar el tiempo</h2>
<p>El relojero levantó la lupa de latón y la miró con la paciencia de quien ha escuchado demasiadas confesiones disfrazadas de encargos.</p>
<blockquote>—Puedo frenar cualquier aguja —respondió en voz baja—. Pero aquello que congelas deja de crecer contigo.</blockquote>`;

  db.prepare(`
    INSERT INTO documents (
      id, title, subtitle, mode, status, content, word_goal,
      compass_thesis, compass_tone, compass_question, compass_audience,
      access_policy, owner_email, is_sample, created_at, updated_at, last_edited_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
  `).run(
    doc2Id,
    'El cartógrafo de los relojes detenidos',
    'Relato breve sobre la memoria, la nostalgia y el miedo al cambio',
    'historia',
    'borrador',
    doc2Content,
    1500,
    'Una mujer busca congelar un momento futuro para protegerse de la pérdida, pero descubre que intentar fijar el tiempo impide vivirlo.',
    'Poético, atmosférico, melancólico con destellos de realismo mágico',
    '¿Qué sacrificio exige aferrarse a un instante perfecto frente a aceptar el paso del tiempo?',
    'Relato literario de ficción filosófica',
    'link_edit',
    demoEmail,
    t,
    t,
    demoEmail
  );

  const milestones2 = [
    ['ms_21', 'Escena 1: Llegada de Clara', 'Presentar el oficio insólito del relojero y la petición imposible de Clara.', 'apertura', 'pulido', 0, 'Escena 1 — La tienda al final de la lluvia'],
    ['ms_22', 'Escena 2: La advertencia del relojero', 'Establecer el costo simbólico de congelar el tiempo.', 'desarrollo', 'en_curso', 1, 'Escena 2 — El precio de fijar el tiempo'],
    ['ms_23', 'Escena 3: El secreto del reloj de bolsillo', 'Revelar a quién pertenecía el reloj y por qué Clara teme el próximo jueves.', 'tension', 'pendiente', 2, ''],
    ['ms_24', 'Desenlace: Las agujas vuelven a moverse', 'Clara decide dejar correr el mecanismo; símbolo final bajo la lluvia.', 'cierre', 'pendiente', 3, ''],
  ];
  for (const m of milestones2) {
    insertMs.run(m[0], doc2Id, m[1], m[2], m[3], m[4], m[5], m[6], demoEmail, t);
  }

  insertNote.run(
    'note_21',
    doc2Id,
    'personaje',
    'Arco de Clara',
    'Clara cree que controlar la memoria evita el duelo. Su transformación ocurre cuando comprende que la belleza del instante radica precisamente en su fugacidad.',
    'preguntó si era posible detener un instante que todavía no había ocurrido',
    demoEmail,
    'Editorial Logos y Trama',
    t,
    t
  );
  insertNote.run(
    'note_22',
    doc2Id,
    'atmosfera',
    'Motivos sensoriales recurrentes',
    'Mantener el contraste entre el tic-tac húmedo de la lluvia afuera y el silencio metálico dentro de la relojería.',
    '',
    demoEmail,
    'Editorial Logos y Trama',
    t,
    t
  );

  insertInf.run(
    'inf_21',
    doc2Id,
    'Jorge Luis Borges',
    'El milagro secreto / Ficciones',
    'literatura',
    'El tiempo suspendido como espacio donde se revela la verdad íntima de un destino.',
    'Inspira la premisa metafísica de la tienda y su economía de palabras.',
    demoEmail,
    t
  );
  insertInf.run(
    'inf_22',
    doc2Id,
    'Italo Calvino',
    'Las ciudades invisibles',
    'literatura',
    'Objetos y lugares cotidianos como metáforas exactas del deseo y la memoria.',
    'Guía el ritmo cadencioso de las descripciones breves.',
    demoEmail,
    t
  );

  db.prepare(`
    INSERT INTO versions (id, document_id, label, title, content, word_count, author_email, author_name, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'ver_21',
    doc2Id,
    'Apertura y premisa (Escenas 1-2)',
    'El cartógrafo de los relojes detenidos',
    doc2Content,
    countWordsFromHtml(doc2Content),
    demoEmail,
    'Editorial Logos y Trama',
    t
  );
}

export function upsertUser(email, name) {
  const norm = normalizeEmail(email);
  const cleanName = String(name || '').trim() || norm.split('@')[0];
  const color = pickColorForEmail(norm);
  const existing = db.prepare('SELECT * FROM users WHERE email = ?').get(norm);
  if (existing) {
    if (cleanName && cleanName !== existing.name) {
      db.prepare('UPDATE users SET name = ? WHERE email = ?').run(cleanName, norm);
      return { ...existing, name: cleanName };
    }
    return existing;
  }
  const created_at = nowIso();
  db.prepare(
    'INSERT INTO users (email, name, color, created_at) VALUES (?, ?, ?, ?)'
  ).run(norm, cleanName, color, created_at);
  return { email: norm, name: cleanName, color, created_at };
}

export function getUserRoleForDocument(doc, email) {
  const norm = normalizeEmail(email);
  if (!doc) return null;
  if (doc.owner_email === norm) return 'owner';

  const collab = db
    .prepare('SELECT role, status FROM collaborators WHERE document_id = ? AND email = ?')
    .get(doc.id, norm);
  if (collab) return collab.role;

  if (doc.access_policy === 'link_edit' || doc.is_sample === 1) return 'editor';
  if (doc.access_policy === 'link_read') return 'reader';
  return null;
}

export function getFullDocumentBundle(docId, requesterEmail) {
  const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(docId);
  if (!doc) return null;

  const role = getUserRoleForDocument(doc, requesterEmail);
  if (!role) return { forbidden: true };

  // Auto-mark pending invite as accepted once the invited email opens the doc
  const norm = normalizeEmail(requesterEmail);
  db.prepare(
    `UPDATE collaborators SET status = 'accepted' WHERE document_id = ? AND email = ? AND status = 'pending'`
  ).run(docId, norm);

  const collaborators = db
    .prepare(
      `SELECT c.*, u.name as user_name, u.color as user_color
       FROM collaborators c
       LEFT JOIN users u ON u.email = c.email
       WHERE c.document_id = ?
       ORDER BY c.created_at ASC`
    )
    .all(docId);

  const ownerUser = db
    .prepare('SELECT email, name, color FROM users WHERE email = ?')
    .get(doc.owner_email);

  const milestones = db
    .prepare('SELECT * FROM milestones WHERE document_id = ? ORDER BY position ASC, created_at ASC')
    .all(docId);

  const notes = db
    .prepare('SELECT * FROM notes WHERE document_id = ? ORDER BY resolved ASC, created_at DESC')
    .all(docId);

  const influences = db
    .prepare('SELECT * FROM influences WHERE document_id = ? ORDER BY created_at DESC')
    .all(docId);

  const versions = db
    .prepare('SELECT * FROM versions WHERE document_id = ? ORDER BY created_at DESC')
    .all(docId);

  return {
    document: doc,
    role,
    owner: ownerUser || {
      email: doc.owner_email,
      name: doc.owner_email.split('@')[0],
      color: pickColorForEmail(doc.owner_email),
    },
    collaborators,
    milestones,
    notes,
    influences,
    versions,
  };
}
