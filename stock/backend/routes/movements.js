const express = require('express');
const { v4: uuidv4 } = require('uuid');
const pool = require('../db');
const router = express.Router();

// Helper: normalise une ligne movements (PostgreSQL retourne tout en minuscules)
function mapMovement(row) {
    if (!row) return null;
    return {
        id:                 row.id,
        date:               row.date,
        clientId:           row.clientid           ?? row.clientId,
        type:               row.type,
        productId:          row.productid          ?? row.productId          ?? null,
        nbCaisse:           row.nbcaisse           != null ? Number(row.nbcaisse)           : (row.nbCaisse           != null ? Number(row.nbCaisse)           : null),
        roomId:             row.roomid             ?? row.roomId             ?? null,
        poidsBrut:          row.poidsbrut          != null ? Number(row.poidsbrut)          : (row.poidsBrut          != null ? Number(row.poidsBrut)          : null),
        prixUnitaire:       row.prixunitaire       != null ? Number(row.prixunitaire)       : (row.prixUnitaire       != null ? Number(row.prixUnitaire)       : null),
        poidsNet:           row.poidsnet           != null ? Number(row.poidsnet)           : (row.poidsNet           != null ? Number(row.poidsNet)           : null),
        montantTotal:       row.montanttotal       != null ? Number(row.montanttotal)       : (row.montantTotal       != null ? Number(row.montantTotal)       : null),
        taxe:               row.taxe               != null ? Number(row.taxe)               : null,
        nbCaisseRetournees: row.nbcaisseretournees != null ? Number(row.nbcaisseretournees) : (row.nbCaisseRetournees != null ? Number(row.nbCaisseRetournees) : null),
        loyer:              row.loyer              != null ? Number(row.loyer)              : null,
        cautionAppliquee:   row.cautionappliquee   ?? row.cautionAppliquee   ?? null,
        caution:            row.caution            != null ? Number(row.caution)            : null,
        paymentStatus:      row.paymentstatus      ?? row.paymentStatus      ?? null,
        updatedAt:          row.updatedat          ?? row.updatedAt          ?? null,
        updatedBy:          row.updatedby          ?? row.updatedBy          ?? null,
    };
}

// Helper write to audit log
async function logAudit(connection, movementId, actionType, changedBy, oldValues, newValues) {
    const id = uuidv4();
    await connection.query(
        'INSERT INTO movement_audits (id, movement_id, action_type, changed_by, changed_at, old_values, new_values) VALUES ($1, $2, $3, $4, $5, $6, $7)',
        [
            id,
            movementId,
            actionType,
            changedBy || 'Inconnu',
            new Date(),
            oldValues ? JSON.stringify(oldValues) : null,
            newValues ? JSON.stringify(newValues) : null
        ]
    );
}

// ============================================================
// GET all movements
// ============================================================
router.get('/', async (req, res) => {
    try {
        const result = await pool.query('SELECT * FROM movements ORDER BY date DESC');
        res.json(result.rows.map(mapMovement));
    } catch (error) {
        console.error('Error fetching movements:', error);
        res.status(500).json({ message: error.message });
    }
});

// ============================================================
// GET all audit logs
// ============================================================
router.get('/audit-logs', async (req, res) => {
    try {
        const result = await pool.query(`
            SELECT ma.*, m.type as movement_type, c.nom as client_nom, c.prenom as client_prenom
            FROM movement_audits ma
            LEFT JOIN movements m ON ma.movement_id = m.id
            LEFT JOIN clients c ON m.clientId = c.id
            ORDER BY ma.changed_at DESC
        `);
        
        const logs = result.rows.map(row => ({
            id: row.id,
            movementId: row.movement_id,
            actionType: row.action_type,
            changedBy: row.changed_by,
            changedAt: row.changed_at,
            oldValues: row.old_values ? JSON.parse(row.old_values) : null,
            newValues: row.new_values ? JSON.parse(row.new_values) : null,
            movementType: row.movement_type,
            clientNom: row.client_nom,
            clientPrenom: row.client_prenom
        }));
        
        res.json(logs);
    } catch (error) {
        console.error('Error fetching audit logs:', error);
        res.status(500).json({ message: error.message || "Une erreur est survenue lors de la récupération des journaux d'audit." });
    }
});


