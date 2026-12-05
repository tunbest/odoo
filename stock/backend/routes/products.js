const express = require('express');
const { v4: uuidv4 } = require('uuid');
const pool = require('../db');
const router = express.Router();

// Helper: normalise une ligne products (PostgreSQL retourne tout en minuscules)
function mapProduct(row) {
    if (!row) return null;
    return {
        id:         row.id,
        nom:        row.nom,
        categorie:  row.categorie,
        codeBarres: row.codebarres ?? row.codeBarres ?? null,
    };
}

// GET all products
router.get('/', async (req, res) => {
    try {
        const result = await pool.query('SELECT * FROM products');
        const rows = result.rows;
        res.json(rows.map(mapProduct));
    } catch (error) {
        console.error('Error fetching products:', error);
        res.status(500).json({ message: error.message || 'An unexpected server error occurred while fetching products.', code: error.code });
    }
});

// ADD a new product
router.post('/', async (req, res) => {
    const body = req.body || {};
    const nom = typeof body.nom === 'string' ? body.nom.trim() : '';
    const categorie = typeof body.categorie === 'string' ? body.categorie.trim() : '';
    const codeBarres = typeof body.codeBarres === 'string' ? body.codeBarres.trim() : '';
    if (!nom || !categorie || nom.length > 255 || categorie.length > 255 || codeBarres.length > 255) {
        return res.status(400).json({ message: 'Nom, catégorie ou code-barres invalide.' });
    }
    const id = uuidv4();
    try {
        await pool.query(
            'INSERT INTO products (id, nom, categorie, codebarres) VALUES ($1, $2, $3, $4)',
            [id, nom, categorie, codeBarres || null]
        );
        res.status(201).json(mapProduct({ id, nom, categorie, codebarres }));
    } catch (error) {
        console.error('Error adding product:', error);
        res.status(500).json({ message: 'Impossible d’ajouter ce produit.' });
    }
});

// UPDATE a product
router.put('/:id', async (req, res) => {
    const { id } = req.params;
    const body = req.body || {};
    const nom = typeof body.nom === 'string' ? body.nom.trim() : '';
    const categorie = typeof body.categorie === 'string' ? body.categorie.trim() : '';
    const codeBarres = typeof body.codeBarres === 'string' ? body.codeBarres.trim() : '';
    if (!nom || !categorie || nom.length > 255 || categorie.length > 255 || codeBarres.length > 255) {
        return res.status(400).json({ message: 'Nom, catégorie ou code-barres invalide.' });
    }
    try {
        const result = await pool.query(
            'UPDATE products SET nom = $1, categorie = $2, codebarres = $3 WHERE id = $4',
            [nom, categorie, codeBarres || null, id]
        );
        if (!result.rowCount) return res.status(404).json({ message: 'Produit introuvable.' });
        res.json(mapProduct({ id, nom, categorie, codebarres: codeBarres || null }));
    } catch (error) {
        console.error(`Error updating product ${id}:`, error);
        res.status(500).json({ message: 'Impossible de modifier ce produit.' });
    }
});

// DELETE a product
router.delete('/:id', async (req, res) => {
    const { id } = req.params;
    let connection;
    try {
        connection = await pool.connect();
        await connection.query('BEGIN');
        const product = await connection.query('SELECT id FROM products WHERE id = $1 FOR UPDATE', [id]);
        if (!product.rows.length) {
            await connection.query('ROLLBACK');
            return res.status(404).json({ message: 'Produit introuvable.' });
        }
        const refs = await connection.query(
            'SELECT id FROM movements WHERE productid = $1 UNION ALL SELECT id FROM locations WHERE productid = $1 LIMIT 1',
            [id]
        );
        if (refs.rows.length) {
            await connection.query('ROLLBACK');
            return res.status(403).json({ message: 'Impossible de supprimer ce produit car il est utilisé dans le stock ou l’historique.' });
        }
        await connection.query('DELETE FROM products WHERE id = $1', [id]);
        await connection.query('COMMIT');
        res.json({ success: true });
    } catch (error) {
        if (connection) await connection.query('ROLLBACK').catch(() => {});
        console.error(`Error deleting product ${id}:`, error);
        res.status(500).json({ message: 'Impossible de supprimer ce produit.' });
    } finally {
        if (connection) connection.release();
    }
});

module.exports = router;
