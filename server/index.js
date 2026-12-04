import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import {
  db,
  initSchema,
  upsertUser,
  normalizeEmail,
  genId,
  nowIso,
  countWordsFromHtml,
  getUserRoleForDocument,
  getFullDocumentBundle,
} from './db.js';
import { buildInvitationEmail } from './email.js';
import { createRealtimeHub } from './realtime.js';

initSchema();

const app = express();
app.use(express.json({ limit: '5mb' }));

const server = http.createServer(app);
const realtime = createRealtimeHub(server);

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function getRequesterEmail(req) {
  return normalizeEmail(req.headers['x-user-email'] || '');
}

function getRequesterUser(req) {
  const email = getRequesterEmail(req);
  if (!email || !EMAIL_REGEX.test(email)) return null;
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (user) return user;
  return upsertUser(email, email.split('@')[0]);
}

function requireUser(req, res, next) {
  const user = getRequesterUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Identifícate con un correo electrónico válido.' });
  }
  req.user = user;
  next();
}

function getTemplateForMode(mode) {
  const templates = {
    reflexion_filosofia: {
      subtitle: 'Ensayo y exploración filosófica',
      content: `<h2>I. Pregunta de partida</h2><p>Toda reflexión sólida nace de una inquietud que no admite respuestas automáticas. ¿Qué supuesto cotidiano merece ser examinado hoy?</p><h2>II. Desarrollo y tensiones</h2><p>Desarrolla aquí tu línea principal de pensamiento, confrontándola con posibles objeciones...</p><blockquote>«Inserta aquí una cita clave o una formulación que condense el núcleo de tu tesis.»</blockquote><h2>III. Síntesis abierta</h2><p>¿Qué nueva perspectiva o pregunta deja abierta esta reflexión?</p>`,
      compass_thesis: '',
      compass_tone: 'Lúcido, reflexivo y riguroso',
      compass_question: '',
      word_goal: 1000,
      milestones: [
        { title: 'Planteamiento de la pregunta', objective: 'Definir el problema y por qué importa hoy.', phase: 'apertura', status: 'en_curso', anchor_heading: 'I. Pregunta de partida' },
        { title: 'Argumento central y matices', objective: 'Sostener la tesis con ejemplos e influencias.', phase: 'desarrollo', status: 'pendiente', anchor_heading: 'II. Desarrollo y tensiones' },
        { title: 'Objeción o contraargumento', objective: 'Poner a prueba la idea desde la postura contraria.', phase: 'tension', status: 'pendiente', anchor_heading: '' },
        { title: 'Síntesis y apertura', objective: 'Cerrar con claridad sin clausurar el diálogo.', phase: 'sintesis', status: 'pendiente', anchor_heading: 'III. Síntesis abierta' },
      ],
    },
    reflexion_psicologia: {
      subtitle: 'Exploración psicológica y emocional',
      content: `<h2>I. La observación inicial</h2><p>Describe el patrón emocional, vínculo o conducta que motiva esta reflexión...</p><h2>II. Raíces y mecanismos internos</h2><p>¿Qué necesidad protege este patrón? ¿Qué emoción subyace debajo de la superficie?</p><h2>III. Comprensión e integración</h2><p>¿Qué cambio de mirada permite transformar la experiencia sin negarla?</p>`,
      compass_thesis: '',
      compass_tone: 'Empático, profundo y honesto',
      compass_question: '',
      word_goal: 900,
      milestones: [
        { title: 'Escena o síntoma observado', objective: 'Anclar la reflexión en una experiencia reconocible.', phase: 'apertura', status: 'en_curso', anchor_heading: 'I. La observación inicial' },
        { title: 'Dinámica psicológica', objective: 'Explorar defensas, creencias y necesidades subyacentes.', phase: 'desarrollo', status: 'pendiente', anchor_heading: 'II. Raíces y mecanismos internos' },
        { title: 'Punto de inflexión', objective: 'Identificar la resistencia o paradoja emocional.', phase: 'tension', status: 'pendiente', anchor_heading: '' },
        { title: 'Integración y práctica', objective: 'Traducir la comprensión en una postura vital.', phase: 'sintesis', status: 'pendiente', anchor_heading: 'III. Comprensión e integración' },
      ],
    },
    historia: {
      subtitle: 'Narrativa y construcción de mundo',
      content: `<h2>Escena 1 — El umbral</h2><p>Empieza en medio de un gesto concreto, un sonido o una decisión que altere el equilibrio inicial del personaje...</p><hr /><h2>Escena 2 — La grieta</h2><p>Introduce el conflicto o la pregunta que impide volver atrás...</p>`,
      compass_thesis: '',
      compass_tone: 'Visual, inmersivo y cadencioso',
      compass_question: '',
      word_goal: 1500,
      milestones: [
        { title: 'Apertura y atmósfera', objective: 'Presentar al protagonista, su mundo y su deseo latente.', phase: 'apertura', status: 'en_curso', anchor_heading: 'Escena 1 — El umbral' },
        { title: 'Incidente detonante', objective: 'Romper la rutina y obligar a tomar un rumbo.', phase: 'desarrollo', status: 'pendiente', anchor_heading: 'Escena 2 — La grieta' },
        { title: 'Clímax / Decisión irreversible', objective: 'Confrontar el miedo central del personaje.', phase: 'tension', status: 'pendiente', anchor_heading: '' },
        { title: 'Desenlace y resonancia', objective: 'Mostrar cómo el personaje y su mundo cambiaron.', phase: 'cierre', status: 'pendiente', anchor_heading: '' },
      ],
    },
    hibrido: {
      subtitle: 'Ensayo narrativo / Ficción filosófica',
      content: `<h2>I. La escena que abre la pregunta</h2><p>Combina una imagen o relato vivido con la idea filosófica o psicológica que despierta...</p><h2>II. Diálogo entre historia y pensamiento</h2><p>Deja que la narración ilumine el concepto y el concepto profundice la narración.</p>`,
      compass_thesis: '',
      compass_tone: 'Literario, evocador y reflexivo',
      compass_question: '',
      word_goal: 1200,
      milestones: [
        { title: 'Imagen o anécdota semilla', objective: 'Abrir desde lo concreto y sensorial.', phase: 'apertura', status: 'en_curso', anchor_heading: 'I. La escena que abre la pregunta' },
        { title: 'Despliegue reflexivo', objective: 'Extraer las preguntas humanas y conceptuales.', phase: 'desarrollo', status: 'pendiente', anchor_heading: 'II. Diálogo entre historia y pensamiento' },
        { title: 'Regreso transformado', objective: 'Volver a la imagen inicial con un nuevo significado.', phase: 'cierre', status: 'pendiente', anchor_heading: '' },
      ],
    },
  };
  return templates[mode] || templates.reflexion_filosofia;
}

