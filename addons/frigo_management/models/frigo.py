from odoo import api, fields, models, _, Command
from odoo.exceptions import UserError, ValidationError
from odoo.tools import float_compare, float_is_zero


class ResPartner(models.Model):
    _inherit = "res.partner"

    frigo_cin = fields.Char(string="CIN", copy=False, index=True)
    frigo_crate_balance = fields.Integer(string="Caisses vides détenues", compute="_compute_frigo_balances")
    frigo_crates_in_storage = fields.Integer(string="Caisses en chambre froide", compute="_compute_frigo_balances")
    frigo_empty_available = fields.Integer(string="Caisses vides disponibles", compute="_compute_frigo_balances")
    frigo_location_ids = fields.One2many("frigo.location", "partner_id", string="Stock en chambre froide")
    frigo_contract_ids = fields.One2many("frigo.contract", "partner_id", string="Contrats")
    frigo_movement_ids = fields.One2many("frigo.movement", "partner_id", string="Mouvements")

    @api.depends("frigo_movement_ids.state", "frigo_movement_ids.movement_type", "frigo_movement_ids.crate_qty", "frigo_location_ids.state", "frigo_location_ids.crate_qty")
    def _compute_frigo_balances(self):
        for partner in self:
            done = partner.frigo_movement_ids.filtered(lambda m: m.state == "done")
            owned = sum(done.filtered(lambda m: m.movement_type == "empty_out").mapped("crate_qty"))
            owned -= sum(done.filtered(lambda m: m.movement_type in ("empty_return", "sale", "location_out")).mapped("crate_qty"))
            in_storage = sum(partner.frigo_location_ids.filtered(lambda l: l.state == "open").mapped("crate_qty"))
            partner.frigo_crate_balance = max(0, owned)
            partner.frigo_crates_in_storage = in_storage
            partner.frigo_empty_available = max(0, owned - in_storage)

    @api.constrains("frigo_cin")
    def _check_frigo_cin(self):
        for rec in self.filtered("frigo_cin"):
            duplicate = self.search_count([("frigo_cin", "=", rec.frigo_cin), ("id", "!=", rec.id)])
            if duplicate:
                raise ValidationError(_("Cette CIN est déjà utilisée par un autre contact."))


class ProductTemplate(models.Model):
    _inherit = "product.template"

    frigo_category = fields.Selection([
        ("general", "Général"), ("fresh", "Frais"), ("frozen", "Surgelé"),
        ("meat", "Viande"), ("fish", "Poisson"), ("dairy", "Produit laitier"),
        ("vegetable", "Légume"), ("fruit", "Fruit"),
    ], string="Catégorie Frigo", default="general")
    frigo_location_count = fields.Integer(compute="_compute_frigo_stock")
    frigo_crate_stock = fields.Integer(string="Caisses en stock", compute="_compute_frigo_stock")

    def _compute_frigo_stock(self):
        Location = self.env["frigo.location"]
        for product in self:
            locs = Location.search([("product_id", "=", product.product_variant_id.id), ("state", "=", "open")])
            product.frigo_location_count = len(locs)
            product.frigo_crate_stock = sum(locs.mapped("crate_qty"))


class FrigoRoom(models.Model):
    _name = "frigo.room"
    _description = "Chambre froide"
    _inherit = ["mail.thread", "mail.activity.mixin"]
    _order = "name"

    name = fields.Char(string="Nom", required=True, tracking=True)
    code = fields.Char(string="Code")
    capacity = fields.Integer(string="Capacité (caisses)", required=True, default=0, tracking=True)
    active = fields.Boolean(default=True)
    location_ids = fields.One2many("frigo.location", "room_id", string="Emplacements")
    occupied = fields.Integer(string="Occupé", compute="_compute_capacity")
    available = fields.Integer(string="Disponible", compute="_compute_capacity")

    _sql_constraints = [("frigo_room_name_uniq", "unique(name)", "Le nom de la chambre doit être unique.")]

    @api.depends("location_ids.crate_qty", "location_ids.state", "capacity")
    def _compute_capacity(self):
        for room in self:
            room.occupied = sum(room.location_ids.filtered(lambda l: l.state == "open").mapped("crate_qty"))
            room.available = room.capacity - room.occupied

    @api.constrains("capacity")
    def _check_capacity(self):
        for room in self:
            if room.capacity < room.occupied:
                raise ValidationError(_("La capacité ne peut pas être inférieure à l'occupation actuelle."))


