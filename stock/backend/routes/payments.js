const express = require('express');
const { v4: uuidv4 } = require('uuid');
const pool = require('../db');
const router = express.Router();

// Helper: map reglement
function mapReglement(row) {
    if (!row) return null;
    return {
        id:            row.id,
        date:          row.date,
        clientId:      row.clientid ?? row.clientId,
        amount:        Number(row.amount ?? row.montant ?? 0),
        paymentMethod: row.paymentmethod ?? row.paymentMethod,
        reference:     row.reference ?? '',
        invoiceId:     row.invoiceid ?? row.invoiceId ?? null,
        notes:         row.notes ?? ''
    };
}

// Helper: map avance
function mapAvance(row) {
    if (!row) return null;
    return {
        id:            row.id,
        date:          row.date,
        clientId:      row.clientid ?? row.clientId,
        amount:        Number(row.amount ?? row.montant ?? 0),
        paymentMethod: row.paymentmethod ?? row.paymentMethod,
        contractId:    row.contractid ?? row.contractId ?? null,
        notes:         row.notes ?? ''
    };
}

// GET all reglements
router.get('/reglements', async (req, res) => {
    try {
        const result = await pool.query('SELECT * FROM reglements ORDER BY date DESC');
        res.json(result.rows.map(mapReglement));
    } catch (error) {
        console.error('Error fetching reglements:', error);
        res.status(500).json({ message: error.message });
    }
});

// POST a new reglement
router.post('/reglements', async (req, res) => {
    const { clientId, amount, paymentMethod, reference, invoiceId, notes } = req.body || {};
    const numericAmount = Number(amount);
    if (!clientId || !paymentMethod || !Number.isFinite(numericAmount) || numericAmount <= 0 || numericAmount > 1000000000) {
        return res.status(400).json({ message: 'Client, montant positif valide et mode de règlement sont requis.' });
    }

    let connection;
    try {
        connection = await pool.connect();
        await connection.query('BEGIN');
        const clientResult = await connection.query('SELECT id FROM clients WHERE id = $1 FOR UPDATE', [clientId]);
        if (!clientResult.rows.length) {
            await connection.query('ROLLBACK');
            return res.status(404).json({ message: 'Client introuvable.' });
        }

        let totalAmount = null;
        if (invoiceId) {
            const invoiceRes = await connection.query('SELECT id, clientid, montanttotal FROM invoices WHERE id = $1 FOR UPDATE', [invoiceId]);
            if (invoiceRes.rows.length) {
                if (invoiceRes.rows[0].clientid !== clientId) {
                    await connection.query('ROLLBACK');
                    return res.status(400).json({ message: 'Cette facture ne correspond pas au client sélectionné.' });
                }
                totalAmount = Number(invoiceRes.rows[0].montanttotal || 0);
            } else {
                const movementRes = await connection.query('SELECT id, clientid, montanttotal, loyer, caution FROM movements WHERE id = $1 FOR UPDATE', [invoiceId]);
                if (!movementRes.rows.length || movementRes.rows[0].clientid !== clientId) {
                    await connection.query('ROLLBACK');
                    return res.status(404).json({ message: 'Facture ou opération introuvable pour ce client.' });
                }
                const movement = movementRes.rows[0];
                totalAmount = Number(movement.montanttotal ?? movement.loyer ?? movement.caution ?? 0);
            }
            const paidRes = await connection.query('SELECT COALESCE(SUM(amount), 0) AS totalpaid FROM reglements WHERE invoiceid = $1', [invoiceId]);
            const totalPaid = Number(paidRes.rows[0].totalpaid || 0);
            const remaining = Math.max(0, totalAmount - totalPaid);
            if (numericAmount > remaining + 0.0001) {
                await connection.query('ROLLBACK');
                return res.status(400).json({ message: `Le montant dépasse le reste à payer (${remaining.toFixed(2)}).` });
            }
        }

        const id = uuidv4();
        const date = new Date().toISOString();
        await connection.query(
            'INSERT INTO reglements (id, date, clientid, amount, paymentmethod, reference, invoiceid, notes) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
            [id, date, clientId, numericAmount, String(paymentMethod).slice(0, 80), String(reference || '').slice(0, 255), invoiceId || null, String(notes || '').slice(0, 2000)]
        );

        if (invoiceId) {
            const paidRes = await connection.query('SELECT COALESCE(SUM(amount), 0) AS totalpaid FROM reglements WHERE invoiceid = $1', [invoiceId]);
            const status = Number(paidRes.rows[0].totalpaid || 0) + 0.0001 >= Number(totalAmount) ? 'Payé' : 'En attente';
            await connection.query('UPDATE invoices SET paymentstatus = $1 WHERE id = $2', [status, invoiceId]);
            await connection.query('UPDATE movements SET paymentstatus = $1 WHERE id = $2', [status, invoiceId]);
        }

        await connection.query('COMMIT');
        res.status(201).json(mapReglement({ id, date, clientid: clientId, amount: numericAmount, paymentmethod: paymentMethod, reference, invoiceid: invoiceId, notes }));
    } catch (error) {
        if (connection) await connection.query('ROLLBACK').catch(() => {});
        console.error('Error adding reglement:', error);
        res.status(500).json({ message: 'Impossible d’enregistrer le règlement.' });
    } finally {
        if (connection) connection.release();
    }
});

