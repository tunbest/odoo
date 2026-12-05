const express = require('express');
const pool = require('../db');
const fs = require('fs');
const path = require('path');
const router = express.Router();

function readEnvFile() {
    const envPath = path.join(process.cwd(), '.env');
    const examplePath = path.join(process.cwd(), '.env.example');
    let content = '';
    if (fs.existsSync(envPath)) {
        content = fs.readFileSync(envPath, 'utf-8');
    } else if (fs.existsSync(examplePath)) {
        content = fs.readFileSync(examplePath, 'utf-8');
    }
    
    const config = {
        DB_HOST: process.env.DB_HOST || '',
        DB_PORT: process.env.DB_PORT || '5432',
        DB_USER: process.env.DB_USER || '',
        DB_PASSWORD: '',
        DB_DATABASE: process.env.DB_DATABASE || ''
    };
    
    // Parse content to get correct values if present in the file
    const lines = content.split('\n');
    lines.forEach(line => {
        const parts = line.split('=');
        if (parts.length >= 2) {
            const key = parts[0].trim();
            const val = parts.slice(1).join('=').trim().replace(/^["']|["']$/g, '');
            if (key in config && key !== 'DB_PASSWORD') {
                config[key] = val;
            }
        }
    });
    
    return config;
}

function writeEnvFile(config) {
    const envPath = path.join(process.cwd(), '.env');
    let content = '';
    if (fs.existsSync(envPath)) {
        content = fs.readFileSync(envPath, 'utf-8');
    } else {
        const examplePath = path.join(process.cwd(), '.env.example');
        if (fs.existsSync(examplePath)) {
            content = fs.readFileSync(examplePath, 'utf-8');
        }
    }
    
    const lines = content.split('\n');
    const updatedKeys = new Set();
    const newLines = lines.map(line => {
        const parts = line.split('=');
        if (parts.length >= 2) {
            const key = parts[0].trim();
            if (key in config) {
                updatedKeys.add(key);
                return `${key}=${config[key]}`;
            }
        }
        return line;
    });
    
    // Add keys that weren't in the original content
    Object.keys(config).forEach(key => {
        if (!updatedKeys.has(key)) {
            newLines.push(`${key}=${config[key]}`);
        }
    });
    
    fs.writeFileSync(envPath, newLines.join('\n'), 'utf-8');
    
    // Update active environment variables
    Object.keys(config).forEach(key => {
        process.env[key] = config[key];
    });
}

// Helper: convertit les clés PostgreSQL (minuscules) en camelCase pour le frontend
function toCamelCase(row) {
    if (!row) return null;
    return {
        companyName:          row.companyname          ?? row.companyName          ?? '',
        companyAddress:       row.companyaddress       ?? row.companyAddress       ?? '',
        companyWebsite:       row.companywebsite       ?? row.companyWebsite       ?? '',
        companyPhone:         row.companyphone         ?? row.companyPhone         ?? '',
        companyEmail:         row.companyemail         ?? row.companyEmail         ?? '',
        companyLogo:          row.companylogo          ?? row.companyLogo          ?? '',
        companySignature:     row.companysignature     ?? row.companySignature     ?? '',
        fiscalId:             row.fiscalid             ?? row.fiscalId             ?? '',
        currencySymbol:       row.currencysymbol       ?? row.currencySymbol       ?? 'DT',
        cautionPerCrate:      Number(row.cautionpercrate      ?? row.cautionPerCrate      ?? 0),
        emptyCrateWeight:     Number(row.emptycrateweight     ?? row.emptyCrateWeight     ?? 0),
        taxRate:              Number(row.taxrate              ?? row.taxRate              ?? 0),
        rentPerCratePerDay:   Number(row.rentpercrateperday   ?? row.rentPerCratePerDay   ?? 0),
        totalAvailableCrates: Number(row.totalavailablecrates ?? row.totalAvailableCrates ?? 0),
        rentIncreaseRate:     Number(row.rentincreaserate     ?? row.rentIncreaseRate     ?? 0),
        increaseStartMonth:   Number(row.increasestartmonth   ?? row.increaseStartMonth   ?? 0),
    };
}

// Helper: convertit les clés camelCase du frontend en colonnes PostgreSQL
function toDbColumns(settings) {
    return {
        companyname:          settings.companyName,
        companyaddress:       settings.companyAddress,
        companywebsite:       settings.companyWebsite,
        companyphone:         settings.companyPhone,
        companyemail:         settings.companyEmail,
        companylogo:          settings.companyLogo,
        companysignature:     settings.companySignature,
        fiscalid:             settings.fiscalId,
        currencysymbol:       settings.currencySymbol,
        cautionpercrate:      settings.cautionPerCrate,
        emptycrateweight:     settings.emptyCrateWeight,
        taxrate:              settings.taxRate,
        rentpercrateperday:   settings.rentPerCratePerDay,
        totalavailablecrates: settings.totalAvailableCrates,
        rentincreaserate:     settings.rentIncreaseRate,
        increasestartmonth:   settings.increaseStartMonth,
    };
}

const defaultSettings = {
    companyname: 'Frigo Inc.',
    companyaddress: '123 Rue de la Glace, 75001 Paris, France',
    companywebsite: 'www.frigo-inc.com',
    companyphone: '0123456789',
    companyemail: 'admin@example.com',
    companylogo: '',
    companysignature: '',
    fiscalid: 'FR123456789',
    currencysymbol: 'DT',
    cautionpercrate: 15.00,
    emptycrateweight: 1.2,
    taxrate: 19.0,
    rentpercrateperday: 0.50,
    totalavailablecrates: 1000,
    rentincreaserate: 0,
    increasestartmonth: 0
};

// GET settings
router.get('/', async (req, res) => {
    try {
        const result = await pool.query('SELECT * FROM settings LIMIT 1');
        let settings = result.rows[0];

        if (!settings) {
            // Insert default settings if the table is empty
            await pool.query(
                `INSERT INTO settings (companyName, companyAddress, companyWebsite, companyPhone, companyEmail, companyLogo, companySignature, fiscalId, currencySymbol, cautionPerCrate, emptyCrateWeight, taxRate, rentPerCratePerDay, totalAvailableCrates, rentincreaserate, increasestartmonth) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
                [
                    defaultSettings.companyname,
                    defaultSettings.companyaddress,
                    defaultSettings.companywebsite,
                    defaultSettings.companyphone,
                    defaultSettings.companyemail,
                    defaultSettings.companylogo,
                    defaultSettings.companysignature,
                    defaultSettings.fiscalid,
                    defaultSettings.currencysymbol,
                    defaultSettings.cautionpercrate,
                    defaultSettings.emptycrateweight,
                    defaultSettings.taxrate,
                    defaultSettings.rentpercrateperday,
                    defaultSettings.totalavailablecrates,
                    defaultSettings.rentincreaserate,
                    defaultSettings.increasestartmonth
                ]
            );
            settings = {
                companyname: defaultSettings.companyname,
                companyaddress: defaultSettings.companyaddress,
                companywebsite: defaultSettings.companywebsite,
                companyphone: defaultSettings.companyphone,
                companyemail: defaultSettings.companyemail,
                companylogo: defaultSettings.companylogo,
                companysignature: defaultSettings.companysignature,
                fiscalid: defaultSettings.fiscalid,
                currencysymbol: defaultSettings.currencysymbol,
                cautionpercrate: defaultSettings.cautionpercrate,
                emptycrateweight: defaultSettings.emptycrateweight,
                taxrate: defaultSettings.taxrate,
                rentpercrateperday: defaultSettings.rentpercrateperday,
                totalavailablecrates: defaultSettings.totalavailablecrates
            };
        }

        res.json(toCamelCase(settings));
    } catch (error) {
        console.error('Error fetching settings:', error);
        res.status(500).json({ message: error.message || 'An unexpected server error occurred while fetching settings.', code: error.code });
    }
});

// UPDATE settings
router.put('/', async (req, res) => {
    const camelSettings = req.body;
    if (!camelSettings || typeof camelSettings !== 'object' || Array.isArray(camelSettings)) {
        return res.status(400).json({ message: 'Paramètres invalides.' });
    }
    try {
        const numericFields = [
            'cautionPerCrate', 'emptyCrateWeight', 'taxRate',
            'rentPerCratePerDay', 'totalAvailableCrates',
            'rentIncreaseRate', 'increaseStartMonth'
        ];
        for (const field of numericFields) {
            if (camelSettings[field] === undefined) continue;
            const value = Number(camelSettings[field]);
            if (!Number.isFinite(value) || value < 0) {
                return res.status(400).json({ message: 'Valeur numérique invalide : ' + field });
            }
        }
        if (camelSettings.taxRate !== undefined && Number(camelSettings.taxRate) > 100) {
            return res.status(400).json({ message: 'Le taux de taxe doit être compris entre 0 et 100.' });
        }
        if (camelSettings.totalAvailableCrates !== undefined && !Number.isInteger(Number(camelSettings.totalAvailableCrates))) {
            return res.status(400).json({ message: 'Le stock total de caisses doit être un entier.' });
        }
        const textLimits = {
            companyName: 255, companyAddress: 2000, companyWebsite: 255,
            companyPhone: 80, companyEmail: 254, fiscalId: 255, currencySymbol: 10
        };
        for (const [field, maxLength] of Object.entries(textLimits)) {
            if (camelSettings[field] !== undefined &&
                (typeof camelSettings[field] !== 'string' || camelSettings[field].length > maxLength)) {
                return res.status(400).json({ message: 'Champ invalide : ' + field });
            }
        }
        if (camelSettings.companyEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(camelSettings.companyEmail)) {
            return res.status(400).json({ message: 'Adresse e-mail de l’entreprise invalide.' });
        }
        for (const field of ['companyLogo', 'companySignature']) {
            if (camelSettings[field] !== undefined &&
                (typeof camelSettings[field] !== 'string' || camelSettings[field].length > 1500000)) {
                return res.status(400).json({ message: 'Image ou signature trop volumineuse.' });
            }
        }

        const dbSettings = toDbColumns(camelSettings);
        const columns = Object.keys(dbSettings).filter(key => dbSettings[key] !== undefined);
        if (!columns.length) return res.status(400).json({ message: 'Aucun paramètre à enregistrer.' });
        const values = columns.map(key => dbSettings[key]);
        const setClause = columns.map((column, index) => '"' + column + '" = $' + (index + 1)).join(', ');
        const result = await pool.query(
            'UPDATE settings SET ' + setClause + ' WHERE id = $' + (columns.length + 1) + ' RETURNING id',
            [...values, 1]
        );
        if (!result.rows.length) return res.status(404).json({ message: 'Configuration introuvable.' });
        res.json(camelSettings);
    } catch (error) {
        console.error('Error updating settings:', error);
        res.status(500).json({ message: 'Impossible d’enregistrer les paramètres.' });
    }
});

// RESET BUSINESS DATA (disabled unless explicitly enabled by the VPS operator)
router.post('/reset-data', async (req, res) => {
    if (process.env.NODE_ENV === 'production' && process.env.ENABLE_DESTRUCTIVE_RESET !== 'true') {
        return res.status(403).json({ message: "La réinitialisation est désactivée en production. Activez-la temporairement côté VPS après une sauvegarde." });
    }
    let client;
    try {
        client = await pool.connect();
        await client.query('BEGIN');
        // Business data only: user accounts, company settings and role permissions are preserved.
        await client.query('DELETE FROM reglements');
        await client.query('DELETE FROM avances');
        await client.query('DELETE FROM invoices');
        await client.query('DELETE FROM movement_audits');
        await client.query('DELETE FROM locations');
        await client.query('DELETE FROM movements');
        await client.query('DELETE FROM contracts');
        await client.query('DELETE FROM clients');
        await client.query('DELETE FROM products');
        await client.query('DELETE FROM rooms');
        await client.query('COMMIT');
        res.status(204).send();
    } catch (error) {
        if (client) await client.query('ROLLBACK').catch(() => {});
        console.error('Error resetting business data:', error);
        res.status(500).json({ message: "Impossible de réinitialiser les données." });
    } finally {
        if (client) client.release();
    }
});

// GET DB Connection Config
router.get('/db-config', (req, res) => {
    try {
        const config = readEnvFile();
        res.json(config);
    } catch (error) {
        console.error('Error reading DB config:', error);
        res.status(500).json({ message: error.message || 'Error reading database configuration.' });
    }
});

// POST DB Connection Config
router.post('/db-config', (req, res) => {
    if (process.env.NODE_ENV === 'production') {
        return res.status(409).json({ message: "La connexion PostgreSQL est gérée par Docker sur le VPS. Modifiez les variables d'environnement côté serveur puis redéployez." });
    }
    try {
        const { DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_DATABASE } = req.body || {};
        const config = {
            DB_HOST: String(DB_HOST || ''),
            DB_PORT: String(DB_PORT || '5432'),
            DB_USER: String(DB_USER || ''),
            DB_PASSWORD: String(DB_PASSWORD || ''),
            DB_DATABASE: String(DB_DATABASE || '')
        };
        writeEnvFile(config);
        res.json({ success: true, message: 'Configuration locale enregistrée. Redémarrez le serveur.' });
    } catch (error) {
        console.error('Error writing DB config:', error);
        res.status(500).json({ message: 'Erreur lors de l’enregistrement de la configuration.' });
    }
});

// Test DB Connection
router.post('/test-db-connection', async (req, res) => {
    if (process.env.NODE_ENV === 'production') {
        return res.status(409).json({ ok: false, message: "Testez la base depuis le VPS. La configuration de production n'accepte pas de cible PostgreSQL arbitraire." });
    }
    const { Client } = require('pg');
    const { DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_DATABASE } = req.body || {};
    
    const envConfig = readEnvFile();
    const host = DB_HOST || envConfig.DB_HOST;
    const port = parseInt(DB_PORT || envConfig.DB_PORT || '5432');
    const user = DB_USER || envConfig.DB_USER;
    const password = DB_PASSWORD !== undefined ? DB_PASSWORD : (process.env.DB_PASSWORD || '');
    const database = DB_DATABASE || envConfig.DB_DATABASE;

    if (!host) {
        return res.status(400).json({ ok: false, message: "L'adresse de l'hôte (DB_HOST) est requise pour tester la connexion." });
    }

    const testClient = new Client({
        host,
        port,
        user,
        password,
        database,
        connectionTimeoutMillis: 4000
    });

    try {
        await testClient.connect();
        await testClient.query('SELECT 1');
        res.json({ ok: true, message: 'Connexion PostgreSQL réussie.' });
    } catch (error) {
        console.warn("Database connection test result:", error.message);
        let userMessage = 'Connexion PostgreSQL impossible. Vérifiez les paramètres fournis.';
        if (error.code === 'ECONNREFUSED') {
            userMessage = 'Connexion refusée. Vérifiez que PostgreSQL est démarré et accessible.';
        } else if (error.code === '28P01' || error.message.includes('password authentication')) {
            userMessage = 'Authentification PostgreSQL refusée. Vérifiez le nom utilisateur et le mot de passe.';
        } else if (error.code === '3D000') {
            userMessage = 'La base de données demandée est introuvable.';
        } else if (error.code === 'ETIMEDOUT') {
            userMessage = 'Délai de connexion dépassé. Vérifiez le réseau et le pare-feu.';
        }
        res.status(400).json({ ok: false, message: userMessage });
    } finally {
        try {
            await testClient.end();
        } catch (e) {}
    }
});

module.exports = router;