// --- AUTH ---
app.post('/api/auth/session', (req, res) => {
  const email = normalizeEmail(req.body?.email || '');
  const name = String(req.body?.name || '').trim();
  if (!EMAIL_REGEX.test(email)) {
    return res.status(400).json({ error: 'Ingresa un correo electrónico válido.' });
  }
  const user = upsertUser(email, name);
  return res.json({ user });
});

// --- DOCUMENTS LIST ---
app.get('/api/documents', requireUser, (req, res) => {
  const email = req.user.email;

  const ownDocs = db
    .prepare(
      `SELECT d.*,
        (SELECT COUNT(*) FROM notes n WHERE n.document_id = d.id) as notes_count,
        (SELECT COUNT(*) FROM influences i WHERE i.document_id = d.id) as influences_count,
        (SELECT COUNT(*) FROM milestones m WHERE m.document_id = d.id) as milestones_count,
        (SELECT COUNT(*) FROM milestones m WHERE m.document_id = d.id AND m.status = 'pulido') as milestones_done,
        (SELECT COUNT(*) FROM collaborators c WHERE c.document_id = d.id) as collaborators_count
       FROM documents d
       WHERE d.owner_email = ?
       ORDER BY d.updated_at DESC`
    )
    .all(email)
    .map((d) => ({ ...d, word_count: countWordsFromHtml(d.content), relation: 'owner' }));

  const sharedDocs = db
    .prepare(
      `SELECT d.*, c.role as my_role, c.status as invite_status, c.invite_message, c.invited_by, c.id as collab_id,
        u.name as owner_name,
        (SELECT COUNT(*) FROM notes n WHERE n.document_id = d.id) as notes_count,
        (SELECT COUNT(*) FROM influences i WHERE i.document_id = d.id) as influences_count,
        (SELECT COUNT(*) FROM milestones m WHERE m.document_id = d.id) as milestones_count,
        (SELECT COUNT(*) FROM milestones m WHERE m.document_id = d.id AND m.status = 'pulido') as milestones_done,
        (SELECT COUNT(*) FROM collaborators c2 WHERE c2.document_id = d.id) as collaborators_count
       FROM collaborators c
       JOIN documents d ON d.id = c.document_id
       LEFT JOIN users u ON u.email = d.owner_email
       WHERE c.email = ? AND d.owner_email != ?
       ORDER BY d.updated_at DESC`
    )
    .all(email, email)
    .map((d) => ({ ...d, word_count: countWordsFromHtml(d.content), relation: 'shared' }));

  const sampleDocs = db
    .prepare(
      `SELECT d.*,
        (SELECT COUNT(*) FROM notes n WHERE n.document_id = d.id) as notes_count,
        (SELECT COUNT(*) FROM influences i WHERE i.document_id = d.id) as influences_count,
        (SELECT COUNT(*) FROM milestones m WHERE m.document_id = d.id) as milestones_count,
        (SELECT COUNT(*) FROM milestones m WHERE m.document_id = d.id AND m.status = 'pulido') as milestones_done,
        (SELECT COUNT(*) FROM collaborators c WHERE c.document_id = d.id) as collaborators_count
       FROM documents d
       WHERE d.is_sample = 1 AND d.owner_email != ?
       ORDER BY d.created_at ASC`
    )
    .all(email)
    .map((d) => ({ ...d, word_count: countWordsFromHtml(d.content), relation: 'sample' }));

  const pendingInvites = sharedDocs.filter((d) => d.invite_status === 'pending');

  res.json({
    own: ownDocs,
    shared: sharedDocs,
    samples: sampleDocs,
    pendingInvites,
  });
});

