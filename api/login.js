// POST /api/login   body: { user, pass }
// Same shape as the reference repo's api/admin/login.js, but for both roles.
// Reply: { ok: true, user, role, token }  — the page keeps the token in
// sessionStorage and sends it back as "Authorization: Bearer <token>".
import { checkLogin, startSession } from '../lib/auth.js';
import { methodNotAllowed } from '../lib/http.js';

export default async function handler(req, res) {
    if (req.method !== 'POST') return methodNotAllowed(res, ['POST']);

    const body = req.body || {};
    const user = typeof body.user === 'string' ? body.user.trim().toLowerCase() : '';
    const pass = typeof body.pass === 'string' ? body.pass : '';

    const account = checkLogin(user, pass);
    if (!account) {
        return res.status(401).json({ error: 'Incorrect username or password.' });
    }
    const token = startSession(account);
    return res.status(200).json({ ok: true, user: account.user, role: account.role, token });
}