class FrigoLocation(models.Model):
    _name = "frigo.location"
    _description = "Stock client en chambre froide"
    _inherit = ["mail.thread", "mail.activity.mixin"]
    _order = "entry_date, id"

    name = fields.Char(compute="_compute_name", store=True)
    partner_id = fields.Many2one("res.partner", string="Client", required=True, index=True, tracking=True)
    product_id = fields.Many2one("product.product", string="Produit", required=True, index=True)
    room_id = fields.Many2one("frigo.room", string="Chambre froide", required=True, index=True)
    crate_qty = fields.Integer(string="Caisses restantes", required=True, default=0, tracking=True)
    initial_crate_qty = fields.Integer(string="Quantité initiale", required=True)
    entry_date = fields.Datetime(string="Date d'entrée", required=True, default=fields.Datetime.now, index=True)
    exit_date = fields.Datetime(string="Date de sortie")
    state = fields.Selection([("open", "En cours"), ("done", "Terminé")], default="open", required=True, tracking=True)
    movement_id = fields.Many2one("frigo.movement", string="Mouvement d'origine", ondelete="restrict")

    @api.depends("partner_id", "product_id", "room_id", "entry_date")
    def _compute_name(self):
        for rec in self:
            rec.name = "%s / %s / %s" % (rec.partner_id.display_name or "", rec.product_id.display_name or "", rec.room_id.display_name or "")

    @api.constrains("crate_qty", "initial_crate_qty")
    def _check_qty(self):
        for rec in self:
            if rec.crate_qty < 0 or rec.initial_crate_qty <= 0 or rec.crate_qty > rec.initial_crate_qty:
                raise ValidationError(_("Les quantités de caisses sont incohérentes."))


