import { WebSocketServer } from 'ws';
import { db, getUserRoleForDocument, normalizeEmail, nowIso } from './db.js';

/**
 * Manages real-time rooms per documentId for multi-user collaboration.
 */
export function createRealtimeHub(httpServer) {
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });
  // Map<documentId, Set<ClientInfo>>
  const rooms = new Map();

  function getRoom(docId) {
    if (!rooms.has(docId)) rooms.set(docId, new Set());
    return rooms.get(docId);
  }

  function broadcastToRoom(docId, payload, excludeWs = null) {
    const room = rooms.get(docId);
    if (!room) return;
    const msg = JSON.stringify(payload);
    for (const client of room) {
      if (client.ws !== excludeWs && client.ws.readyState === 1) {
        client.ws.send(msg);
      }
    }
  }

  function broadcastPresence(docId) {
    const room = rooms.get(docId);
    if (!room) return;
    const uniqueUsers = new Map();
    for (const c of room) {
      uniqueUsers.set(c.email, {
        email: c.email,
        name: c.name,
        color: c.color,
        role: c.role,
        typing: Boolean(c.typing),
      });
    }
    broadcastToRoom(docId, {
      type: 'presence',
      documentId: docId,
      participants: Array.from(uniqueUsers.values()),
    });
  }

  wss.on('connection', (ws) => {
    let clientMeta = null;

    ws.on('message', (raw) => {
      let data;
      try {
        data = JSON.parse(String(raw));
      } catch {
        return;
      }

      if (data.type === 'join') {
        // Leave previous room if any
        if (clientMeta) {
          const prevRoom = rooms.get(clientMeta.docId);
          if (prevRoom) {
            prevRoom.delete(clientMeta);
            broadcastPresence(clientMeta.docId);
          }
        }

        const docId = String(data.documentId || '');
        const email = normalizeEmail(data.email || '');
        const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(docId);
        const role = getUserRoleForDocument(doc, email);

        if (!doc || !role) {
          ws.send(JSON.stringify({ type: 'error', message: 'Sin acceso al documento.' }));
          return;
        }

        clientMeta = {
          ws,
          docId,
          email,
          name: String(data.name || email.split('@')[0]),
          color: String(data.color || '#B54A2A'),
          role,
          typing: false,
        };

        getRoom(docId).add(clientMeta);
        broadcastPresence(docId);
        return;
      }

      if (!clientMeta) return;

      if (data.type === 'typing') {
        clientMeta.typing = Boolean(data.typing);
        broadcastPresence(clientMeta.docId);
        return;
      }

      if (data.type === 'content_update') {
        if (clientMeta.role === 'reader') return;
        const now = nowIso();
        const updates = {};
        if (typeof data.title === 'string') updates.title = data.title;
        if (typeof data.subtitle === 'string') updates.subtitle = data.subtitle;
        if (typeof data.content === 'string') updates.content = data.content;

        if (Object.keys(updates).length > 0) {
          const fields = [];
          const vals = [];
          for (const [k, v] of Object.entries(updates)) {
            fields.push(`${k} = ?`);
            vals.push(v);
          }
          fields.push('updated_at = ?', 'last_edited_by = ?');
          vals.push(now, clientMeta.email, clientMeta.docId);
          db.prepare(`UPDATE documents SET ${fields.join(', ')} WHERE id = ?`).run(...vals);

          broadcastToRoom(
            clientMeta.docId,
            {
              type: 'content_update',
              documentId: clientMeta.docId,
              ...updates,
              updated_at: now,
              editedBy: {
                email: clientMeta.email,
                name: clientMeta.name,
                color: clientMeta.color,
              },
            },
            ws
          );
        }
      }
    });

    ws.on('close', () => {
      if (clientMeta) {
        const room = rooms.get(clientMeta.docId);
        if (room) {
          room.delete(clientMeta);
          if (room.size === 0) {
            rooms.delete(clientMeta.docId);
          } else {
            broadcastPresence(clientMeta.docId);
          }
        }
      }
    });
  });

  return {
    notifyDocumentChange(docId, eventType, payload = {}) {
      broadcastToRoom(docId, {
        type: 'sync',
        event: eventType,
        documentId: docId,
        ...payload,
      });
    },
  };
}
