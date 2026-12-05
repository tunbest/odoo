FROM odoo:19

USER root
COPY --chown=odoo:odoo docker/odoo-entrypoint.sh /usr/local/bin/odoo-entrypoint.sh
RUN chmod 0755 /usr/local/bin/odoo-entrypoint.sh
USER odoo
