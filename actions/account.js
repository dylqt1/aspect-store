// =====================================================================
// actions/account.js — log in, log out, and "who is logged in?"
// (login.js, logout.js and session.js bundled into one file)
// =====================================================================
import { checkLogin, startSession, getSession, endSession } from '../lib/auth.js';

// POST /api/login   { user, pass }  →  { user, role, token }
export async function logIn(req, res) {
    const body = req.body || {};
    const user = String(body.user || '').trim().toLowerCase();
    const pass = String(body.pass || '');

    const account = checkLogin(user, pass);
    if (!account) {
        return res.status(401).json({ error: 'Incorrect username or password.' });
    }

    const token = startSession(account);
    return res.json({ user: account.user, role: account.role, token: token });
}

// POST /api/logout  →  forgets the token on the server
export async function logOut(req, res) {
    endSession(req);
    return res.json({ ok: true });
}

// GET /api/session  →  { user, role } of whoever owns the token
export async function checkSession(req, res) {
    const session = getSession(req);
    if (!session) {
        return res.status(401).json({ error: 'Not logged in.' });
    }
    return res.json(session);
}
