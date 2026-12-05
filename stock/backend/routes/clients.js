const express = require('express');
const { v4: uuidv4 } = require('uuid');
const pool = require('../db');
const router = express.Router();

// Helper: normalise une ligne clients (PostgreSQL retourne tout en minuscules)
function mapClient(row) {
    if (!row) return null;
    return {
        id:               row.id,
        nom:              row.nom,
        prenom:           row.prenom,
        cin:              row.cin,
        telephone:        row.telephone,
        email:            row.email,
        caissesReservees: Number(row.caissesreservees ?? row.caissesReservees ?? 0),
    };
}

// GET all clients
router.get('/', async (req, res) => {
    try {
        const result = await pool.query('SELECT * FROM clients');
        res.json(result.rows.map(mapClient));
    } catch (error) {
        console.error('Error fetching clients:', error);
        res.status(500).json({ message: error.message || 'An unexpected server error occurred while fetching clients.', code: error.code });
    }
});

// ADD a new client
router.post('/', async (req, res) => {
    const body = req.body || {};
    const nom = typeof body.nom === 'string' ? body.nom.trim() : '';
    const prenom = typeof body.prenom === 'string' ? body.prenom.trim() : '';
    const cin = typeof body.cin === 'string' ? body.cin.trim() : '';
    const telephone = typeof body.telephone === 'string' ? body.telephone.trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const caissesReservees = Number(body.caissesReservees ?? 0);
    if (!nom || !prenom || !cin || nom.length > 255 || prenom.length > 255 || cin.length > 255 ||
        telephone.length > 80 || email.length > 254 ||
        (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) ||
        !Number.isInteger(caissesReservees) || caissesReservees < 0 || caissesReservees > 10000000) {
        return res.status(400).json({ message: 'Informations client invalides.' });
    }
    const id = uuidv4();
    try {
        await pool.query(
            'INSERT INTO clients (id, nom, prenom, cin, telephone, email, caissesreservees) VALUES ($1, $2, $3, $4, $5, $6, $7)',
            [id, nom, prenom, cin, telephone, email || null, caissesReservees]
        );
        res.status(201).json(mapClient({ id, nom, prenom, cin, telephone, email, caissesreservees }));
    } catch (error) {
        if (error.code === '23505') return res.status(409).json({ message: 'Un client avec ce CIN existe déjà.' });
        console.error('Error adding client:', error);
        res.status(500).json({ message: 'Impossible d’ajouter ce client.' });
    }
});

// UPDATE a client
router.put('/:id', async (req, res) => {
    const { id } = req.params;
    const body = req.body || {};
    const nom = typeof body.nom === 'string' ? body.nom.trim() : '';
    const prenom = typeof body.prenom === 'string' ? body.prenom.trim() : '';
    const cin = typeof body.cin === 'string' ? body.cin.trim() : '';
    const telephone = typeof body.telephone === 'string' ? body.telephone.trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const caissesReservees = Number(body.caissesReservees ?? 0);
    if (!nom || !prenom || !cin || nom.length > 255 || prenom.length > 255 || cin.length > 255 ||
        telephone.length > 80 || email.length > 254 ||
        (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) ||
        !Number.isInteger(caissesReservees) || caissesReservees < 0 || caissesReservees > 10000000) {
        return res.status(400).json({ message: 'Informations client invalides.' });
    }
    let connection;
    try {
        connection = await pool.connect();
        await connection.query('BEGIN');
        const currentClient = await connection.query('SELECT id FROM clients WHERE id = $1 FOR UPDATE', [id]);
        if (!currentClient.rows.length) {
            await connection.query('ROLLBACK');
            return res.status(404).json({ message: 'Client introuvable.' });
        }
        const borrowed = await connection.query(
            "SELECT COALESCE(SUM(CASE WHEN type = 'Caisses vides' THEN nbcaisse WHEN type IN ('Retour caisses vides', 'Fin de Location', 'Vente') THEN -nbcaisse ELSE 0 END), 0) AS owned FROM movements WHERE clientid = $1",
            [id]
        );
        if (caissesReservees < Number(borrowed.rows[0]?.owned || 0)) {
            await connection.query('ROLLBACK');
            return res.status(409).json({ message: 'Le quota ne peut pas être inférieur au nombre de caisses déjà empruntées.' });
        }
        await connection.query(
            'UPDATE clients SET nom = $1, prenom = $2, cin = $3, telephone = $4, email = $5, caissesreservees = $6 WHERE id = $7',
            [nom, prenom, cin, telephone, email || null, caissesReservees, id]
        );
        await connection.query('COMMIT');
        res.json(mapClient({ id, nom, prenom, cin, telephone, email, caissesreservees }));
    } catch (error) {
        if (connection) await connection.query('ROLLBACK').catch(() => {});
        if (error.code === '23505') return res.status(409).json({ message: 'Un client avec ce CIN existe déjà.' });
        console.error(`Error updating client ${id}:`, error);
        res.status(500).json({ message: 'Impossible de modifier ce client.' });
    } finally {
        if (connection) connection.release();
    }
});

// DELETE a client
router.delete('/:id', async (req, res) => {
    const { id } = req.params;
    let connection;
    try {
        connection = await pool.connect();
        await connection.query('BEGIN');
        const current = await connection.query('SELECT id FROM clients WHERE id = $1 FOR UPDATE', [id]);
        if (!current.rows.length) {
            await connection.query('ROLLBACK');
            return res.status(404).json({ message: 'Client introuvable.' });
        }
        const refs = await connection.query(`
            SELECT
              EXISTS(SELECT 1 FROM movements WHERE clientid = $1) OR
              EXISTS(SELECT 1 FROM locations WHERE clientid = $1) OR
              EXISTS(SELECT 1 FROM contracts WHERE clientid = $1) OR
              EXISTS(SELECT 1 FROM invoices WHERE clientid = $1) OR
              EXISTS(SELECT 1 FROM reglements WHERE clientid = $1) OR
              EXISTS(SELECT 1 FROM avances WHERE clientid = $1) AS in_use
        `, [id]);
        if (refs.rows[0]?.in_use) {
            await connection.query('ROLLBACK');
            return res.status(403).json({ message: "Impossible de supprimer ce client : il est référencé par des opérations, contrats ou paiements." });
        }
        await connection.query('DELETE FROM clients WHERE id = $1', [id]);
        await connection.query('COMMIT');
        res.json({ success: true });
    } catch (error) {
        if (connection) await connection.query('ROLLBACK').catch(() => {});
        console.error(`Error deleting client ${id}:`, error);
        res.status(500).json({ message: 'Impossible de supprimer ce client.' });
    } finally {
        if (connection) connection.release();
    }
});

module.exports = router;
