const express = require('express');
const { v4: uuidv4 } = require('uuid');
const crypto = require('crypto');
function hashSigningToken(token) { return crypto.createHash('sha256').update(token).digest('hex'); }
function validSigningToken(provided, stored) {
    if (typeof provided !== 'string' || !stored || provided.length < 32 || provided.length > 200) return false;
    const actual = Buffer.from(hashSigningToken(provided), 'hex');
    const expected = Buffer.from(stored, 'hex');
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}
const pool = require('../db');
const { sendContractEmail } = require('../utils/mailer');
const router = express.Router();

// Helper: normalise une ligne contracts (PostgreSQL retourne certaines colonnes en minuscules)
function mapContract(row) {
    if (!row) return null;
    return {
        id:               row.id,
        date:             row.date,
        clientId:         row.clientid         ?? row.clientId,
        type:             row.type,
        nbCaisse:         Number(row.nbcaisse  ?? row.nbCaisse  ?? 0),
        caution:          Number(row.caution   ?? 0),
        avance:           Number(row.avance    ?? 0),
        periode:          row.periode,
        signature:        row.signature        ?? null,
        signedAt:         row.signedat         ?? row.signedAt         ?? null,
        status:           row.status,
    };
}

// GET all contracts
router.get('/', async (req, res) => {
    try {
        const result = await pool.query('SELECT * FROM contracts ORDER BY date DESC');
        res.json(result.rows.map(mapContract));
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});


// DEBUG: Get contracts schema info
// POST new contract
router.post('/', async (req, res) => {
    const {
        clientId, type, nbCaisse, caution, avance, periode, signature
    } = req.body;

    const quantity = Number(nbCaisse);
    const numericCaution = Number(caution);
    const numericAvance = Number(avance || 0);
    if (!clientId || !['Location', 'Prêt de caisses'].includes(type) ||
        !Number.isInteger(quantity) || quantity <= 0 || quantity > 10000000 ||
        !Number.isFinite(numericCaution) || numericCaution < 0 ||
        !Number.isFinite(numericAvance) || numericAvance < 0 ||
        typeof periode !== 'string' || !periode.trim() || periode.length > 255 ||
        (signature !== undefined && signature !== null && (typeof signature !== 'string' || signature.length > 1500000))) {
        return res.status(400).json({ message: 'Données du contrat invalides.' });
    }

    const id = uuidv4();
    const date = new Date();
    const signedAt = signature ? new Date() : null;
    const status = signature ? 'Actif' : 'En attente';
    const signingToken = signature ? null : crypto.randomBytes(32).toString('base64url');
    const signingTokenHash = signingToken ? hashSigningToken(signingToken) : null;
    const signingExpiresAt = signingToken ? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) : null;

    try {
        const clientResult = await pool.query('SELECT nom, prenom, email FROM clients WHERE id = $1', [clientId]);
        const client = clientResult.rows[0];
        if (!client) {
            return res.status(400).json({ message: 'Client introuvable.' });
        }

        // Détecter si la colonne est stockée en camelCase ou lowercase
        const colCheck = await pool.query(
            `SELECT column_name FROM information_schema.columns WHERE table_name='contracts' AND column_name IN ('clientId','clientid') LIMIT 1`
        );
        const clientIdCol = colCheck.rows.length > 0 ? colCheck.rows[0].column_name : 'clientid';
        const nbCaisseCol = clientIdCol === 'clientId' ? '"nbCaisse"' : 'nbcaisse';
        const signedAtCol = clientIdCol === 'clientId' ? '"signedAt"' : 'signedat';
        const clientIdSql = clientIdCol === 'clientId' ? '"clientId"' : 'clientid';

        await pool.query(
            `INSERT INTO contracts (
                id, date, ${clientIdSql}, type, ${nbCaisseCol}, caution, avance, periode, signature, ${signedAtCol}, status, signingtokenhash, signingexpiresat
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
            [
                id, date, clientId, type, quantity, numericCaution, numericAvance, periode.trim(),
                signature || null, signedAt, status, signingTokenHash, signingExpiresAt
            ]
        );

        // Récupérer les settings
        const settingsResult = await pool.query('SELECT * FROM settings LIMIT 1');
        const company = settingsResult.rows[0] || {};
        const companyName = company.companyname ?? company.companyName ?? 'Frigo App';
        const companyEmail = company.companyemail ?? company.companyEmail ?? process.env.EMAIL_USER;

        let emailSent = false;
        let emailWarning = null;
        if (client && client.email && signingToken) {
            try {
                const delivery = await sendContractEmail(client.email, id, `${client.prenom} ${client.nom}`, companyName, companyEmail, signingToken);
                emailSent = !delivery?.mock;
                if (!emailSent) emailWarning = "SMTP n'est pas configuré.";
            } catch (e) {
                console.error('Failed to send contract email:', e.message);
                emailWarning = "Le contrat est créé, mais l'e-mail n'a pas été envoyé. Vérifiez FRONTEND_URL HTTPS et la configuration SMTP.";
            }
        } else if (!client?.email) {
            emailWarning = "Aucune adresse e-mail n'est renseignée pour ce client.";
        }

        res.status(201).json({ id, date, clientId, type, status, emailSent, emailWarning });
    } catch (error) {
        console.error('Erreur création contrat:', error);
        res.status(500).json({ message: error.message });
    }
});

// PUT update contract status and signature
router.put('/:id', async (req, res) => {
    const { id } = req.params;
    const status = req.body?.status;
    const allowedStatuses = new Set(['En attente', 'Actif', 'Terminé', 'Annulé']);
    if (!allowedStatuses.has(status)) return res.status(400).json({ message: 'Statut de contrat invalide.' });
    try {
        const current = await pool.query('SELECT signature FROM contracts WHERE id = $1', [id]);
        if (!current.rows.length) return res.status(404).json({ message: 'Contrat introuvable.' });
        if (status === 'Actif' && !current.rows[0].signature) {
            return res.status(409).json({ message: 'Un contrat doit être signé via son lien sécurisé avant de devenir actif.' });
        }
        const result = await pool.query('UPDATE contracts SET status = $1 WHERE id = $2', [status, id]);
        res.json({ id, status, signature: !!current.rows[0].signature });
    } catch (error) {
        console.error('Error updating contract status:', error);
        res.status(500).json({ message: 'Impossible de modifier le statut du contrat.' });
    }
});

// DELETE contract
router.delete('/:id', async (req, res) => {
    const { id } = req.params;
    let connection;
    try {
        connection = await pool.connect();
        await connection.query('BEGIN');
        const contract = await connection.query('SELECT status, signature FROM contracts WHERE id = $1 FOR UPDATE', [id]);
        if (!contract.rows.length) {
            await connection.query('ROLLBACK');
            return res.status(404).json({ message: 'Contrat introuvable.' });
        }
        const advances = await connection.query('SELECT id FROM avances WHERE contractid = $1 LIMIT 1', [id]);
        if (contract.rows[0].signature || contract.rows[0].status !== 'En attente' || advances.rows.length) {
            await connection.query('ROLLBACK');
            return res.status(403).json({ message: 'Un contrat signé, actif ou lié à une avance ne peut pas être supprimé.' });
        }
        await connection.query('DELETE FROM contracts WHERE id = $1', [id]);
        await connection.query('COMMIT');
        res.json({ success: true });
    } catch (error) {
        if (connection) await connection.query('ROLLBACK').catch(() => {});
        console.error('Error deleting contract:', error);
        res.status(500).json({ message: 'Impossible de supprimer le contrat.' });
    } finally {
        if (connection) connection.release();
    }
});

router.post('/send/:id', async (req, res) => {
    try {
        const id = req.params.id;
        const result = await pool.query('SELECT c.id, c.status, c.signature, cl.email, cl.nom, cl.prenom FROM contracts c JOIN clients cl ON c.clientid = cl.id WHERE c.id = $1', [id]);
        const contract = result.rows[0];
        if (!contract) return res.status(404).json({ message: 'Contrat non trouvé.' });
        if (!contract.email) return res.status(400).json({ message: "Le client n'a pas d'adresse email." });
        if (contract.signature || contract.status !== 'En attente') return res.status(409).json({ message: 'Seuls les contrats en attente peuvent être envoyés pour signature.' });
        const signingToken = crypto.randomBytes(32).toString('base64url');
        const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
        await pool.query('UPDATE contracts SET signingtokenhash = $1, signingexpiresat = $2 WHERE id = $3', [hashSigningToken(signingToken), expiresAt, id]);
        const settingsResult = await pool.query('SELECT companyname, companyemail FROM settings LIMIT 1');
        const company = settingsResult.rows[0] || {};
        const delivery = await sendContractEmail(contract.email, id, contract.prenom + ' ' + contract.nom, company.companyname || 'Frigo App', company.companyemail || process.env.EMAIL_USER, signingToken);
        if (delivery?.mock) return res.status(503).json({ message: "SMTP n'est pas configuré. Le lien sécurisé a été préparé, mais aucun e-mail n'a été envoyé." });
        res.json({ success: true, expiresAt });
    } catch (error) {
        console.error('Error sending contract:', error);
        res.status(500).json({ message: "Impossible d'envoyer le contrat." });
    }
});

// GET contract for public signing (no auth required)
router.get('/public/:id', async (req, res) => {
    try {
        const result = await pool.query(
            'SELECT c.id, c.date, c.clientid AS "clientId", c.type, c.nbcaisse AS "nbCaisse", c.caution, c.avance, c.periode, c.status, c.signature, c.signedat AS "signedAt", c.signingtokenhash, c.signingexpiresat, s.companyname AS "companyName", s.currencysymbol AS "currencySymbol" FROM contracts c LEFT JOIN settings s ON s.id = 1 WHERE c.id = $1',
            [req.params.id]
        );
        const contract = result.rows[0];
        if (!contract || !validSigningToken(req.query.token, contract.signingtokenhash) || !contract.signingexpiresat || new Date(contract.signingexpiresat).getTime() <= Date.now()) {
            return res.status(404).json({ message: 'Lien de signature invalide ou expiré.' });
        }
        delete contract.signingtokenhash;
        delete contract.signingexpiresat;
        res.setHeader('Cache-Control', 'no-store');
        res.json(contract);
    } catch (error) {
        console.error('Error loading public contract:', error);
        res.status(500).json({ message: 'Impossible de charger le contrat.' });
    }
});

router.put('/public/:id/sign', async (req, res) => {
    const signature = req.body?.signature;
    const token = req.body?.token;
    if (typeof signature !== 'string' || signature.length > 1500000 || !/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(signature)) {
        return res.status(400).json({ message: 'Signature PNG invalide ou trop volumineuse.' });
    }
    let connection;
    try {
        connection = await pool.connect();
        await connection.query('BEGIN');
        const result = await connection.query('SELECT id, signingtokenhash, signingexpiresat, signature FROM contracts WHERE id = $1 FOR UPDATE', [req.params.id]);
        const contract = result.rows[0];
        if (!contract || !validSigningToken(token, contract.signingtokenhash) || !contract.signingexpiresat || new Date(contract.signingexpiresat).getTime() <= Date.now()) {
            await connection.query('ROLLBACK');
            return res.status(404).json({ message: 'Lien de signature invalide ou expiré.' });
        }
        if (contract.signature) {
            await connection.query('ROLLBACK');
            return res.status(409).json({ message: 'Ce contrat a déjà été signé.' });
        }
        const signedAt = new Date();
        await connection.query("UPDATE contracts SET signature = $1, signedat = $2, status = 'Actif', signingtokenhash = NULL, signingexpiresat = NULL WHERE id = $3", [signature, signedAt, req.params.id]);
        await connection.query('COMMIT');

        // E-mail delivery is best-effort; the signed record remains saved if SMTP is unavailable.
        try {
            const rows = await pool.query('SELECT cc.*, cl.email AS "clientEmail", cl.nom, cl.prenom, s.companyname AS "companyName", s.companyemail AS "companyEmail", s.companyaddress AS "companyAddress", s.companyphone AS "companyPhone", s.fiscalid AS "fiscalId", s.currencysymbol AS "currencySymbol", s.companylogo AS "companyLogo", s.companysignature AS "companySignature" FROM contracts cc JOIN clients cl ON cc.clientid = cl.id LEFT JOIN settings s ON s.id = 1 WHERE cc.id = $1', [req.params.id]);
            const data = rows.rows[0];
            if (data?.clientEmail) {
                const { generateContractPdf } = require('../utils/pdfGenerator');
                const { sendSignedContractEmail } = require('../utils/mailer');
                const pdfBuffer = await generateContractPdf(data, signature);
                const escapeHtml = value => String(value || '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
                const company = escapeHtml(data.companyName || "L'entreprise");
                const name = escapeHtml((data.prenom || '') + ' ' + (data.nom || ''));
                const htmlBody = '<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"/></head><body style="font-family:Arial,sans-serif;background:#f8fafc;padding:30px"><div style="max-width:560px;margin:auto;background:#fff;border-radius:12px;padding:32px"><h2>Votre contrat signé — ' + company + '</h2><p>Bonjour ' + name + ',</p><p>Votre contrat a été signé électroniquement. Votre exemplaire PDF est joint.</p><p>Cordialement,<br/>' + company + '</p><p>' + escapeHtml(data.companyAddress) + ' — ' + escapeHtml(data.companyPhone) + '</p></div></body></html>';
                await sendSignedContractEmail(data.clientEmail, req.params.id, name, company, data.companyEmail, htmlBody, pdfBuffer, req.params.id.substring(0, 8).toUpperCase());
            }
        } catch (emailError) {
            console.error('Signed contract email delivery failed:', emailError.message);
        }
        res.json({ success: true, signedAt, status: 'Actif' });
    } catch (error) {
        if (connection) await connection.query('ROLLBACK').catch(() => {});
        console.error('Error signing contract:', error);
        res.status(500).json({ message: 'Impossible d’enregistrer la signature.' });
    } finally {
        if (connection) connection.release();
    }
});

module.exports = router;
