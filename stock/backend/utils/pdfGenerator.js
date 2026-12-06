const PDFDocument = require('pdfkit');

function clean(value, fallback = '—') {
    if (value === undefined || value === null || String(value).trim() === '') return fallback;
    return String(value).replace(/[\\r\\n]+/g, ' ').trim();
}

function money(value, currency) {
    const amount = Number(value);
    if (!Number.isFinite(amount)) return '—';
    return new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount) + ' ' + clean(currency, '€');
}

async function generateContractPdf(contract, clientSignature) {
    if (!contract || !contract.id) throw new Error('Données du contrat manquantes.');
    const doc = new PDFDocument({ size: 'A4', margins: { top: 52, bottom: 58, left: 52, right: 52 }, info: {
        Title: 'Contrat ' + contract.id,
        Author: clean(contract.companyname || contract.companyName, 'Frigo'),
        Subject: 'Exemplaire du contrat signé'
    }});
    const chunks = [];
    const output = new Promise((resolve, reject) => {
        doc.on('data', chunk => chunks.push(chunk));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);
    });
    const company = clean(contract.companyname || contract.companyName, 'Frigo');
    const currency = contract.currencysymbol || contract.currencySymbol || '€';
    const client = [contract.prenom, contract.nom].filter(Boolean).join(' ');
    const date = value => value ? new Date(value).toLocaleDateString('fr-FR') : '—';
    doc.font('Helvetica-Bold').fontSize(20).fillColor('#123047').text(company, { align: 'center' });
    doc.moveDown(0.35).fontSize(15).text('CONTRAT DE ' + clean(contract.type, 'LOCATION').toUpperCase(), { align: 'center' });
    doc.moveDown(0.4).font('Helvetica').fontSize(9).fillColor('#64748b').text('Document contractuel — exemplaire signé', { align: 'center' });
    doc.moveDown(1.5).strokeColor('#cbd5e1').moveTo(52, doc.y).lineTo(543, doc.y).stroke();
    doc.moveDown(1);
    const section = (heading, body) => {
        doc.font('Helvetica-Bold').fontSize(11).fillColor('#123047').text(heading);
        doc.moveDown(0.35).font('Helvetica').fontSize(10).fillColor('#1f2937').text(body, { lineGap: 3 });
        doc.moveDown(1);
    };
    section('1. Parties au contrat', 'Société : ' + company + '\\nClient : ' + clean(client) + '\\nAdresse : ' + clean(contract.companyaddress || contract.companyAddress) + '\\nTéléphone : ' + clean(contract.companyphone || contract.companyPhone) + '\\nIdentifiant fiscal : ' + clean(contract.fiscalid || contract.fiscalId));
    section('2. Objet et durée', 'Type de contrat : ' + clean(contract.type) + '\\nDate de création : ' + date(contract.date) + '\\nPériode / durée : ' + clean(contract.periode));
    section('3. Quantités et conditions financières', 'Nombre de caisses : ' + clean(contract.nbcaisse ?? contract.nbCaisse, '0') + '\\nCaution : ' + money(contract.caution, currency) + '\\nAvance enregistrée : ' + money(contract.avance, currency));
    section('4. Engagement', 'Les parties reconnaissent avoir pris connaissance des informations et conditions indiquées dans le présent document. Les modalités particulières applicables sont celles convenues entre les parties et enregistrées dans le contrat.');
    section('5. Validation électronique', 'Statut : Signé électroniquement\\nDate et heure de signature : ' + (contract.signedat || contract.signedAt ? new Date(contract.signedat || contract.signedAt).toLocaleString('fr-FR') : '—') + '\\nRéférence du contrat : ' + contract.id);
    if (typeof clientSignature === 'string' && clientSignature.startsWith('data:image/png;base64,') && /^[A-Za-z0-9+/]+={0,2}$/.test(clientSignature.slice('data:image/png;base64,'.length))) {
        const image = Buffer.from(clientSignature.slice('data:image/png;base64,'.length), 'base64');
        if (image.length > 0 && image.length <= 1100000) {
            if (doc.y > 630) doc.addPage();
            doc.font('Helvetica-Bold').fontSize(10).fillColor('#123047').text('Signature du client');
            doc.moveDown(0.4);
            try { doc.image(image, 55, doc.y, { fit: [210, 85] }); doc.y += 95; }
            catch { doc.font('Helvetica').fontSize(9).fillColor('#64748b').text('Signature enregistrée électroniquement.'); }
        }
    }
    doc.moveDown(1).font('Helvetica').fontSize(8).fillColor('#64748b').text('Document généré depuis les données enregistrées dans le système Frigo. Référence : ' + contract.id, { align: 'center' });
    doc.end();
    return output;
}
module.exports = { generateContractPdf };
