// POST /api/logout — forgets the token on the server
import { endSession } from '../lib/auth.js';
import { methodNotAllowed } from '../lib/http.js';

export default async function handler(req, res) {
    if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);
    endSession(req);
    return res.status(200).json({ ok: true });
}