// DELETE a reglement (DISABLED)
router.delete('/reglements/:id', async (req, res) => {
    return res.status(403).json({ message: "La suppression d'un règlement n'est pas autorisée." });
});


// GET all avances
router.get('/avances', async (req, res) => {
    try {
        const result = await pool.query('SELECT * FROM avances ORDER BY date DESC');
        res.json(result.rows.map(mapAvance));
    } catch (error) {
        console.error('Error fetching avances:', error);
        res.status(500).json({ message: error.message });
    }
});

// POST a new avance
router.post('/avances', async (req, res) => {
    const { clientId, amount, paymentMethod, contractId, notes } = req.body || {};
    const numericAmount = Number(amount);
    if (!clientId || !paymentMethod || !Number.isFinite(numericAmount) || numericAmount <= 0 || numericAmount > 1000000000) {
        return res.status(400).json({ message: 'Client, montant positif valide et mode de paiement sont requis.' });
    }

    let connection;
    try {
        connection = await pool.connect();
        await connection.query('BEGIN');
        const clientResult = await connection.query('SELECT id FROM clients WHERE id = $1 FOR UPDATE', [clientId]);
        if (!clientResult.rows.length) {
            await connection.query('ROLLBACK');
            return res.status(404).json({ message: 'Client introuvable.' });
        }
        if (contractId) {
            const contractResult = await connection.query(
                'UPDATE contracts SET avance = COALESCE(avance, 0) + $1 WHERE id = $2 AND clientid = $3 RETURNING id',
                [numericAmount, contractId, clientId]
            );
            if (!contractResult.rows.length) {
                await connection.query('ROLLBACK');
                return res.status(404).json({ message: 'Contrat introuvable pour ce client.' });
            }
        }

        const id = uuidv4();
        const date = new Date().toISOString();
        await connection.query(
            'INSERT INTO avances (id, date, clientid, amount, paymentmethod, contractid, notes) VALUES ($1, $2, $3, $4, $5, $6, $7)',
            [id, date, clientId, numericAmount, String(paymentMethod).slice(0, 80), contractId || null, String(notes || '').slice(0, 2000)]
        );
        await connection.query('COMMIT');
        res.status(201).json(mapAvance({ id, date, clientid: clientId, amount: numericAmount, paymentmethod: paymentMethod, contractid: contractId, notes }));
    } catch (error) {
        if (connection) await connection.query('ROLLBACK').catch(() => {});
        console.error('Error adding avance:', error);
        res.status(500).json({ message: 'Impossible d’enregistrer l’avance.' });
    } finally {
        if (connection) connection.release();
    }
});

// DELETE an avance (DISABLED)
router.delete('/avances/:id', async (req, res) => {
    return res.status(403).json({ message: "La suppression d'une avance n'est pas autorisée." });
});