class FrigoMovement(models.Model):
    _name = "frigo.movement"
    _description = "Mouvement Frigo"
    _inherit = ["mail.thread", "mail.activity.mixin"]
    _order = "date desc, id desc"

    name = fields.Char(string="Référence", required=True, copy=False, readonly=True, default="Nouveau", index=True)
    date = fields.Datetime(string="Date", required=True, default=fields.Datetime.now, tracking=True)
    partner_id = fields.Many2one("res.partner", string="Client", required=True, index=True, tracking=True)
    movement_type = fields.Selection([
        ("location_in", "Entrée en location / stockage"),
        ("empty_return", "Retour de caisses vides"),
        ("sale", "Vente"),
        ("location_out", "Fin de location / sortie"),
        ("empty_out", "Remise de caisses vides au client"),
    ], string="Type", required=True, tracking=True)
    product_id = fields.Many2one("product.product", string="Produit")
    room_id = fields.Many2one("frigo.room", string="Chambre froide")
    crate_qty = fields.Integer(string="Nombre de caisses", required=True, default=1)
    gross_weight = fields.Float(string="Poids brut (kg)", digits=(16, 3))
    empty_crate_weight = fields.Float(string="Poids des caisses vides (kg)", digits=(16, 3), default=0)
    net_weight = fields.Float(string="Poids net (kg)", compute="_compute_amounts", store=True, digits=(16, 3))
    unit_price = fields.Monetary(string="Prix unitaire", currency_field="currency_id")
    tax_rate = fields.Float(string="TVA (%)", default=0)
    amount_untaxed = fields.Monetary(string="Montant HT", compute="_compute_amounts", store=True, currency_field="currency_id")
    tax_amount = fields.Monetary(string="TVA", compute="_compute_amounts", store=True, currency_field="currency_id")
    amount_total = fields.Monetary(string="Montant TTC", compute="_compute_amounts", store=True, currency_field="currency_id")
    rent_amount = fields.Monetary(string="Loyer", currency_field="currency_id")
    deposit_amount = fields.Monetary(string="Caution", currency_field="currency_id")
    payment_state = fields.Selection([("pending", "En attente"), ("paid", "Payé"), ("partial", "Partiel")], default="pending", tracking=True)
    state = fields.Selection([("draft", "Brouillon"), ("done", "Validé"), ("cancel", "Annulé")], default="draft", required=True, tracking=True)
    location_ids = fields.One2many("frigo.location", "movement_id", string="Lignes de stock créées")
    audit_ids = fields.One2many("frigo.audit", "movement_id", string="Journal d'audit")
    invoice_id = fields.Many2one("frigo.invoice", string="Facture", readonly=True)
    notes = fields.Text(string="Notes")
    currency_id = fields.Many2one("res.currency", default=lambda self: self.env.company.currency_id.id, required=True)
    validated_by = fields.Many2one("res.users", string="Validé par", readonly=True)
    validated_at = fields.Datetime(string="Date de validation", readonly=True)

    @api.depends("gross_weight", "crate_qty", "empty_crate_weight", "unit_price", "tax_rate")
    def _compute_amounts(self):
        for rec in self:
            rec.net_weight = max(0.0, rec.gross_weight - (rec.crate_qty * rec.empty_crate_weight))
            rec.amount_untaxed = rec.net_weight * rec.unit_price if rec.movement_type == "sale" else 0.0
            rec.tax_amount = rec.amount_untaxed * rec.tax_rate / 100.0
            rec.amount_total = rec.amount_untaxed + rec.tax_amount

    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            if vals.get("name", "Nouveau") == "Nouveau":
                vals["name"] = self.env["ir.sequence"].next_by_code("frigo.movement") or "Nouveau"
        return super().create(vals_list)

    @api.constrains("crate_qty", "tax_rate")
    def _check_movement_values(self):
        for rec in self:
            if rec.crate_qty <= 0:
                raise ValidationError(_("Le nombre de caisses doit être supérieur à zéro."))
            if rec.tax_rate < 0 or rec.tax_rate > 100:
                raise ValidationError(_("Le taux de TVA doit être compris entre 0 et 100."))

    def _get_empty_crate_balance(self):
        self.ensure_one()
        done = self.env["frigo.movement"].search([("partner_id", "=", self.partner_id.id), ("state", "=", "done")])
        owned = sum(done.filtered(lambda m: m.movement_type == "empty_out").mapped("crate_qty"))
        owned -= sum(done.filtered(lambda m: m.movement_type in ("empty_return", "sale", "location_out")).mapped("crate_qty"))
        stored = sum(self.env["frigo.location"].search([("partner_id", "=", self.partner_id.id), ("state", "=", "open")]).mapped("crate_qty"))
        return owned - stored

    def _fifo_withdraw(self):
        self.ensure_one()
        domain = [("partner_id", "=", self.partner_id.id), ("product_id", "=", self.product_id.id), ("room_id", "=", self.room_id.id), ("state", "=", "open"), ("crate_qty", ">", 0)]
        locations = self.env["frigo.location"].search(domain, order="entry_date asc, id asc")
        if locations:
            self.env.cr.execute("SELECT id FROM frigo_location WHERE id IN %s ORDER BY entry_date, id FOR UPDATE", [tuple(locations.ids)])
            locations.invalidate_recordset(["crate_qty", "state"])
        remaining = self.crate_qty
        for loc in locations:
            if remaining <= 0:
                break
            take = min(remaining, loc.crate_qty)
            new_qty = loc.crate_qty - take
            loc.write({"crate_qty": new_qty, "state": "done" if new_qty == 0 else "open", "exit_date": fields.Datetime.now() if new_qty == 0 else False})
            remaining -= take
        if remaining > 0:
            raise UserError(_("Stock insuffisant pour ce client, ce produit et cette chambre. Quantité manquante : %s caisse(s).", remaining))

    def action_validate(self):
        for rec in self:
            if rec.state != "draft":
                continue
            if rec.movement_type in ("location_in", "sale", "location_out") and (not rec.product_id or not rec.room_id):
                raise UserError(_("Veuillez sélectionner un produit et une chambre froide."))
            if rec.movement_type == "location_in":
                available_empty = rec._get_empty_crate_balance()
                if rec.crate_qty > available_empty:
                    raise UserError(_("Le client ne dispose pas d'assez de caisses vides. Disponibles : %s.", available_empty))
                room = rec.room_id
                occupied = sum(room.location_ids.filtered(lambda l: l.state == "open").mapped("crate_qty"))
                if rec.crate_qty > room.capacity - occupied:
                    raise UserError(_("Capacité dépassée dans cette chambre. Disponible : %s caisse(s).", room.capacity - occupied))
                self.env["frigo.location"].sudo().create({
                    "partner_id": rec.partner_id.id, "product_id": rec.product_id.id,
                    "room_id": room.id, "crate_qty": rec.crate_qty,
                    "initial_crate_qty": rec.crate_qty, "entry_date": rec.date,
                    "movement_id": rec.id,
                })
            elif rec.movement_type == "empty_return":
                available_empty = rec._get_empty_crate_balance()
                if rec.crate_qty > available_empty:
                    raise UserError(_("Le client ne dispose que de %s caisse(s) vide(s) disponible(s).", available_empty))
            elif rec.movement_type in ("sale", "location_out"):
                rec._fifo_withdraw()
                if rec.movement_type == "sale":
                    rec._create_invoice("sale")
                elif rec.amount_total or rec.rent_amount or rec.deposit_amount:
                    rec._create_invoice("location_out")
            elif rec.movement_type == "empty_out":
                pass
            rec.write({"state": "done", "validated_by": self.env.user.id, "validated_at": fields.Datetime.now()})
            self.env["frigo.audit"].sudo().create({"movement_id": rec.id, "action_type": "validation", "changed_by": self.env.user.id, "new_values": {"state": "done", "movement_type": rec.movement_type, "crate_qty": rec.crate_qty, "partner": rec.partner_id.display_name}})
            rec.message_post(body=_("Mouvement validé par %s.", self.env.user.display_name))
        return True

    def _create_invoice(self, invoice_type):
        self.ensure_one()
        if self.invoice_id:
            return self.invoice_id
        invoice = self.env["frigo.invoice"].sudo().create({
            "movement_id": self.id, "partner_id": self.partner_id.id,
            "invoice_type": invoice_type,
            "amount_untaxed": self.amount_untaxed if invoice_type == "sale" else self.rent_amount,
            "tax_amount": self.tax_amount if invoice_type == "sale" else 0,
            "amount_total": self.amount_total if invoice_type == "sale" else self.rent_amount + self.deposit_amount,
            "date": self.date,
        })
        self.invoice_id = invoice
        return invoice

    def action_cancel(self):
        for rec in self:
            if rec.state == "done":
                raise UserError(_("Un mouvement validé ne peut pas être supprimé ou annulé directement. Créez un mouvement inverse pour conserver la traçabilité."))
            rec.state = "cancel"
        return True


