const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');
const pool = require('../db');

const router = express.Router();
const VALID_ROLES = new Set(['admin', 'user']);

function parsePermissions(value) {
    if (!value) return {};
    if (typeof value === 'string') {
        try { value = JSON.parse(value); } catch { return {}; }
    }
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function issueToken(user) {
    const secret = process.env.SESSION_SECRET;
    if (!secret || secret.length < 32) throw new Error('SESSION_SECRET is not configured securely');
    const payload = Buffer.from(JSON.stringify({
        id: user.id,
        iat: Date.now(),
        exp: Date.now() + 8 * 60 * 60 * 1000,
        nonce: crypto.randomBytes(16).toString('hex')
    })).toString('base64url');
    const signature = crypto.createHmac('sha256', secret).update(payload).digest('hex');
    return payload + '.' + signature;
}

router.get('/auth/me', (req, res) => {
    if (!req.authUser) return res.status(401).json({ message: 'Session invalide.' });
    res.setHeader('Cache-Control', 'no-store');
    res.json(req.authUser);
});

router.post('/auth/login', async (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password || password.length > 256) {
        return res.status(400).json({ message: 'Email ou mot de passe invalide.' });
    }
    try {
        const result = await pool.query('SELECT id, email, password, role, permissions FROM users WHERE email = $1 LIMIT 1', [email]);
        const user = result.rows[0];
        // Always perform a bcrypt comparison to reduce account-enumeration timing differences.
        const dummyHash = '$2b$12$C6UzMDM.H6dfI/f/IKcEe.2o9QxQe0hHkqk3qkH8uJ0FfY7rYp6eK';
        const passwordMatches = await bcrypt.compare(password, user?.password || dummyHash);
        if (!user || !passwordMatches) {
            return res.status(401).json({ message: 'Email ou mot de passe invalide.' });
        }
        const safeUser = {
            id: user.id,
            email: user.email,
            role: user.role,
            permissions: parsePermissions(user.permissions)
        };
        res.json({ user: safeUser, token: issueToken(user) });
    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({ message: 'Erreur interne pendant la connexion.' });
    }
});

router.get('/users', async (_req, res) => {
    try {
        const result = await pool.query('SELECT id, email, role, permissions FROM users ORDER BY email ASC');
        res.json(result.rows.map(user => ({ ...user, permissions: parsePermissions(user.permissions) })));
    } catch (error) {
        console.error('Error fetching users:', error);
        res.status(500).json({ message: 'Impossible de charger les utilisateurs.' });
    }
});

router.post('/users', async (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const role = req.body?.role;
    const permissions = parsePermissions(req.body?.permissions);
    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 12 || password.length > 256 || !VALID_ROLES.has(role)) {
        return res.status(400).json({ message: 'Email valide, mot de passe de 12 caractères minimum et rôle valide requis.' });
    }
    try {
        const id = uuidv4();
        await pool.query(
            'INSERT INTO users (id, email, password, role, permissions) VALUES ($1, $2, $3, $4, $5)',
            [id, email, await bcrypt.hash(password, 12), role, JSON.stringify(permissions)]
        );
        res.status(201).json({ id, email, role, permissions });
    } catch (error) {
        if (error.code === '23505') return res.status(409).json({ message: 'Cette adresse email existe déjà.' });
        console.error('Error adding user:', error);
        res.status(500).json({ message: 'Impossible de créer cet utilisateur.' });
    }
});

router.put('/users/:id', async (req, res) => {
    const { id } = req.params;
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const role = req.body?.role;
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const permissions = parsePermissions(req.body?.permissions);
    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !VALID_ROLES.has(role) || (password && (password.length < 12 || password.length > 256))) {
        return res.status(400).json({ message: 'Email valide, rôle valide et mot de passe de 12 caractères minimum requis.' });
    }
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const current = await client.query('SELECT id, role FROM users WHERE id = $1 FOR UPDATE', [id]);
        if (!current.rows.length) {
            await client.query('ROLLBACK');
            return res.status(404).json({ message: 'Utilisateur non trouvé.' });
        }
        if (current.rows[0].role === 'admin' && role !== 'admin') {
            const admins = await client.query("SELECT COUNT(*)::int AS count FROM users WHERE role = 'admin'");
            if (admins.rows[0].count <= 1) {
                await client.query('ROLLBACK');
                return res.status(403).json({ message: 'Impossible de rétrograder le dernier administrateur.' });
            }
        }
        const values = [email, role, JSON.stringify(permissions)];
        let sql = 'UPDATE users SET email = $1, role = $2, permissions = $3';
        if (password) {
            values.push(await bcrypt.hash(password, 12));
            sql += ' , password = $4';
        }
        values.push(id);
        sql += ` WHERE id = $${values.length}`;
        await client.query(sql, values);
        await client.query('COMMIT');
        res.json({ id, email, role, permissions });
    } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        if (error.code === '23505') return res.status(409).json({ message: 'Cette adresse email existe déjà.' });
        console.error('Error updating user:', error);
        res.status(500).json({ message: 'Impossible de modifier cet utilisateur.' });
    } finally {
        client.release();
    }
});

router.delete('/users/:id', async (req, res) => {
    const { id } = req.params;
    if (req.authUser?.id === id) return res.status(403).json({ message: 'Vous ne pouvez pas supprimer votre propre compte.' });
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const user = await client.query('SELECT role FROM users WHERE id = $1 FOR UPDATE', [id]);
        if (!user.rows.length) {
            await client.query('ROLLBACK');
            return res.status(404).json({ message: 'Utilisateur non trouvé.' });
        }
        if (user.rows[0].role === 'admin') {
            const admins = await client.query("SELECT COUNT(*)::int AS count FROM users WHERE role = 'admin'");
            if (admins.rows[0].count <= 1) {
                await client.query('ROLLBACK');
                return res.status(403).json({ message: 'Impossible de supprimer le dernier administrateur.' });
            }
        }
        await client.query('DELETE FROM users WHERE id = $1', [id]);
        await client.query('COMMIT');
        res.json({ success: true });
    } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        console.error('Error deleting user:', error);
        res.status(500).json({ message: 'Impossible de supprimer cet utilisateur.' });
    } finally {
        client.release();
    }
});

module.exports = router;
