const express = require('express');
const pool = require('../db');
const router = express.Router();

// Helper: normalise une ligne locations (PostgreSQL retourne tout en minuscules)
function mapLocation(row) {
    if (!row) return null;
    return {
        id:               row.id,
        clientId:         row.clientid         ?? row.clientId,
        productId:        row.productid        ?? row.productId,
        roomId:           row.roomid           ?? row.roomId,
        nbCaisse:         Number(row.nbcaisse         ?? row.nbCaisse         ?? 0),
        initialNbCaisse:  Number(row.initialnbcaisse  ?? row.initialNbCaisse  ?? 0),
        entryDate:        row.entrydate        ?? row.entryDate,
        exitDate:         row.exitdate         ?? row.exitDate         ?? null,
        status:           row.status,
    };
}

// GET all locations
router.get('/', async (req, res) => {
    try {
        const result = await pool.query('SELECT * FROM locations ORDER BY entrydate DESC');
        res.json(result.rows.map(mapLocation));
    } catch (error) {
        console.error('Error fetching locations:', error);
        res.status(500).json({ message: error.message || 'An unexpected server error occurred while fetching locations.', code: error.code });
    }
});


// Process a withdrawal (FIFO logic)
router.post('/process-withdrawal', async (_req, res) => {
    return res.status(410).json({
        message: "Cette ancienne route de retrait direct est désactivée. Enregistrez les retraits via /api/movements afin de conserver le stock, la facturation et l'audit synchronisés."
    });
});

module.exports = router;
