FROM odoo:19

USER root

# Package repository-managed addons and the addon-path launcher in the image.
# Enterprise addons and production Odoo configuration remain VPS-mounted.
COPY --chown=odoo:odoo addons/ /mnt/extra-addons/
COPY --chown=odoo:odoo docker/odoo-with-extra-addons.sh /usr/local/bin/odoo-with-extra-addons.sh

RUN chmod 0755 /usr/local/bin/odoo-with-extra-addons.sh \
    && python3 -c "import ast,pathlib,xml.etree.ElementTree as ET; root=pathlib.Path('/mnt/extra-addons'); [ast.parse(p.read_text(encoding='utf-8'), filename=str(p)) for p in root.glob('*/__manifest__.py')]; [compile(p.read_text(encoding='utf-8'), str(p), 'exec') for p in root.rglob('*.py')]; [ET.parse(p) for p in root.rglob('*.xml')]; print('Addon manifests, Python syntax and XML validated.')"

USER odoo