// ============================================================
// Helper: Calculate the client's crate balance
// ============================================================
async function getClientCrateBalance(connection, clientId) {
    const totalOutResult = await connection.query(
        "SELECT COALESCE(SUM(nbCaisse), 0) AS totalout FROM movements WHERE clientId = $1 AND type = 'Caisses vides'",
        [clientId]
    );
    const totalReturnedResult = await connection.query(
        "SELECT COALESCE(SUM(nbCaisse), 0) AS totalreturned FROM movements WHERE clientId = $1 AND type IN ('Retour caisses vides', 'Fin de Location', 'Vente')",
        [clientId]
    );
    const inLocationResult = await connection.query(
        "SELECT COALESCE(SUM(nbCaisse), 0) AS inlocation FROM locations WHERE clientId = $1 AND status = 'En cours'",
        [clientId]
    );

    const totalOut = Number(totalOutResult.rows[0]?.totalout || 0);
    const totalReturned = Number(totalReturnedResult.rows[0]?.totalreturned || 0);
    const inLocation = Number(inLocationResult.rows[0]?.inlocation || 0);

    return {
        owned: totalOut - totalReturned,
        inLocation,
        availableEmpty: totalOut - totalReturned - inLocation
    };
}

// ============================================================
// Helper: FIFO withdrawal from locations (strict by product and room)
// ============================================================
async function fifoWithdraw(connection, clientId, productId, roomId, amount) {
    const locsResult = await connection.query(
        'SELECT * FROM locations WHERE clientId = $1 AND productId = $2 AND roomId = $3 AND status = $4 ORDER BY entryDate ASC FOR UPDATE',
        [clientId, productId, roomId, 'En cours']
    );
    const locs = locsResult.rows;

    let remaining = amount;
    for (const loc of locs) {
        if (remaining <= 0) break;
        const locNb = Number(loc.nbcaisse ?? loc.nbCaisse ?? 0);
        const withdraw = Math.min(remaining, locNb);
        const newNb = locNb - withdraw;
        const newStatus = newNb === 0 ? 'Terminé' : 'En cours';
        const exitDate = newNb === 0 ? new Date() : null;

        await connection.query(
            'UPDATE locations SET nbcaisse = $1, status = $2, exitdate = $3 WHERE id = $4',
            [newNb, newStatus, exitDate, loc.id]
        );
        remaining -= withdraw;
    }

    if (remaining > 0) {
        throw new Error(`Stock insuffisant dans cette chambre pour ce produit. Il manque ${remaining} caisses.`);
    }
}

// ============================================================
// Helper: FIFO restore to locations (e.g. when cancelling/reducing a withdrawal)
// ============================================================
async function fifoRestore(connection, clientId, productId, roomId, amount) {
    const locsResult = await connection.query(
        'SELECT * FROM locations WHERE clientId = $1 AND productId = $2 AND roomId = $3 ORDER BY entryDate DESC FOR UPDATE',
        [clientId, productId, roomId]
    );
    const locs = locsResult.rows;

    let remaining = amount;
    for (const loc of locs) {
        if (remaining <= 0) break;
        const locNb = Number(loc.nbcaisse ?? loc.nbCaisse ?? 0);
        const locInitial = Number(loc.initialnbcaisse ?? loc.initialNbCaisse ?? 0);
        const gap = locInitial - locNb;
        if (gap <= 0) continue;

        const restore = Math.min(remaining, gap);
        const newNb = locNb + restore;
        const newStatus = 'En cours';

        await connection.query(
            'UPDATE locations SET nbcaisse = $1, status = $2, exitdate = NULL WHERE id = $3',
            [newNb, newStatus, loc.id]
        );
        remaining -= restore;
    }

    if (remaining > 0) {
        throw new Error(`Restauration FIFO impossible : ${remaining} caisses n'ont pas pu être réaffectées. Opération annulée.`);
    }
}

