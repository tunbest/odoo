{
    "name": "Frigo - Gestion frigorifique",
    "version": "19.0.1.0.0",
    "category": "Inventory/Inventory",
    "summary": "Clients, chambres froides, caisses, mouvements FIFO, contrats et règlements",
    "author": "Custom module based on the Frigo application",
    "license": "LGPL-3",
    "depends": ["base", "web", "mail", "product"],
    "data": [
        "security/frigo_security.xml",
        "security/ir.model.access.csv",
        "data/frigo_sequence.xml",
        "report/frigo_contract_report.xml",
        "views/frigo_views.xml",
        "views/frigo_menus.xml",
    ],
    "assets": {
        "web.assets_backend": [
            "frigo_management/static/src/scss/frigo_backend.scss",
            "frigo_management/static/src/scss/frigo_dashboard.scss",
            "frigo_management/static/src/js/frigo_dashboard.js",
            "frigo_management/static/src/xml/frigo_dashboard.xml",
        ],
    },
    "application": True,
    "installable": True,
}

# Trigger restoration of the previous Frigo addon on the archived production database.
