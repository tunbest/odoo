/** @odoo-module **/

import { Component, onMounted, onWillUnmount, useRef } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

class FrigoReactBridge extends Component {
    static template = "frigo_management.FrigoReactBridge";

    setup() {
        this.mountPoint = useRef("frigoReactRoot");
        this.orm = useService("orm");
        this.action = useService("action");
        this.unmountReact = null;

        onMounted(() => {
            if (!window.FrigoReact || typeof window.FrigoReact.mount !== "function") {
                console.error("Frigo React bundle is missing. Check the frontend build and Odoo assets.");
                return;
            }
            this.unmountReact = window.FrigoReact.mount(this.mountPoint.el, {
                orm: this.orm,
                action: this.action,
            });
        });

        onWillUnmount(() => {
            if (this.unmountReact) {
                this.unmountReact();
                this.unmountReact = null;
            }
        });
    }
}

registry.category("actions").add("frigo_management.dashboard", FrigoReactBridge);
