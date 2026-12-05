const express = require('express');
const pool = require('../db');
const router = express.Router();

// Helper: normalise une ligne invoices (PostgreSQL retourne tout en minuscules)
function mapInvoice(row) {
    if (!row) return null;
    return {
        id:            row.id,
        date:          row.date,
        clientId:      row.clientid      ?? row.clientId,
        type:          row.type,
        montantTotal:  row.montanttotal  != null ? Number(row.montanttotal)  : (row.montantTotal  != null ? Number(row.montantTotal)  : null),
        loyer:         row.loyer         != null ? Number(row.loyer)         : null,
        caution:       row.caution       != null ? Number(row.caution)       : null,
        paymentStatus: row.paymentstatus ?? row.paymentStatus ?? null,
    };
}

// ============================================================
// GET all invoices
// ============================================================
router.get('/', async (req, res) => {
    try {
        const result = await pool.query('SELECT * FROM invoices ORDER BY date DESC');
        res.json(result.rows.map(mapInvoice));
    } catch (error) {
        console.error('Error fetching invoices:', error);
        res.status(500).json({ message: error.message });
    }
});

// ============================================================
// GET one invoice by ID
// ============================================================
router.get('/:id', async (req, res) => {
    try {
        const result = await pool.query('SELECT * FROM invoices WHERE id = $1', [req.params.id]);
        if (result.rows.length === 0) {
            return res.status(404).json({ message: 'Facture non trouvée.' });
        }
        res.json(mapInvoice(result.rows[0]));
    } catch (error) {
        console.error(`Error fetching invoice ${req.params.id}:`, error);
        res.status(500).json({ message: error.message });
    }
});

// ============================================================
// DELETE an invoice
// ============================================================
router.delete('/:id', async (_req, res) => {
    return res.status(403).json({ message: "La suppression directe d'une facture est désactivée pour préserver l'historique comptable." });
});

// Recalculate payment status from the actual registered payments; never toggle it manually.
router.post('/:id/toggle-payment', async (req, res) => {
    const { id } = req.params;
    let connection;
    try {
        connection = await pool.connect();
        await connection.query('BEGIN');
        const invoiceResult = await connection.query('SELECT * FROM invoices WHERE id = $1 FOR UPDATE', [id]);
        if (!invoiceResult.rows.length) {
            await connection.query('ROLLBACK');
            return res.status(404).json({ message: 'Facture non trouvée.' });
        }
        const totalAmount = Number(invoiceResult.rows[0].montanttotal || 0);
        const paymentsResult = await connection.query('SELECT COALESCE(SUM(amount), 0) AS totalpaid FROM reglements WHERE invoiceid = $1', [id]);
        const totalPaid = Number(paymentsResult.rows[0].totalpaid || 0);
        const newStatus = totalAmount <= 0 || totalPaid + 0.0001 >= totalAmount ? 'Payé' : 'En attente';
        await connection.query('UPDATE invoices SET paymentstatus = $1 WHERE id = $2', [newStatus, id]);
        await connection.query('UPDATE movements SET paymentstatus = $1 WHERE id = $2', [newStatus, id]);
        const updatedResult = await connection.query('SELECT * FROM invoices WHERE id = $1', [id]);
        await connection.query('COMMIT');
        res.json(mapInvoice(updatedResult.rows[0]));
    } catch (error) {
        if (connection) await connection.query('ROLLBACK').catch(() => {});
        console.error('Error recalculating invoice payment status:', error);
        res.status(500).json({ message: 'Impossible de recalculer le statut de paiement.' });
    } finally {
        if (connection) connection.release();
    }
});

module.exports = router;
