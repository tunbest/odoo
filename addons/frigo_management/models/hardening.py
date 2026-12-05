from odoo import api, fields, models, _
from odoo.exceptions import UserError


class FrigoMovement(models.Model):
    _inherit = "frigo.movement"

    _FRIGO_IMMUTABLE_FIELDS = {
        "date", "partner_id", "movement_type", "product_id", "room_id",
        "crate_qty", "gross_weight", "empty_crate_weight", "unit_price",
        "tax_rate", "rent_amount", "deposit_amount", "currency_id",
    }

    @api.model_create_multi
    def create(self, vals_list):
        if any(vals.get("state", "draft") != "draft" for vals in vals_list):
            raise UserError(_("Un mouvement doit être créé en brouillon puis validé."))
        return super().create(vals_list)

    def write(self, vals):
        if "state" in vals and not self.env.context.get("frigo_allow_transition"):
            raise UserError(_("Le statut d'un mouvement doit être changé via les actions prévues."))
        if self._FRIGO_IMMUTABLE_FIELDS.intersection(vals):
            if self.filtered(lambda movement: movement.state == "done"):
                raise UserError(_("Un mouvement validé est verrouillé. Créez un mouvement inverse pour corriger le stock."))
        return super().write(vals)

    def unlink(self):
        if self.filtered(lambda movement: movement.state == "done"):
            raise UserError(_("Un mouvement validé ne peut pas être supprimé."))
        return super().unlink()

    def action_validate(self):
        # Serialize validations of the same movement and of capacity changes
        # targeting the same cold room.
        if self.ids:
            self.env.cr.execute(
                "SELECT id FROM frigo_movement WHERE id = ANY(%s) ORDER BY id FOR UPDATE",
                [self.ids],
            )
            self.invalidate_recordset(["state", "room_id"])
        rooms = self.mapped("room_id")
        if rooms:
            self.env.cr.execute(
                "SELECT id FROM frigo_room WHERE id = ANY(%s) ORDER BY id FOR UPDATE",
                [rooms.ids],
            )
            rooms.invalidate_recordset(["location_ids"])
        return super(FrigoMovement, self.with_context(frigo_allow_transition=True)).action_validate()

    def action_cancel(self):
        return super(FrigoMovement, self.with_context(frigo_allow_transition=True)).action_cancel()

    def _fifo_withdraw(self):
        """Consume FIFO stock with narrowly-scoped elevation for stock writes.

        Standard Frigo users may validate movements but intentionally have
        read-only ACLs on frigo.location. The stock mutation is therefore
        elevated only after the movement's business rules have been checked.
        """
        self.ensure_one()
        domain = [
            ("partner_id", "=", self.partner_id.id),
            ("product_id", "=", self.product_id.id),
            ("room_id", "=", self.room_id.id),
            ("state", "=", "open"),
            ("crate_qty", ">", 0),
        ]
        locations = self.env["frigo.location"].search(domain, order="entry_date asc, id asc")
        if locations:
            self.env.cr.execute(
                "SELECT id FROM frigo_location WHERE id = ANY(%s) ORDER BY entry_date, id FOR UPDATE",
                [locations.ids],
            )
            locations.invalidate_recordset(["crate_qty", "state"])
        remaining = self.crate_qty
        for location in locations:
            if remaining <= 0:
                break
            quantity = min(remaining, location.crate_qty)
            new_quantity = location.crate_qty - quantity
            location.sudo().write({
                "crate_qty": new_quantity,
                "state": "done" if new_quantity == 0 else "open",
                "exit_date": fields.Datetime.now() if new_quantity == 0 else False,
            })
            remaining -= quantity
        if remaining > 0:
            raise UserError(
                _("Stock insuffisant pour ce client, ce produit et cette chambre. Quantité manquante : %s caisse(s).", remaining)
            )


