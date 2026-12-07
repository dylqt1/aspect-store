// GET /api/session — "who is logged in?" (the admin page checks this)
import { getSession } from '../lib/auth.js';
import { methodNotAllowed } from '../lib/http.js';

export default async function handler(req, res) {
    if (req.method !== 'GET') return methodNotAllowed(res, ['GET']);
    const session = getSession(req);
    if (!session) return res.status(401).json({ error: 'Not logged in.' });
    return res.status(200).json(session);   // { user, role }
}