const MOVEMENT_COLUMNS = {
    date: 'date',
    type: 'type',
    productId: 'productid',
    nbCaisse: 'nbcaisse',
    roomId: 'roomid',
    poidsBrut: 'poidsbrut',
    prixUnitaire: 'prixunitaire',
    poidsNet: 'poidsnet',
    montantTotal: 'montanttotal',
    taxe: 'taxe',
    nbCaisseRetournees: 'nbcaisseretournees',
    loyer: 'loyer',
    cautionAppliquee: 'cautionappliquee',
    caution: 'caution',
    paymentStatus: 'paymentstatus',
    updatedAt: 'updatedat',
    updatedBy: 'updatedby'
};

function buildUpdateQuery(data, id) {
    const entries = Object.entries(data).filter(([field, value]) =>
        Object.prototype.hasOwnProperty.call(MOVEMENT_COLUMNS, field) && value !== undefined
    );
    if (!entries.length) return null;
    const setClause = entries.map(([field], index) => MOVEMENT_COLUMNS[field] + ' = $' + (index + 1)).join(', ');
    const values = entries.map(([, value]) => value);
    return {
        text: 'UPDATE movements SET ' + setClause + ' WHERE id = $' + (values.length + 1),
        values: [...values, id]
    };
}
// ============================================================
// POST - Add a new movement (with full business logic)
// ============================================================
router.post('/', async (req, res) => {
    const connection = await pool.connect();
    try {
        await connection.query('BEGIN');

        const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
        const type = body.type;
        const clientId = body.clientId;
        if (!clientId || !['Location', 'Retour caisses vides', 'Vente', 'Fin de Location', 'Caisses vides'].includes(type)) {
            throw new Error('Client ou type de mouvement invalide.');
        }
        const movementId = uuidv4();

        const clientResult = await connection.query('SELECT * FROM clients WHERE id = $1 FOR UPDATE', [clientId]);
        const client = clientResult.rows[0];
        if (!client) {
            throw new Error('Client non trouvé.');
        }

        const settingsResult = await connection.query('SELECT * FROM settings LIMIT 1 FOR UPDATE');
        const settings = settingsResult.rows[0];

        if (body.productId) {
            const productLock = await connection.query('SELECT id FROM products WHERE id = $1 FOR SHARE', [body.productId]);
            if (!productLock.rows.length) throw new Error('Produit non trouvé.');
        }
        let lockedRoom = null;
        if (body.roomId) {
            const roomLock = await connection.query('SELECT * FROM rooms WHERE id = $1 FOR UPDATE', [body.roomId]);
            lockedRoom = roomLock.rows[0];
            if (!lockedRoom) throw new Error('Chambre non trouvée.');
        }

        const balance = await getClientCrateBalance(connection, clientId);

        if (type === 'Location') {
            const productId = body.productId;
            const roomId = body.roomId;
            const nbCaisse = parseInt(body.nbCaisse) || 0;

            if (!productId) throw new Error('Produit non spécifié.');
            if (!roomId) throw new Error('Chambre non spécifiée.');
            if (nbCaisse <= 0) throw new Error('Le nombre de caisses doit être supérieur à 0.');

            if (nbCaisse > balance.availableEmpty) {
                throw new Error(`Opération bloquée : Le client ne dispose pas d'assez de caisses vides empruntées (${balance.availableEmpty} caisses disponibles) pour effectuer cette entrée en location de ${nbCaisse} caisses.`);
            }

            const room = lockedRoom;
            if (!room) throw new Error('Chambre non trouvée.');

            const occupancyResult = await connection.query(
                "SELECT COALESCE(SUM(nbCaisse), 0) AS occupancy FROM locations WHERE roomId = $1 AND status = 'En cours'",
                [roomId]
            );
            const occupancy = Number(occupancyResult.rows[0]?.occupancy || 0);
            const roomCapacity = Number(room.nbcaisse ?? room.nbCaisse ?? 0);
            const available = roomCapacity - occupancy;
            if (nbCaisse > available) {
                throw new Error(`Capacité de la chambre dépassée. Disponible: ${available} caisses.`);
            }

            await connection.query(
                'INSERT INTO locations (id, clientId, productId, roomId, nbCaisse, initialNbCaisse, entryDate, status) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
                [movementId, clientId, productId, roomId, nbCaisse, nbCaisse, new Date(), 'En cours']
            );

            await connection.query(
                'INSERT INTO movements (id, date, clientId, type, productId, nbCaisse, roomId) VALUES ($1, $2, $3, $4, $5, $6, $7)',
                [movementId, new Date(), clientId, type, productId, nbCaisse, roomId]
            );
        } else if (type === 'Retour caisses vides') {
            const nbCaisse = parseInt(body.nbCaisse) || 0;
            if (nbCaisse <= 0) throw new Error('Le nombre de caisses doit être supérieur à 0.');
            if (nbCaisse > balance.availableEmpty) {
                throw new Error(`Le client ne peut pas retourner plus de ${balance.availableEmpty} caisses vides.`);
            }

            await connection.query(
                'INSERT INTO movements (id, date, clientId, type, nbCaisse) VALUES ($1, $2, $3, $4, $5)',
                [movementId, new Date(), clientId, type, nbCaisse]
            );
        } else if (type === 'Vente') {
            const productId = body.productId;
            const roomId = body.roomId;
            const nbCaisse = parseInt(body.nbCaisse || body.nbCaisseRetournees) || 0;
            const poidsBrut = parseFloat(body.poidsBrut) || 0;
            const prixUnitaire = parseFloat(body.prixUnitaire) || 0;
            const poidsNet = parseFloat(body.poidsNet) || 0;
            const montantTotal = parseFloat(body.montantTotal) || 0;
            const taxe = parseFloat(body.taxe) || 0;

            if (!productId) throw new Error('Produit non spécifié.');
            if (!roomId) throw new Error('Chambre non spécifiée.');
            if (nbCaisse <= 0) throw new Error('Le nombre de caisses doit être supérieur à 0.');

            await fifoWithdraw(connection, clientId, productId, roomId, nbCaisse);

            const initialPaymentStatus = montantTotal <= 0 ? 'Payé' : 'En attente';

            await connection.query(
                'INSERT INTO movements (id, date, clientId, type, productId, roomId, nbCaisse, poidsBrut, prixUnitaire, poidsNet, montantTotal, taxe, paymentStatus) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)',
                [movementId, new Date(), clientId, type, productId, roomId, nbCaisse, poidsBrut, prixUnitaire, poidsNet, montantTotal, taxe, initialPaymentStatus]
            );

            await connection.query(
                'INSERT INTO invoices (id, date, clientId, type, montantTotal, paymentStatus) VALUES ($1,$2,$3,$4,$5,$6)',
                [movementId, new Date(), clientId, type, montantTotal, initialPaymentStatus]
            );
        } else if (type === 'Fin de Location') {
            const productId = body.productId;
            const roomId = body.roomId;
            const nbCaisse = parseInt(body.nbCaisse || body.nbCaisseRetournees) || 0;
            const loyer = parseFloat(body.loyer) || 0;
            const montantTotal = parseFloat(body.montantTotal) || 0;
            const caution = parseFloat(body.caution) || 0;
            const cautionAppliquee = body.cautionAppliquee === true || body.cautionAppliquee === 'true';

            if (!productId) throw new Error('Produit non spécifié.');
            if (!roomId) throw new Error('Chambre non spécifiée.');
            if (nbCaisse <= 0) throw new Error('Le nombre de caisses doit être supérieur à 0.');

            await fifoWithdraw(connection, clientId, productId, roomId, nbCaisse);

            const initialPaymentStatus = (montantTotal <= 0) ? 'Payé' : (body.paymentStatus || 'En attente');

            await connection.query(
                'INSERT INTO movements (id, date, clientId, type, productId, roomId, nbCaisse, loyer, montantTotal, caution, cautionAppliquee, paymentStatus) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',
                [movementId, new Date(), clientId, type, productId, roomId, nbCaisse, loyer, montantTotal, cautionAppliquee ? caution : null, cautionAppliquee, initialPaymentStatus]
            );

            await connection.query(
                'INSERT INTO invoices (id, date, clientId, type, montantTotal, loyer, caution, paymentStatus) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
                [movementId, new Date(), clientId, type, montantTotal, loyer, cautionAppliquee ? caution : null, initialPaymentStatus]
            );
        } else if (type === 'Caisses vides') {
            const nbCaisse = parseInt(body.nbCaisse) || 0;
            if (nbCaisse <= 0) throw new Error('Le nombre de caisses doit être supérieur à 0.');

            const clientQuota = Number(client.caissesreservees ?? client.caissesReservees ?? 0);
            const maxAllowed = clientQuota - balance.owned;
            if (nbCaisse > maxAllowed) {
                throw new Error(`Quota de caisses dépassé. Le client peut encore emprunter ${maxAllowed} caisses (Quota: ${clientQuota}, Possédées: ${balance.owned}).`);
            }

            const globalOutResult = await connection.query(
                "SELECT COALESCE(SUM(nbCaisse), 0) AS globalout FROM movements WHERE type = 'Caisses vides'"
            );
            const globalReturnedResult = await connection.query(
                "SELECT COALESCE(SUM(nbCaisse), 0) AS globalreturned FROM movements WHERE type = 'Retour caisses vides'"
            );
            const globalOut = Number(globalOutResult.rows[0]?.globalout || 0);
            const globalReturned = Number(globalReturnedResult.rows[0]?.globalreturned || 0);
            const globalInUse = globalOut - globalReturned;
            const configuredTotal = (settings && Number(settings.totalavailablecrates ?? settings.totalAvailableCrates) > 0)
                ? Number(settings.totalavailablecrates ?? settings.totalAvailableCrates)
                : 1000;
            const availableCrates = configuredTotal - globalInUse;

            if (nbCaisse > availableCrates) {
                const disponible = Math.max(0, availableCrates);
                throw new Error(`Stock global de caisses insuffisant. Disponible: ${disponible} caisses (Stock total: ${configuredTotal}, En utilisation: ${globalInUse}). Vous pouvez augmenter le stock total dans les Paramètres.`);
            }

            const cautionPerCrate = settings ? (parseFloat(settings.cautionpercrate ?? settings.cautionPerCrate) || 0) : 0;
            const caution = nbCaisse * cautionPerCrate;
            const montantTotal = caution;
            const initialPaymentStatus = montantTotal <= 0 ? 'Payé' : 'En attente';

            await connection.query(
                'INSERT INTO movements (id, date, clientId, type, nbCaisse, caution, montantTotal, paymentStatus) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
                [movementId, new Date(), clientId, type, nbCaisse, caution, caution, initialPaymentStatus]
            );

            await connection.query(
                'INSERT INTO invoices (id, date, clientId, type, montantTotal, caution, paymentStatus) VALUES ($1,$2,$3,$4,$5,$6,$7)',
                [movementId, new Date(), clientId, type, caution, caution, initialPaymentStatus]
            );
        } else {
            throw new Error(`Type de mouvement inconnu: ${type}`);
        }

        const createdMovementResult = await connection.query('SELECT * FROM movements WHERE id = $1', [movementId]);
        const newMovement = mapMovement(createdMovementResult.rows[0]);
        await logAudit(connection, movementId, 'CREATE', req.authUser?.email || 'Inconnu', null, newMovement);

        await connection.query('COMMIT');

        res.status(201).json(newMovement);
    } catch (error) {
        if (connection) await connection.query('ROLLBACK');
        console.error('CRITICAL ERROR in POST /api/movements:', error);
        res.status(400).json({ message: error.message || 'Une erreur serveur est survenue lors de l\'ajout du mouvement.' });
    } finally {
        if (connection) connection.release();
    }
});