class FrigoContract(models.Model):
    _name = "frigo.contract"
    _description = "Contrat Frigo"
    _inherit = ["mail.thread", "mail.activity.mixin"]
    _order = "date desc, id desc"

    name = fields.Char(string="Référence", required=True, copy=False, readonly=True, default="Nouveau")
    date = fields.Date(string="Date", required=True, default=fields.Date.context_today, tracking=True)
    partner_id = fields.Many2one("res.partner", string="Client", required=True, tracking=True)
    contract_type = fields.Selection([("rental", "Location"), ("loan", "Prêt de caisses")], required=True, default="rental", string="Type")
    crate_qty = fields.Integer(string="Nombre de caisses", required=True, default=1)
    deposit_amount = fields.Monetary(string="Caution", currency_field="currency_id")
    advance_amount = fields.Monetary(string="Avance", currency_field="currency_id")
    period = fields.Char(string="Durée / période", required=True)
    signature = fields.Binary(string="Signature du client", attachment=True)
    signed_at = fields.Datetime(string="Signé le", readonly=True)
    state = fields.Selection([("pending", "En attente"), ("active", "Actif"), ("done", "Terminé"), ("cancel", "Annulé")], default="pending", required=True, tracking=True)
    currency_id = fields.Many2one("res.currency", default=lambda self: self.env.company.currency_id.id, required=True)
    notes = fields.Text(string="Notes")

    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            if vals.get("name", "Nouveau") == "Nouveau":
                vals["name"] = self.env["ir.sequence"].next_by_code("frigo.contract") or "Nouveau"
        return super().create(vals_list)

    def action_sign(self):
        for rec in self:
            if not rec.signature:
                raise UserError(_("Ajoutez la signature du client avant de valider."))
            rec.write({"state": "active", "signed_at": fields.Datetime.now()})
        return True

    def action_activate_without_signature(self):
        for rec in self:
            rec.write({"state": "active"})
        return True

    def action_done(self):
        self.write({"state": "done"})
        return True

    def action_cancel(self):
        self.write({"state": "cancel"})
        return True