// --- CREATE DOCUMENT ---
app.post('/api/documents', requireUser, (req, res) => {
  const {
    title = 'Sin título',
    subtitle,
    mode = 'reflexion_filosofia',
    useTemplate = true,
    compass_thesis,
    compass_question,
    compass_tone,
    word_goal,
    collaboratorEmails = [],
  } = req.body || {};

  const tpl = getTemplateForMode(mode);
  const id = genId('doc');
  const now = nowIso();
  const cleanTitle = String(title).trim() || 'Nuevo escrito sin título';

  db.prepare(`
    INSERT INTO documents (
      id, title, subtitle, mode, status, content, word_goal,
      compass_thesis, compass_tone, compass_question, compass_audience,
      access_policy, owner_email, is_sample, created_at, updated_at, last_edited_by
    ) VALUES (?, ?, ?, ?, 'borrador', ?, ?, ?, ?, ?, '', 'restricted', ?, 0, ?, ?, ?)
  `).run(
    id,
    cleanTitle,
    subtitle !== undefined ? String(subtitle) : useTemplate ? tpl.subtitle : '',
    mode,
    useTemplate ? tpl.content : '<p></p>',
    Number(word_goal) || tpl.word_goal || 1000,
    compass_thesis !== undefined ? String(compass_thesis) : tpl.compass_thesis,
    compass_tone !== undefined ? String(compass_tone) : tpl.compass_tone,
    compass_question !== undefined ? String(compass_question) : tpl.compass_question,
    req.user.email,
    now,
    now,
    req.user.email
  );

  if (useTemplate && tpl.milestones?.length) {
    const stmt = db.prepare(`
      INSERT INTO milestones (id, document_id, title, objective, phase, status, position, anchor_heading, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    tpl.milestones.forEach((m, idx) => {
      stmt.run(genId('ms'), id, m.title, m.objective, m.phase, m.status, idx, m.anchor_heading || '', req.user.email, now);
    });
  }

  // Optional initial collaborators by email
  if (Array.isArray(collaboratorEmails)) {
    const insCollab = db.prepare(`
      INSERT OR IGNORE INTO collaborators (id, document_id, email, role, invited_by, invite_message, status, created_at)
      VALUES (?, ?, ?, 'editor', ?, '', 'pending', ?)
    `);
    for (const rawEmail of collaboratorEmails) {
      const e = normalizeEmail(rawEmail);
      if (EMAIL_REGEX.test(e) && e !== req.user.email) {
        insCollab.run(genId('col'), id, e, req.user.email, now);
      }
    }
  }

  const bundle = getFullDocumentBundle(id, req.user.email);
  res.status(201).json(bundle);
});

// --- IMPORT DOCUMENT FROM JSON BACKUP ---
app.post('/api/documents/import', requireUser, (req, res) => {
  const payload = req.body;
  if (!payload || !payload.document || !payload.document.title) {
    return res.status(400).json({ error: 'El archivo JSON no tiene el formato válido de Logos y Trama.' });
  }

  const d = payload.document;
  const id = genId('doc');
  const now = nowIso();

  db.prepare(`
    INSERT INTO documents (
      id, title, subtitle, mode, status, content, word_goal,
      compass_thesis, compass_tone, compass_question, compass_audience,
      access_policy, owner_email, is_sample, created_at, updated_at, last_edited_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'restricted', ?, 0, ?, ?, ?)
  `).run(
    id,
    String(d.title),
    String(d.subtitle || ''),
    String(d.mode || 'reflexion_filosofia'),
    String(d.status || 'borrador'),
    String(d.content || '<p></p>'),
    Number(d.word_goal) || 1000,
    String(d.compass_thesis || ''),
    String(d.compass_tone || ''),
    String(d.compass_question || ''),
    String(d.compass_audience || ''),
    req.user.email,
    now,
    now,
    req.user.email
  );

  if (Array.isArray(payload.milestones)) {
    const stmt = db.prepare(`
      INSERT INTO milestones (id, document_id, title, objective, phase, status, position, anchor_heading, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    payload.milestones.forEach((m, idx) => {
      stmt.run(
        genId('ms'),
        id,
        String(m.title || 'Etapa'),
        String(m.objective || ''),
        String(m.phase || 'desarrollo'),
        String(m.status || 'pendiente'),
        idx,
        String(m.anchor_heading || ''),
        req.user.email,
        now
      );
    });
  }

  if (Array.isArray(payload.notes)) {
    const stmt = db.prepare(`
      INSERT INTO notes (id, document_id, category, title, body, quote_excerpt, resolved, author_email, author_name, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    payload.notes.forEach((n) => {
      stmt.run(
        genId('note'),
        id,
        String(n.category || 'observacion'),
        String(n.title || ''),
        String(n.body || ''),
        String(n.quote_excerpt || ''),
        n.resolved ? 1 : 0,
        n.author_email || req.user.email,
        n.author_name || req.user.name,
        now,
        now
      );
    });
  }

  if (Array.isArray(payload.influences)) {
    const stmt = db.prepare(`
      INSERT INTO influences (id, document_id, author, work, category, key_idea, impact, added_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    payload.influences.forEach((inf) => {
      stmt.run(
        genId('inf'),
        id,
        String(inf.author || 'Referente'),
        String(inf.work || ''),
        String(inf.category || 'filosofia'),
        String(inf.key_idea || ''),
        String(inf.impact || ''),
        req.user.email,
        now
      );
    });
  }

  const bundle = getFullDocumentBundle(id, req.user.email);
  res.status(201).json(bundle);
});

// --- GET SINGLE DOCUMENT BUNDLE ---
app.get('/api/documents/:id', requireUser, (req, res) => {
  const bundle = getFullDocumentBundle(req.params.id, req.user.email);
  if (!bundle) return res.status(404).json({ error: 'Documento no encontrado.' });
  if (bundle.forbidden) {
    return res.status(403).json({
      error: 'Tu correo electrónico no tiene permiso para acceder a este texto. Solicita invitación al autor.',
    });
  }
  res.json(bundle);
});

// --- UPDATE DOCUMENT ---
app.patch('/api/documents/:id', requireUser, (req, res) => {
  const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(req.params.id);
  if (!doc) return res.status(404).json({ error: 'Documento no encontrado.' });
  const role = getUserRoleForDocument(doc, req.user.email);
  if (!role || role === 'reader') {
    return res.status(403).json({ error: 'Solo los editores autorizados pueden modificar este texto.' });
  }

  const allowed = [
    'title',
    'subtitle',
    'mode',
    'status',
    'content',
    'word_goal',
    'compass_thesis',
    'compass_tone',
    'compass_question',
    'compass_audience',
  ];
  // Only owner can change access_policy
  if (role === 'owner') allowed.push('access_policy');

  const fields = [];
  const vals = [];
  for (const key of allowed) {
    if (req.body[key] !== undefined) {
      fields.push(`${key} = ?`);
      vals.push(req.body[key]);
    }
  }
  if (fields.length === 0) {
    return res.json({ document: doc });
  }

  const now = nowIso();
  fields.push('updated_at = ?', 'last_edited_by = ?');
  vals.push(now, req.user.email, doc.id);

  db.prepare(`UPDATE documents SET ${fields.join(', ')} WHERE id = ?`).run(...vals);
  const updated = db.prepare('SELECT * FROM documents WHERE id = ?').get(doc.id);

  realtime.notifyDocumentChange(doc.id, 'document_meta', { document: updated, actor: req.user.email });
  res.json({ document: updated });
});

// --- DELETE DOCUMENT ---
app.delete('/api/documents/:id', requireUser, (req, res) => {
  const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(req.params.id);
  if (!doc) return res.status(404).json({ error: 'Documento no encontrado.' });
  if (doc.owner_email !== req.user.email) {
    return res.status(403).json({ error: 'Solo el creador del texto puede eliminarlo.' });
  }
  db.prepare('DELETE FROM documents WHERE id = ?').run(doc.id);
  res.json({ ok: true });
});

// --- COLLABORATORS BY EMAIL ---
app.post('/api/documents/:id/collaborators', requireUser, (req, res) => {
  const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(req.params.id);
  if (!doc) return res.status(404).json({ error: 'Documento no encontrado.' });
  const role = getUserRoleForDocument(doc, req.user.email);
  if (role !== 'owner' && role !== 'editor') {
    return res.status(403).json({ error: 'No tienes permisos para invitar colaboradores.' });
  }

  const rawEmails = req.body?.emails || (req.body?.email ? [req.body.email] : []);
  const inviteRole = req.body?.role === 'reader' ? 'reader' : 'editor';
  const message = String(req.body?.message || '').trim();
  const originUrl = req.body?.originUrl || `${req.protocol}://${req.get('host')}`;

  const parsedEmails = (Array.isArray(rawEmails) ? rawEmails : String(rawEmails).split(/[,;\s]+/))
    .map(normalizeEmail)
    .filter((e) => EMAIL_REGEX.test(e) && e !== doc.owner_email);

  if (parsedEmails.length === 0) {
    return res.status(400).json({ error: 'Ingresa al menos un correo electrónico válido distinto al propietario.' });
  }

  const now = nowIso();
  const emailsSent = [];

  for (const targetEmail of parsedEmails) {
    const existing = db
      .prepare('SELECT * FROM collaborators WHERE document_id = ? AND email = ?')
      .get(doc.id, targetEmail);
    if (existing) {
      db.prepare('UPDATE collaborators SET role = ?, invite_message = ? WHERE id = ?').run(
        inviteRole,
        message || existing.invite_message,
        existing.id
      );
    } else {
      db.prepare(`
        INSERT INTO collaborators (id, document_id, email, role, invited_by, invite_message, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)
      `).run(genId('col'), doc.id, targetEmail, inviteRole, req.user.email, message, now);
    }

    emailsSent.push(
      buildInvitationEmail({
        recipientEmail: targetEmail,
        inviterName: req.user.name,
        inviterEmail: req.user.email,
        documentId: doc.id,
        documentTitle: doc.title,
        role: inviteRole,
        message,
        originUrl,
      })
    );
  }

  const collaborators = db
    .prepare(
      `SELECT c.*, u.name as user_name, u.color as user_color
       FROM collaborators c LEFT JOIN users u ON u.email = c.email
       WHERE c.document_id = ? ORDER BY c.created_at ASC`
    )
    .all(doc.id);

  realtime.notifyDocumentChange(doc.id, 'collaborators', { collaborators });
  res.status(201).json({ collaborators, invitations: emailsSent });
});

app.patch('/api/documents/:id/collaborators/:collabId', requireUser, (req, res) => {
  const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(req.params.id);
  if (!doc) return res.status(404).json({ error: 'Documento no encontrado.' });
  const role = getUserRoleForDocument(doc, req.user.email);
  if (role !== 'owner') {
    return res.status(403).json({ error: 'Solo el propietario puede cambiar roles.' });
  }
  const newRole = req.body?.role === 'reader' ? 'reader' : 'editor';
  db.prepare('UPDATE collaborators SET role = ? WHERE id = ? AND document_id = ?').run(
    newRole,
    req.params.collabId,
    doc.id
  );
  const collaborators = db
    .prepare(
      `SELECT c.*, u.name as user_name, u.color as user_color
       FROM collaborators c LEFT JOIN users u ON u.email = c.email
       WHERE c.document_id = ? ORDER BY c.created_at ASC`
    )
    .all(doc.id);
  realtime.notifyDocumentChange(doc.id, 'collaborators', { collaborators });
  res.json({ collaborators });
});

app.delete('/api/documents/:id/collaborators/:collabId', requireUser, (req, res) => {
  const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(req.params.id);
  if (!doc) return res.status(404).json({ error: 'Documento no encontrado.' });
  const collab = db.prepare('SELECT * FROM collaborators WHERE id = ? AND document_id = ?').get(req.params.collabId, doc.id);
  if (!collab) return res.status(404).json({ error: 'Colaborador no encontrado.' });
  if (doc.owner_email !== req.user.email && collab.email !== req.user.email) {
    return res.status(403).json({ error: 'Sin permiso para quitar a este colaborador.' });
  }
  db.prepare('DELETE FROM collaborators WHERE id = ?').run(collab.id);
  const collaborators = db
    .prepare(
      `SELECT c.*, u.name as user_name, u.color as user_color
       FROM collaborators c LEFT JOIN users u ON u.email = c.email
       WHERE c.document_id = ? ORDER BY c.created_at ASC`
    )
    .all(doc.id);
  realtime.notifyDocumentChange(doc.id, 'collaborators', { collaborators });
  res.json({ collaborators });
});

// --- MILESTONES (RUMBO DEL TEXTO) ---
app.post('/api/documents/:id/milestones', requireUser, (req, res) => {
  const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(req.params.id);
  const role = getUserRoleForDocument(doc, req.user.email);
  if (!role || role === 'reader') return res.status(403).json({ error: 'Sin permiso de edición.' });

  const maxPos = db
    .prepare('SELECT COALESCE(MAX(position), -1) as m FROM milestones WHERE document_id = ?')
    .get(doc.id).m;
  const id = genId('ms');
  const now = nowIso();
  db.prepare(`
    INSERT INTO milestones (id, document_id, title, objective, phase, status, position, anchor_heading, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    doc.id,
    String(req.body?.title || 'Nueva etapa').trim(),
    String(req.body?.objective || '').trim(),
    String(req.body?.phase || 'desarrollo'),
    String(req.body?.status || 'pendiente'),
    maxPos + 1,
    String(req.body?.anchor_heading || ''),
    req.user.email,
    now
  );

  const milestones = db.prepare('SELECT * FROM milestones WHERE document_id = ? ORDER BY position ASC').all(doc.id);
  realtime.notifyDocumentChange(doc.id, 'milestones', { milestones });
  res.status(201).json({ milestones });
});

app.patch('/api/documents/:id/milestones/:msId', requireUser, (req, res) => {
  const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(req.params.id);
  const role = getUserRoleForDocument(doc, req.user.email);
  if (!role || role === 'reader') return res.status(403).json({ error: 'Sin permiso de edición.' });

  const allowed = ['title', 'objective', 'phase', 'status', 'position', 'anchor_heading'];
  const fields = [];
  const vals = [];
  for (const k of allowed) {
    if (req.body[k] !== undefined) {
      fields.push(`${k} = ?`);
      vals.push(req.body[k]);
    }
  }
  if (fields.length > 0) {
    vals.push(req.params.msId, doc.id);
    db.prepare(`UPDATE milestones SET ${fields.join(', ')} WHERE id = ? AND document_id = ?`).run(...vals);
  }
  const milestones = db.prepare('SELECT * FROM milestones WHERE document_id = ? ORDER BY position ASC').all(doc.id);
  realtime.notifyDocumentChange(doc.id, 'milestones', { milestones });
  res.json({ milestones });
});

app.put('/api/documents/:id/milestones/reorder', requireUser, (req, res) => {
  const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(req.params.id);
  const role = getUserRoleForDocument(doc, req.user.email);
  if (!role || role === 'reader') return res.status(403).json({ error: 'Sin permiso de edición.' });

  const order = Array.isArray(req.body?.ids) ? req.body.ids : [];
  const stmt = db.prepare('UPDATE milestones SET position = ? WHERE id = ? AND document_id = ?');
  order.forEach((msId, idx) => stmt.run(idx, msId, doc.id));

  const milestones = db.prepare('SELECT * FROM milestones WHERE document_id = ? ORDER BY position ASC').all(doc.id);
  realtime.notifyDocumentChange(doc.id, 'milestones', { milestones });
  res.json({ milestones });
});

app.delete('/api/documents/:id/milestones/:msId', requireUser, (req, res) => {
  const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(req.params.id);
  const role = getUserRoleForDocument(doc, req.user.email);
  if (!role || role === 'reader') return res.status(403).json({ error: 'Sin permiso de edición.' });

  db.prepare('DELETE FROM milestones WHERE id = ? AND document_id = ?').run(req.params.msId, doc.id);
  const milestones = db.prepare('SELECT * FROM milestones WHERE document_id = ? ORDER BY position ASC').all(doc.id);
  realtime.notifyDocumentChange(doc.id, 'milestones', { milestones });
  res.json({ milestones });
});

// --- NOTES (MARGINALIA) ---
// Both editors and readers can leave notes/comments!
app.post('/api/documents/:id/notes', requireUser, (req, res) => {
  const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(req.params.id);
  const role = getUserRoleForDocument(doc, req.user.email);
  if (!role) return res.status(403).json({ error: 'Sin acceso al documento.' });

  const body = String(req.body?.body || '').trim();
  if (!body) return res.status(400).json({ error: 'La nota no puede estar vacía.' });

  const now = nowIso();
  db.prepare(`
    INSERT INTO notes (id, document_id, category, title, body, quote_excerpt, resolved, author_email, author_name, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
  `).run(
    genId('note'),
    doc.id,
    String(req.body?.category || 'observacion'),
    String(req.body?.title || '').trim(),
    body,
    String(req.body?.quote_excerpt || '').trim(),
    req.user.email,
    req.user.name,
    now,
    now
  );

  const notes = db.prepare('SELECT * FROM notes WHERE document_id = ? ORDER BY resolved ASC, created_at DESC').all(doc.id);
  realtime.notifyDocumentChange(doc.id, 'notes', { notes });
  res.status(201).json({ notes });
});

app.patch('/api/documents/:id/notes/:noteId', requireUser, (req, res) => {
  const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(req.params.id);
  const role = getUserRoleForDocument(doc, req.user.email);
  if (!role) return res.status(403).json({ error: 'Sin acceso al documento.' });

  const allowed = ['category', 'title', 'body', 'quote_excerpt', 'resolved'];
  const fields = [];
  const vals = [];
  for (const k of allowed) {
    if (req.body[k] !== undefined) {
      fields.push(`${k} = ?`);
      vals.push(k === 'resolved' ? (req.body[k] ? 1 : 0) : req.body[k]);
    }
  }
  if (fields.length > 0) {
    fields.push('updated_at = ?');
    vals.push(nowIso(), req.params.noteId, doc.id);
    db.prepare(`UPDATE notes SET ${fields.join(', ')} WHERE id = ? AND document_id = ?`).run(...vals);
  }
  const notes = db.prepare('SELECT * FROM notes WHERE document_id = ? ORDER BY resolved ASC, created_at DESC').all(doc.id);
  realtime.notifyDocumentChange(doc.id, 'notes', { notes });
  res.json({ notes });
});

app.delete('/api/documents/:id/notes/:noteId', requireUser, (req, res) => {
  const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(req.params.id);
  const role = getUserRoleForDocument(doc, req.user.email);
  if (!role) return res.status(403).json({ error: 'Sin acceso.' });

  db.prepare('DELETE FROM notes WHERE id = ? AND document_id = ?').run(req.params.noteId, doc.id);
  const notes = db.prepare('SELECT * FROM notes WHERE document_id = ? ORDER BY resolved ASC, created_at DESC').all(doc.id);
  realtime.notifyDocumentChange(doc.id, 'notes', { notes });
  res.json({ notes });
});

// --- INFLUENCES ---
app.post('/api/documents/:id/influences', requireUser, (req, res) => {
  const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(req.params.id);
  const role = getUserRoleForDocument(doc, req.user.email);
  if (!role || role === 'reader') return res.status(403).json({ error: 'Sin permiso de edición.' });

  const author = String(req.body?.author || '').trim();
  if (!author) return res.status(400).json({ error: 'Indica el autor o fuente de la influencia.' });

  db.prepare(`
    INSERT INTO influences (id, document_id, author, work, category, key_idea, impact, added_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    genId('inf'),
    doc.id,
    author,
    String(req.body?.work || '').trim(),
    String(req.body?.category || 'filosofia'),
    String(req.body?.key_idea || '').trim(),
    String(req.body?.impact || '').trim(),
    req.user.email,
    nowIso()
  );

  const influences = db.prepare('SELECT * FROM influences WHERE document_id = ? ORDER BY created_at DESC').all(doc.id);
  realtime.notifyDocumentChange(doc.id, 'influences', { influences });
  res.status(201).json({ influences });
});

app.patch('/api/documents/:id/influences/:infId', requireUser, (req, res) => {
  const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(req.params.id);
  const role = getUserRoleForDocument(doc, req.user.email);
  if (!role || role === 'reader') return res.status(403).json({ error: 'Sin permiso de edición.' });

  const allowed = ['author', 'work', 'category', 'key_idea', 'impact'];
  const fields = [];
  const vals = [];
  for (const k of allowed) {
    if (req.body[k] !== undefined) {
      fields.push(`${k} = ?`);
      vals.push(req.body[k]);
    }
  }
  if (fields.length > 0) {
    vals.push(req.params.infId, doc.id);
    db.prepare(`UPDATE influences SET ${fields.join(', ')} WHERE id = ? AND document_id = ?`).run(...vals);
  }
  const influences = db.prepare('SELECT * FROM influences WHERE document_id = ? ORDER BY created_at DESC').all(doc.id);
  realtime.notifyDocumentChange(doc.id, 'influences', { influences });
  res.json({ influences });
});

app.delete('/api/documents/:id/influences/:infId', requireUser, (req, res) => {
  const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(req.params.id);
  const role = getUserRoleForDocument(doc, req.user.email);
  if (!role || role === 'reader') return res.status(403).json({ error: 'Sin permiso de edición.' });

  db.prepare('DELETE FROM influences WHERE id = ? AND document_id = ?').run(req.params.infId, doc.id);
  const influences = db.prepare('SELECT * FROM influences WHERE document_id = ? ORDER BY created_at DESC').all(doc.id);
  realtime.notifyDocumentChange(doc.id, 'influences', { influences });
  res.json({ influences });
});

// --- VERSIONS (SNAPSHOTS & RESTORE) ---
app.post('/api/documents/:id/versions', requireUser, (req, res) => {
  const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(req.params.id);
  const role = getUserRoleForDocument(doc, req.user.email);
  if (!role || role === 'reader') return res.status(403).json({ error: 'Sin permiso de edición.' });

  const label = String(req.body?.label || '').trim() || `Versión guardada (${new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })})`;
  const content = req.body?.content !== undefined ? String(req.body.content) : doc.content;
  const title = req.body?.title !== undefined ? String(req.body.title) : doc.title;

  db.prepare(`
    INSERT INTO versions (id, document_id, label, title, content, word_count, author_email, author_name, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    genId('ver'),
    doc.id,
    label,
    title,
    content,
    countWordsFromHtml(content),
    req.user.email,
    req.user.name,
    nowIso()
  );

  const versions = db.prepare('SELECT * FROM versions WHERE document_id = ? ORDER BY created_at DESC').all(doc.id);
  realtime.notifyDocumentChange(doc.id, 'versions', { versions });
  res.status(201).json({ versions });
});

app.post('/api/documents/:id/versions/:versionId/restore', requireUser, (req, res) => {
  const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(req.params.id);
  const role = getUserRoleForDocument(doc, req.user.email);
  if (!role || role === 'reader') return res.status(403).json({ error: 'Sin permiso de edición.' });

  const ver = db
    .prepare('SELECT * FROM versions WHERE id = ? AND document_id = ?')
    .get(req.params.versionId, doc.id);
  if (!ver) return res.status(404).json({ error: 'Versión no encontrada.' });

  const now = nowIso();
  // Save current state as automatic safety backup before restoring
  db.prepare(`
    INSERT INTO versions (id, document_id, label, title, content, word_count, author_email, author_name, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    genId('ver'),
    doc.id,
    `Respaldo automático antes de restaurar «${ver.label}»`,
    doc.title,
    doc.content,
    countWordsFromHtml(doc.content),
    req.user.email,
    req.user.name,
    now
  );

  db.prepare('UPDATE documents SET title = ?, content = ?, updated_at = ?, last_edited_by = ? WHERE id = ?').run(
    ver.title,
    ver.content,
    now,
    req.user.email,
    doc.id
  );

  const updated = db.prepare('SELECT * FROM documents WHERE id = ?').get(doc.id);
  const versions = db.prepare('SELECT * FROM versions WHERE document_id = ? ORDER BY created_at DESC').all(doc.id);
  realtime.notifyDocumentChange(doc.id, 'restored', { document: updated, versions });
  res.json({ document: updated, versions });
});

// --- SERVE BUILT FRONTEND ---
const DIST_DIR = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/ws')) return next();
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

const PORT = Number(process.env.PORT) || 3000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`Logos y Trama servidor activo en http://localhost:${PORT}`);
});
