const express = require('express');
const { v4: uuidv4 } = require('uuid');
const pool = require('../db');
const router = express.Router();

// Helper: normalise une ligne rooms (PostgreSQL retourne tout en minuscules)
function mapRoom(row) {
    if (!row) return null;
    return {
        id:       row.id,
        nom:      row.nom,
        nbCaisse: Number(row.nbcaisse ?? row.nbCaisse ?? 0),
    };
}

// GET all rooms
router.get('/', async (req, res) => {
    try {
        const result = await pool.query('SELECT * FROM rooms');
        const rows = result.rows;
        res.json(rows.map(mapRoom));
    } catch (error) {
        console.error('Error fetching rooms:', error);
        res.status(500).json({ message: error.message || 'An unexpected server error occurred while fetching rooms.', code: error.code });
    }
});

// ADD a new room
router.post('/', async (req, res) => {
    const body = req.body || {};
    const nom = typeof body.nom === 'string' ? body.nom.trim() : '';
    const nbCaisse = Number(body.nbCaisse);
    if (!nom || nom.length > 255 || !Number.isInteger(nbCaisse) || nbCaisse <= 0 || nbCaisse > 10000000) {
        return res.status(400).json({ message: 'Nom et capacité positive valide requis.' });
    }
    const id = uuidv4();
    try {
        await pool.query('INSERT INTO rooms (id, nom, nbcaisse) VALUES ($1, $2, $3)', [id, nom, nbCaisse]);
        res.status(201).json(mapRoom({ id, nom, nbcaisse: nbCaisse }));
    } catch (error) {
        if (error.code === '23505') return res.status(409).json({ message: 'Une chambre avec ce nom existe déjà.' });
        console.error('Error adding room:', error);
        res.status(500).json({ message: 'Impossible d’ajouter cette chambre.' });
    }
});

// UPDATE a room
router.put('/:id', async (req, res) => {
    const { id } = req.params;
    const body = req.body || {};
    const nom = typeof body.nom === 'string' ? body.nom.trim() : '';
    const nbCaisse = Number(body.nbCaisse);
    if (!nom || nom.length > 255 || !Number.isInteger(nbCaisse) || nbCaisse <= 0 || nbCaisse > 10000000) {
        return res.status(400).json({ message: 'Nom et capacité positive valide requis.' });
    }
    let connection;
    try {
        connection = await pool.connect();
        await connection.query('BEGIN');
        const room = await connection.query('SELECT id FROM rooms WHERE id = $1 FOR UPDATE', [id]);
        if (!room.rows.length) {
            await connection.query('ROLLBACK');
            return res.status(404).json({ message: 'Chambre introuvable.' });
        }
        const occupancy = await connection.query(
            "SELECT COALESCE(SUM(nbcaisse), 0) AS occupied FROM locations WHERE roomid = $1 AND status = 'En cours'",
            [id]
        );
        if (nbCaisse < Number(occupancy.rows[0]?.occupied || 0)) {
            await connection.query('ROLLBACK');
            return res.status(409).json({ message: 'La capacité ne peut pas être inférieure au stock actuellement présent.' });
        }
        await connection.query('UPDATE rooms SET nom = $1, nbcaisse = $2 WHERE id = $3', [nom, nbCaisse, id]);
        await connection.query('COMMIT');
        res.json(mapRoom({ id, nom, nbcaisse: nbCaisse }));
    } catch (error) {
        if (connection) await connection.query('ROLLBACK').catch(() => {});
        if (error.code === '23505') return res.status(409).json({ message: 'Une chambre avec ce nom existe déjà.' });
        console.error(`Error updating room ${id}:`, error);
        res.status(500).json({ message: 'Impossible de modifier cette chambre.' });
    } finally {
        if (connection) connection.release();
    }
});

// DELETE a room
router.delete('/:id', async (req, res) => {
    const { id } = req.params;
    let connection;
    try {
        connection = await pool.connect();
        await connection.query('BEGIN');
        const room = await connection.query('SELECT id FROM rooms WHERE id = $1 FOR UPDATE', [id]);
        if (!room.rows.length) {
            await connection.query('ROLLBACK');
            return res.status(404).json({ message: 'Chambre introuvable.' });
        }
        const locations = await connection.query('SELECT id FROM locations WHERE roomid = $1 LIMIT 1', [id]);
        if (locations.rows.length) {
            await connection.query('ROLLBACK');
            return res.status(403).json({ message: 'Impossible de supprimer cette chambre car elle contient ou a contenu du stock.' });
        }
        await connection.query('DELETE FROM rooms WHERE id = $1', [id]);
        await connection.query('COMMIT');
        res.json({ success: true });
    } catch (error) {
        if (connection) await connection.query('ROLLBACK').catch(() => {});
        console.error(`Error deleting room ${id}:`, error);
        res.status(500).json({ message: 'Impossible de supprimer cette chambre.' });
    } finally {
        if (connection) connection.release();
    }
});

module.exports = router;
