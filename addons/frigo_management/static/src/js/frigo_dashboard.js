/** @odoo-module **/

import { Component, onWillStart, useState } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

export class FrigoDashboard extends Component {
    static template = "frigo_management.FrigoDashboard";

    setup() {
        this.orm = useService("orm");
        this.action = useService("action");
        this.state = useState({
            loading: true,
            error: null,
            metrics: [],
            movements: [],
        });
        onWillStart(() => this.loadDashboard());
    }

    async loadDashboard() {
        this.state.loading = true;
        this.state.error = null;
        try {
            const [openLots, activeRooms, pendingMovements, activeContracts, movements] = await Promise.all([
                this.orm.searchCount("frigo.location", [["state", "=", "open"]]),
                this.orm.searchCount("frigo.room", [["active", "=", true]]),
                this.orm.searchCount("frigo.movement", [["state", "=", "draft"]]),
                this.orm.searchCount("frigo.contract", [["state", "=", "active"]]),
                this.orm.searchRead(
                    "frigo.movement",
                    [],
                    ["name", "date", "partner_id", "movement_type", "crate_qty", "state"],
                    { limit: 7, order: "date desc, id desc" }
                ),
            ]);

            this.state.metrics = [
                { label: "Lots en chambre froide", value: openLots, icon: "fa-snowflake-o", tone: "blue", hint: "Stock client actif", action: "frigo_management.action_frigo_locations" },
                { label: "Chambres actives", value: activeRooms, icon: "fa-warehouse", tone: "violet", hint: "Capacités disponibles", action: "frigo_management.action_frigo_rooms" },
                { label: "Mouvements à traiter", value: pendingMovements, icon: "fa-exchange", tone: "amber", hint: "En attente de validation", action: "frigo_management.action_frigo_movements" },
                { label: "Contrats actifs", value: activeContracts, icon: "fa-file-text-o", tone: "green", hint: "Contrats en cours", action: "frigo_management.action_frigo_contracts" },
            ];
            this.state.movements = movements;
        } catch (error) {
            console.error("Frigo dashboard loading failed", error);
            this.state.error = "Les indicateurs ne peuvent pas être chargés. Vérifiez vos droits d’accès puis réessayez.";
        } finally {
            this.state.loading = false;
        }
    }

    openAction(xmlId) {
        return this.action.doAction(xmlId);
    }

    movementLabel(type) {
        const labels = {
            location_in: "Entrée en stockage",
            empty_return: "Retour de caisses",
            sale: "Vente",
            location_out: "Sortie de stockage",
            empty_out: "Remise de caisses",
        };
        return labels[type] || type || "—";
    }

    movementState(state) {
        return state === "done" ? "Validé" : state === "cancel" ? "Annulé" : "Brouillon";
    }

    formatDate(value) {
        if (!value) return "—";
        const date = new Date(value.replace(" ", "T") + (value.includes("Z") ? "" : "Z"));
        return new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "short", year: "numeric" }).format(date);
    }
}

registry.category("actions").add("frigo_management.dashboard", FrigoDashboard);