// ============================================================
// PUT - Update a movement
// ============================================================
router.put('/:id', async (req, res) => {
    const { id } = req.params;
    const movementData = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? { ...req.body } : {};
    const updatedAt = new Date();
    const suppliedClientId = movementData.clientId;
    delete movementData.updatedBy;
    delete movementData.clientId;
    delete movementData.paymentStatus;
    delete movementData.paymentstatus;

    const connection = await pool.connect();
    try {
        await connection.query('BEGIN');

        const oldMovementResult = await connection.query('SELECT * FROM movements WHERE id = $1 FOR UPDATE', [id]);
        const oldMovement = oldMovementResult.rows[0];
        if (!oldMovement) throw new Error('Mouvement introuvable');

        // Vérifier s'il y a eu des règlements associés à cette opération de stock
        const reglementsResult = await connection.query('SELECT COUNT(*) as paycount FROM reglements WHERE invoiceid = $1', [id]);
        const payCount = parseInt(reglementsResult.rows[0]?.paycount || 0, 10);
        if (payCount > 0) {
            throw new Error("Modification interdite : des paiements ont déjà été enregistrés pour cette opération.");
        }

        const oldType = oldMovement.type;
        const newType = movementData.type || oldType;
        const oldNb = parseInt(oldMovement.nbcaisse ?? oldMovement.nbCaisse ?? oldMovement.nbcaisseretournees ?? oldMovement.nbCaisseRetournees) || 0;
        const requestedQuantity = movementData.nbCaisse !== undefined ? movementData.nbCaisse : movementData.nbCaisseRetournees;
        const newNb = requestedQuantity !== undefined ? Number.parseInt(requestedQuantity, 10) : oldNb;
        if (requestedQuantity !== undefined) movementData.nbCaisse = newNb;
        delete movementData.nbCaisseRetournees;
        const oldRoom = oldMovement.roomid ?? oldMovement.roomId;
        const newRoom = movementData.roomId || oldRoom;
        const oldProduct = oldMovement.productid ?? oldMovement.productId;
        const newProduct = movementData.productId || oldProduct;
        const oldClientId = oldMovement.clientid ?? oldMovement.clientId;
        if (newProduct) {
            const productLock = await connection.query('SELECT id FROM products WHERE id = $1 FOR SHARE', [newProduct]);
            if (!productLock.rows.length) throw new Error('Produit de destination introuvable.');
        }
        if (newRoom) {
            const roomLock = await connection.query('SELECT id FROM rooms WHERE id = $1 FOR UPDATE', [newRoom]);
            if (!roomLock.rows.length) throw new Error('Chambre de destination introuvable.');
        }
        if (suppliedClientId && suppliedClientId !== oldClientId) throw new Error('Le client associé à un mouvement ne peut pas être modifié.');
        if (newType !== oldType) throw new Error('Le type d’un mouvement enregistré ne peut pas être modifié.');
        await connection.query('SELECT id FROM clients WHERE id = $1 FOR UPDATE', [oldClientId]);

        const isOldWithdrawal = oldType === 'Vente' || oldType === 'Fin de Location';
        if (!['Location', 'Vente', 'Fin de Location'].includes(oldType) && Object.keys(movementData).some(field => field !== 'date')) {
            throw new Error('Ce type de mouvement ne peut pas être modifié après enregistrement.');
        }
        if (!Number.isInteger(newNb) || newNb <= 0) throw new Error('La quantité doit être un entier positif.');

        if (oldType === 'Location') {
            const locResult = await connection.query('SELECT * FROM locations WHERE id = $1 FOR UPDATE', [id]);
            const loc = locResult.rows[0];
            if (!loc) throw new Error('Enregistrement de location introuvable.');
            if (loc) {
                const diff = newNb - oldNb;
                const locNb = Number(loc.nbcaisse ?? loc.nbCaisse ?? 0);
                const newCurrentNb = locNb + diff;
                if (newCurrentNb < 0) throw new Error("Impossible de réduire l'entrée : déjà trop de caisses sorties.");
                const roomResult = await connection.query('SELECT * FROM rooms WHERE id = $1 FOR UPDATE', [newRoom]);
                const room = roomResult.rows[0];
                if (!room) throw new Error('Chambre de destination introuvable.');
                const occupancyResult = await connection.query(
                    "SELECT COALESCE(SUM(nbCaisse), 0) AS occupancy FROM locations WHERE roomId = $1 AND status = 'En cours' AND id <> $2",
                    [newRoom, id]
                );
                const availableCapacity = Number(room.nbcaisse ?? room.nbCaisse ?? 0) - Number(occupancyResult.rows[0]?.occupancy || 0);
                if (newCurrentNb > availableCapacity) throw new Error('Capacité disponible insuffisante dans la chambre sélectionnée.');
                const productResult = await connection.query('SELECT id FROM products WHERE id = $1', [newProduct]);
                if (!productResult.rows.length) throw new Error('Produit de destination introuvable.');

                // Check empty crates available
                const clientBalance = await getClientCrateBalance(connection, oldClientId);
                if (newNb > (clientBalance.availableEmpty + oldNb)) {
                    throw new Error(`Opération bloquée : Le client ne dispose pas d'assez de caisses vides empruntées (${clientBalance.availableEmpty + oldNb} caisses disponibles au total en comptant cette opération) pour effectuer cette entrée en location de ${newNb} caisses.`);
                }

                await connection.query(
                    'UPDATE locations SET nbCaisse = $1, initialNbCaisse = $2, roomId = $3, productId = $4, status = $5, exitdate = $6 WHERE id = $7',
                    [newCurrentNb, newNb, newRoom, newProduct, newCurrentNb > 0 ? 'En cours' : 'Terminé', newCurrentNb > 0 ? null : new Date(), id]
                );
            }
        } else if (isOldWithdrawal) {
            if (oldRoom !== newRoom || oldProduct !== newProduct) {
                await fifoRestore(connection, oldClientId, oldProduct, oldRoom, oldNb);
                await fifoWithdraw(connection, oldClientId, newProduct, newRoom, newNb);
            } else {
                const diff = newNb - oldNb;
                if (diff > 0) await fifoWithdraw(connection, oldClientId, oldProduct, oldRoom, diff);
                else if (diff < 0) await fifoRestore(connection, oldClientId, oldProduct, oldRoom, Math.abs(diff));
            }

            const oldMontant = oldMovement.montanttotal ?? oldMovement.montantTotal;
            const oldLoyer = oldMovement.loyer;
            const oldCaution = oldMovement.caution;

            const finalMontant = Number(movementData.montantTotal ?? oldMontant ?? 0);
            const finalPayStatus = finalMontant <= 0 ? 'Payé' : 'En attente';

            if (newType === 'Vente') {
                await connection.query('UPDATE invoices SET montanttotal = $1, paymentstatus = $2 WHERE id = $3',
                    [finalMontant, finalPayStatus, id]
                );
            } else if (newType === 'Fin de Location') {
                await connection.query('UPDATE invoices SET montanttotal = $1, loyer = $2, caution = $3, paymentstatus = $4 WHERE id = $5',
                    [finalMontant, movementData.loyer || oldLoyer, movementData.cautionAppliquee ? (movementData.caution || oldCaution) : null, finalPayStatus, id]
                );
            } else if (newType === 'Caisses vides') {
                await connection.query('UPDATE invoices SET montanttotal = $1, caution = $2, paymentstatus = $3 WHERE id = $4',
                    [finalMontant, movementData.caution || oldCaution, finalPayStatus, id]
                );
            }
            movementData.paymentStatus = finalPayStatus;
            movementData.paymentstatus = finalPayStatus;
        }

        const updatedBy = req.authUser?.email || 'Inconnu';
        const updateData = { ...movementData, updatedAt, updatedBy };
        if (updateData.date) {
            updateData.date = new Date(updateData.date);
        }

        const updateQuery = buildUpdateQuery(updateData, id);
        if (updateQuery) {
            await connection.query(updateQuery.text, updateQuery.values);
        }

        const updatedMovementResult = await connection.query('SELECT * FROM movements WHERE id = $1', [id]);
        const newMovement = mapMovement(updatedMovementResult.rows[0]);
        await logAudit(connection, id, 'UPDATE', updatedBy, mapMovement(oldMovement), newMovement);

        await connection.query('COMMIT');
        res.json({ id, ...updateData });
    } catch (error) {
        if (connection) await connection.query('ROLLBACK');
        console.error(`CRITICAL ERROR in PUT /api/movements/${id}:`, error);
        res.status(500).json({ message: error.message || 'Une erreur serveur est survenue lors de la mise à jour.' });
    } finally {
        if (connection) connection.release();
    }
});

// ============================================================
// DELETE - Delete a movement and associated records (DISABLED)
// ============================================================
router.delete('/:id', async (req, res) => {
    return res.status(403).json({ message: "La suppression d'une opération de stock enregistrée n'est pas autorisée." });
});

module.exports = router;