// POST /api/payments/transfer-caution
router.post('/transfer-caution', async (req, res) => {
    const { clientId, amount, contractId, invoiceId, notes } = req.body || {};
    const numericAmount = Number(amount);
    if (!clientId || !Number.isFinite(numericAmount) || numericAmount <= 0 || numericAmount > 1000000000) {
        return res.status(400).json({ message: 'Client et montant positif valide requis.' });
    }

    let connection;
    try {
        connection = await pool.connect();
        await connection.query('BEGIN');
        const clientResult = await connection.query('SELECT id FROM clients WHERE id = $1 FOR UPDATE', [clientId]);
        if (!clientResult.rows.length) {
            await connection.query('ROLLBACK');
            return res.status(404).json({ message: 'Client introuvable.' });
        }

        // Lock source payments to prevent two concurrent transfers spending the same deposit.
        const reglementsRes = await connection.query(`
            SELECT r.id, r.amount, r.invoiceid
            FROM reglements r
            WHERE r.clientid = $1
              AND (r.reference = 'TRANSFERT'
                   OR r.invoiceid IN (SELECT id FROM movements WHERE type = 'Caisses vides')
                   OR r.notes LIKE '%Dépôt de caution caisses vides%')
            FOR UPDATE
        `, [clientId]);
        const totalPaidCaution = reglementsRes.rows.reduce((sum, row) => sum + Number(row.amount || 0), 0);
        if (numericAmount > totalPaidCaution + 0.0001) {
            await connection.query('ROLLBACK');
            return res.status(400).json({ message: `Caution disponible insuffisante (${Math.max(0, totalPaidCaution).toFixed(2)}).` });
        }

        let targetInvoiceId = invoiceId || null;
        if (!targetInvoiceId) {
            const firstWithInvoice = reglementsRes.rows.find(row => row.invoiceid);
            if (firstWithInvoice) targetInvoiceId = firstWithInvoice.invoiceid;
        }
        if (targetInvoiceId) {
            let target = await connection.query('SELECT id, clientid FROM invoices WHERE id = $1 FOR UPDATE', [targetInvoiceId]);
            if (!target.rows.length) {
                target = await connection.query('SELECT id, clientid FROM movements WHERE id = $1 FOR UPDATE', [targetInvoiceId]);
            }
            if (!target.rows.length) {
                await connection.query('ROLLBACK');
                return res.status(404).json({ message: 'Facture ou opération cible introuvable.' });
            }
            if (target.rows[0].clientid !== clientId) {
                await connection.query('ROLLBACK');
                return res.status(400).json({ message: 'La facture cible ne correspond pas au client.' });
            }
        }

        const transferRegId = uuidv4();
        const avanceId = uuidv4();
        const date = new Date().toISOString();
        const transferNotes = String(notes || 'Transfert de caution vers avance de location').slice(0, 2000);
        await connection.query(
            'INSERT INTO reglements (id, date, clientid, amount, paymentmethod, reference, invoiceid, notes) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
            [transferRegId, date, clientId, -numericAmount, 'Espèces', 'TRANSFERT', targetInvoiceId, transferNotes]
        );

        if (targetInvoiceId) {
            const invoiceRes = await connection.query('SELECT montanttotal FROM invoices WHERE id = $1', [targetInvoiceId]);
            const totalAmount = Number(invoiceRes.rows[0]?.montanttotal || 0);
            const regsRes = await connection.query('SELECT COALESCE(SUM(amount), 0) AS totalpaid FROM reglements WHERE invoiceid = $1', [targetInvoiceId]);
            const status = Number(regsRes.rows[0].totalpaid || 0) + 0.0001 >= totalAmount ? 'Payé' : 'En attente';
            await connection.query('UPDATE invoices SET paymentstatus = $1 WHERE id = $2', [status, targetInvoiceId]);
            await connection.query('UPDATE movements SET paymentstatus = $1 WHERE id = $2', [status, targetInvoiceId]);
        }

        await connection.query(
            'INSERT INTO avances (id, date, clientid, amount, paymentmethod, contractid, notes) VALUES ($1, $2, $3, $4, $5, $6, $7)',
            [avanceId, date, clientId, numericAmount, 'Espèces', contractId || null, `Transfert de caution (Réf: ${targetInvoiceId ? targetInvoiceId.substring(0, 8).toUpperCase() : ''})`]
        );

        if (contractId) {
            const contractRes = await connection.query('UPDATE contracts SET avance = COALESCE(avance, 0) + $1 WHERE id = $2 AND clientid = $3 RETURNING id', [numericAmount, contractId, clientId]);
            if (!contractRes.rows.length) {
                await connection.query('ROLLBACK');
                return res.status(404).json({ message: 'Contrat introuvable pour ce client.' });
            }
        }

        await connection.query('COMMIT');
        res.json({ success: true, message: 'Transfert de caution effectué avec succès.' });
    } catch (error) {
        if (connection) await connection.query('ROLLBACK').catch(() => {});
        console.error('Error transferring caution:', error);
        res.status(500).json({ message: 'Impossible de transférer la caution.' });
    } finally {
        if (connection) connection.release();
    }
});

module.exports = router;
