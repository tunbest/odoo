{
    "name": "SBIBA - Site vitrine",
    "summary": "Site vitrine SBIBA pour la présentation et la vente de pommes",
    "description": """
        Site officiel SBIBA intégré au module Website d'Odoo.
        Page d'accueil responsive, présentation des variétés de pommes
        et informations de contact.
    """,
    "version": "19.0.1.0.0",
    "category": "Website",
    "author": "SBIBA",
    "license": "LGPL-3",
    "depends": ["website"],
    "data": [
        "data/website.xml",
        "data/homepage.xml",
    ],
    "assets": {
        "web.assets_frontend": [
            "sbiba_website/static/src/css/sbiba.css",
            "sbiba_website/static/src/js/sbiba.js",
        ],
    },
    "installable": True,
    "application": True,
}