class FrigoInvoice(models.Model):
    _name = "frigo.invoice"
    _description = "Facture Frigo"
    _inherit = ["mail.thread", "mail.activity.mixin"]
    _order = "date desc, id desc"

    name = fields.Char(string="Numéro", required=True, copy=False, readonly=True, default="Nouveau")
    date = fields.Datetime(default=fields.Datetime.now, required=True)
    partner_id = fields.Many2one("res.partner", string="Client", required=True, index=True)
    movement_id = fields.Many2one("frigo.movement", string="Mouvement", ondelete="restrict")
    invoice_type = fields.Selection([("sale", "Vente"), ("location_out", "Fin de location")], required=True)
    amount_untaxed = fields.Monetary(currency_field="currency_id")
    tax_amount = fields.Monetary(currency_field="currency_id")
    amount_total = fields.Monetary(currency_field="currency_id")
    paid_amount = fields.Monetary(compute="_compute_payment", currency_field="currency_id", store=True)
    amount_due = fields.Monetary(compute="_compute_payment", currency_field="currency_id", store=True)
    payment_state = fields.Selection([("pending", "En attente"), ("partial", "Partiel"), ("paid", "Payé")], compute="_compute_payment", store=True)
    payment_ids = fields.One2many("frigo.payment", "invoice_id", string="Règlements")
    currency_id = fields.Many2one("res.currency", default=lambda self: self.env.company.currency_id.id, required=True)

    @api.depends("amount_total", "payment_ids.amount", "payment_ids.state")
    def _compute_payment(self):
        for rec in self:
            rec.paid_amount = sum(rec.payment_ids.filtered(lambda p: p.state == "posted").mapped("amount"))
            rec.amount_due = max(0, rec.amount_total - rec.paid_amount)
            rec.payment_state = "paid" if float_is_zero(rec.amount_due, precision_rounding=rec.currency_id.rounding) else ("partial" if rec.paid_amount else "pending")

    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            if vals.get("name", "Nouveau") == "Nouveau":
                vals["name"] = self.env["ir.sequence"].next_by_code("frigo.invoice") or "Nouveau"
        return super().create(vals_list)