class FrigoPayment(models.Model):
    _inherit = "frigo.payment"

    _FRIGO_PAYMENT_IMMUTABLE_FIELDS = {
        "date", "partner_id", "invoice_id", "payment_type", "amount",
        "method", "reference", "currency_id",
    }

    @api.model_create_multi
    def create(self, vals_list):
        if any(vals.get("state", "draft") != "draft" for vals in vals_list):
            raise UserError(_("Un règlement doit être créé en brouillon puis validé."))
        return super().create(vals_list)

    def write(self, vals):
        if "state" in vals and not self.env.context.get("frigo_allow_transition"):
            raise UserError(_("Le statut d'un règlement doit être changé via les actions prévues."))
        if self._FRIGO_PAYMENT_IMMUTABLE_FIELDS.intersection(vals):
            if self.filtered(lambda payment: payment.state == "posted"):
                raise UserError(_("Un règlement validé est verrouillé."))
        return super().write(vals)

    def unlink(self):
        if self.filtered(lambda payment: payment.state == "posted"):
            raise UserError(_("Un règlement validé ne peut pas être supprimé."))
        return super().unlink()

    def action_post(self):
        invoices = self.mapped("invoice_id").sorted("id")
        if invoices:
            self.env.cr.execute(
                "SELECT id FROM frigo_invoice WHERE id = ANY(%s) ORDER BY id FOR UPDATE",
                [invoices.ids],
            )
            invoices.invalidate_recordset(["payment_ids", "paid_amount", "amount_due", "payment_state"])
        for payment in self:
            if payment.state != "draft":
                continue
            if payment.payment_type == "invoice" and not payment.invoice_id:
                raise UserError(_("Sélectionnez une facture pour un règlement de facture."))
            if payment.payment_type != "invoice" and payment.invoice_id:
                raise UserError(_("Une caution ou une avance ne doit pas être liée à une facture."))
            if payment.invoice_id:
                invoice = payment.invoice_id
                if invoice.partner_id != payment.partner_id:
                    raise UserError(_("Le client du règlement doit être celui de la facture."))
                if invoice.currency_id != payment.currency_id:
                    raise UserError(_("La devise du règlement doit être identique à celle de la facture."))
                invoice.invalidate_recordset(["payment_ids", "paid_amount", "amount_due", "payment_state"])
                if payment.currency_id.compare_amounts(payment.amount, invoice.amount_due) > 0:
                    raise UserError(_("Le règlement dépasse le reste à payer de la facture."))
            payment.with_context(frigo_allow_transition=True).write({"state": "posted"})
            if payment.invoice_id:
                payment.invoice_id.invalidate_recordset(["payment_ids", "paid_amount", "amount_due", "payment_state"])
        return True

    def action_cancel(self):
        if self.filtered(lambda payment: payment.state == "posted"):
            raise UserError(_("Un règlement validé ne peut pas être annulé directement. Enregistrez une opération de remboursement ou de contre-passation."))
        return super(FrigoPayment, self.with_context(frigo_allow_transition=True)).action_cancel()


class FrigoContract(models.Model):
    _inherit = "frigo.contract"

    _FRIGO_CONTRACT_IMMUTABLE_FIELDS = {
        "date", "partner_id", "contract_type", "crate_qty", "deposit_amount",
        "advance_amount", "period", "currency_id",
    }

    @api.model_create_multi
    def create(self, vals_list):
        if any(vals.get("state", "pending") != "pending" for vals in vals_list):
            raise UserError(_("Un contrat doit être créé en attente puis activé ou signé."))
        return super().create(vals_list)

    def write(self, vals):
        if "state" in vals and not self.env.context.get("frigo_allow_transition"):
            raise UserError(_("Le statut d'un contrat doit être changé via les actions prévues."))
        if self._FRIGO_CONTRACT_IMMUTABLE_FIELDS.intersection(vals):
            if self.filtered(lambda contract: contract.state in ("active", "done")):
                raise UserError(_("Un contrat actif ou terminé est verrouillé sur ses conditions."))
        return super().write(vals)

    def unlink(self):
        if self.filtered(lambda contract: contract.state in ("active", "done")):
            raise UserError(_("Un contrat actif ou terminé ne peut pas être supprimé."))
        return super().unlink()

    def action_sign(self):
        if self.filtered(lambda contract: contract.state != "pending"):
            raise UserError(_("Seul un contrat en attente peut être signé."))
        return super(FrigoContract, self.with_context(frigo_allow_transition=True)).action_sign()

    def action_activate_without_signature(self):
        if not self.env.user.has_group("frigo_management.group_frigo_manager"):
            raise UserError(_("Seul un responsable Frigo peut activer un contrat sans signature."))
        if self.filtered(lambda contract: contract.state != "pending"):
            raise UserError(_("Seul un contrat en attente peut être activé."))
        return super(FrigoContract, self.with_context(frigo_allow_transition=True)).action_activate_without_signature()

    def action_done(self):
        if self.filtered(lambda contract: contract.state != "active"):
            raise UserError(_("Seul un contrat actif peut être terminé."))
        return super(FrigoContract, self.with_context(frigo_allow_transition=True)).action_done()

    def action_cancel(self):
        if self.filtered(lambda contract: contract.state not in ("pending", "active")):
            raise UserError(_("Seul un contrat en attente ou actif peut être annulé."))
        return super(FrigoContract, self.with_context(frigo_allow_transition=True)).action_cancel()
