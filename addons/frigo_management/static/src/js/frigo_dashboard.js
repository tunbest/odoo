/** @odoo-module **/

import { Component, onWillStart, useState } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

const PALETTE = ["#3b82f6", "#16a34a", "#ef4444", "#f97316", "#8b5cf6", "#eab308"];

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
            clientDistribution: [],
            roomDistribution: [],
            clientDonut: "conic-gradient(#e5e7eb 0 100%)",
            roomDonut: "conic-gradient(#e5e7eb 0 100%)",
            totalCrates: 0,
            totalCapacity: 0,
            currencySymbol: "€",
        });
        onWillStart(() => this.loadDashboard());
    }

    async loadDashboard() {
        this.state.loading = true;
        this.state.error = null;
        try {
            const [locations, rooms, movements, invoices, partners, companies] = await Promise.all([
                this.orm.searchRead("frigo.location", [["state", "=", "open"]], ["partner_id", "room_id", "crate_qty", "entry_date"], { limit: 5000 }),
                this.orm.searchRead("frigo.room", [["active", "=", true]], ["name", "capacity", "occupied", "available"], { limit: 1000, order: "name" }),
                this.orm.searchRead("frigo.movement", [], ["name", "date", "partner_id", "movement_type", "crate_qty", "state"], { limit: 8, order: "date desc, id desc" }),
                this.orm.searchRead("frigo.invoice", [["amount_due", ">", 0]], ["amount_due"], { limit: 5000 }),
                this.orm.searchRead("res.partner", [], ["frigo_empty_available"], { limit: 5000 }),
                this.orm.searchRead("res.company", [], ["currency_id"], { limit: 1 }),
            ]);

            const totalCrates = locations.reduce((sum, item) => sum + (Number(item.crate_qty) || 0), 0);
            const activeClients = new Set(locations.map(item => item.partner_id?.[0]).filter(Boolean)).size;
            const emptyOutside = partners.reduce((sum, item) => sum + (Number(item.frigo_empty_available) || 0), 0);
            const currencyId = companies[0]?.currency_id?.[0];
            if (currencyId) {
                const currencies = await this.orm.read("res.currency", [currencyId], ["symbol"]);
                this.state.currencySymbol = currencies[0]?.symbol || "€";
            }
            const pendingAmount = invoices.reduce((sum, item) => sum + (Number(item.amount_due) || 0), 0);
            const totalCapacity = rooms.reduce((sum, room) => sum + (Number(room.capacity) || 0), 0);
            const occupancy = totalCapacity ? Math.round((totalCrates / totalCapacity) * 100) : 0;

            this.state.metrics = [
                { label: "Caisses en stock", value: this.number(totalCrates), icon: "fa-cubes", tone: "blue", hint: "Caisses actuellement stockées", action: "frigo_management.action_frigo_locations" },
                { label: "Clients actifs", value: this.number(activeClients), icon: "fa-users", tone: "violet", hint: "Clients avec du stock", action: "frigo_management.action_frigo_locations" },
                { label: "Caisses chez les clients", value: this.number(emptyOutside), icon: "fa-truck", tone: "rose", hint: "Caisses vides à récupérer", action: "frigo_management.action_frigo_movements" },
                { label: "Paiements en attente", value: this.currency(pendingAmount), icon: "fa-credit-card", tone: "amber", hint: "Solde restant à encaisser", action: "frigo_management.action_frigo_invoices" },
                { label: "Taux d’occupation", value: occupancy + "%", icon: "fa-thermometer-half", tone: "green", hint: this.number(totalCrates) + " / " + this.number(totalCapacity) + " caisses", action: "frigo_management.action_frigo_rooms" },
            ];
            this.state.totalCrates = totalCrates;
            this.state.totalCapacity = totalCapacity;
            this.state.movements = movements;
            this.state.clientDistribution = this.groupDistribution(locations, "partner_id");
            this.state.roomDistribution = this.groupDistribution(locations, "room_id");
            this.state.clientDonut = this.donut(this.state.clientDistribution);
            this.state.roomDonut = this.donut(this.state.roomDistribution);
        } catch (error) {
            console.error("Frigo dashboard loading failed", error);
            this.state.error = "Impossible de charger les données Frigo. Vérifiez vos droits d’accès puis réessayez.";
        } finally {
            this.state.loading = false;
        }
    }

    groupDistribution(records, field) {
        const values = new Map();
        for (const record of records) {
            const relation = record[field];
            if (!relation?.[0]) continue;
            const key = relation[0];
            const current = values.get(key) || { label: relation[1], value: 0 };
            current.value += Number(record.crate_qty) || 0;
            values.set(key, current);
        }
        return [...values.values()]
            .sort((a, b) => b.value - a.value)
            .slice(0, 6)
            .map((item, index) => ({ ...item, color: PALETTE[index] }));
    }

    donut(items) {
        const total = items.reduce((sum, item) => sum + item.value, 0);
        if (!total) return "conic-gradient(#e5e7eb 0 100%)";
        let cursor = 0;
        const stops = items.map(item => {
            const start = cursor;
            cursor += (item.value / total) * 100;
            return item.color + " " + start + "% " + cursor + "%";
        });
        return "conic-gradient(" + stops.join(", ") + ")";
    }

    number(value) {
        return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(value || 0);
    }

    currency(value) {
        return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(value || 0) + " " + (this.state.currencySymbol || "€");
    }

    percentage(value, total) {
        return total ? ((value / total) * 100).toFixed(1) + "%" : "0%";
    }

    openAction(xmlId) {
        return this.action.doAction(xmlId);
    }

    openMovement(id) {
        return this.action.doAction({
            type: "ir.actions.act_window",
            name: "Mouvement",
            res_model: "frigo.movement",
            res_id: id,
            views: [[false, "form"]],
            target: "current",
        });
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