class FrigoPayment(models.Model):
    _name = "frigo.payment"
    _description = "Règlement Frigo"
    _inherit = ["mail.thread", "mail.activity.mixin"]
    _order = "date desc, id desc"

    name = fields.Char(string="Référence", required=True, copy=False, readonly=True, default="Nouveau")
    date = fields.Date(default=fields.Date.context_today, required=True)
    partner_id = fields.Many2one("res.partner", string="Client", required=True, index=True)
    invoice_id = fields.Many2one("frigo.invoice", string="Facture", ondelete="restrict")
    payment_type = fields.Selection([("invoice", "Règlement facture"), ("deposit", "Caution"), ("advance", "Avance")], required=True, default="invoice")
    amount = fields.Monetary(required=True, currency_field="currency_id")
    method = fields.Selection([("cash", "Espèces"), ("bank", "Virement"), ("card", "Carte"), ("cheque", "Chèque")], default="cash", required=True)
    reference = fields.Char(string="Référence de paiement")
    notes = fields.Text()
    state = fields.Selection([("draft", "Brouillon"), ("posted", "Validé"), ("cancel", "Annulé")], default="draft", required=True, tracking=True)
    currency_id = fields.Many2one("res.currency", default=lambda self: self.env.company.currency_id.id, required=True)

    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            if vals.get("name", "Nouveau") == "Nouveau":
                vals["name"] = self.env["ir.sequence"].next_by_code("frigo.payment") or "Nouveau"
        return super().create(vals_list)

    @api.constrains("amount")
    def _check_amount(self):
        for rec in self:
            if rec.amount <= 0:
                raise ValidationError(_("Le montant du règlement doit être positif."))

    def action_post(self):
        for rec in self:
            if rec.invoice_id and rec.invoice_id.partner_id != rec.partner_id:
                raise UserError(_("Le client du règlement doit être celui de la facture."))
            if rec.invoice_id and rec.amount > rec.invoice_id.amount_due + rec.currency_id.rounding:
                raise UserError(_("Le règlement dépasse le reste à payer de la facture."))
            rec.state = "posted"
        return True

    def action_cancel(self):
        self.write({"state": "cancel"})
        return True


class FrigoAudit(models.Model):
    _name = "frigo.audit"
    _description = "Journal d'audit Frigo"
    _order = "changed_at desc, id desc"

    movement_id = fields.Many2one("frigo.movement", string="Mouvement", required=True, ondelete="restrict", index=True)
    action_type = fields.Char(string="Action", required=True)
    changed_by = fields.Many2one("res.users", string="Utilisateur", required=True)
    changed_at = fields.Datetime(default=fields.Datetime.now, required=True)
    old_values = fields.Json(string="Anciennes valeurs")
    new_values = fields.Json(string="Nouvelles valeurs")


class ResConfigSettings(models.TransientModel):
    _inherit = "res.config.settings"

    frigo_company_name = fields.Char(string="Nom commercial")
    frigo_company_address = fields.Text(string="Adresse")
    frigo_company_phone = fields.Char(string="Téléphone")
    frigo_company_email = fields.Char(string="E-mail")
    frigo_fiscal_id = fields.Char(string="Matricule fiscal")
    frigo_currency_symbol = fields.Char(string="Symbole monétaire", default="DT")
    # Dedicated currency field: company_currency_id is not defined on
    # res.config.settings in a base-only installation.
    frigo_currency_id = fields.Many2one(
        "res.currency",
        string="Devise",
        related="company_id.currency_id",
        readonly=True,
    )
    frigo_caution_per_crate = fields.Monetary(string="Caution par caisse", currency_field="frigo_currency_id")
    frigo_empty_crate_weight = fields.Float(string="Poids d'une caisse vide (kg)", digits=(16, 3))
    frigo_tax_rate = fields.Float(string="TVA par défaut (%)")
    frigo_rent_per_crate_day = fields.Monetary(string="Loyer par caisse / jour", currency_field="frigo_currency_id")
    frigo_total_available_crates = fields.Integer(string="Parc total de caisses")

    def get_values(self):
        res = super().get_values()
        ICP = self.env["ir.config_parameter"].sudo()
        for field in ("frigo_company_name", "frigo_company_address", "frigo_company_phone", "frigo_company_email", "frigo_fiscal_id", "frigo_currency_symbol", "frigo_caution_per_crate", "frigo_empty_crate_weight", "frigo_tax_rate", "frigo_rent_per_crate_day", "frigo_total_available_crates"):
            value = ICP.get_param("frigo." + field, default=False)
            if value is not False:
                res[field] = value
        return res

    def set_values(self):
        super().set_values()
        ICP = self.env["ir.config_parameter"].sudo()
        for field in ("frigo_company_name", "frigo_company_address", "frigo_company_phone", "frigo_company_email", "frigo_fiscal_id", "frigo_currency_symbol", "frigo_caution_per_crate", "frigo_empty_crate_weight", "frigo_tax_rate", "frigo_rent_per_crate_day", "frigo_total_available_crates"):
            ICP.set_param("frigo." + field, getattr(self, field) or "")
