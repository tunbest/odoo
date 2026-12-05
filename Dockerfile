FROM odoo:19

USER root

# Package all repository-managed addons and the addon-path launcher in the image.
# Enterprise addons and the production Odoo configuration remain VPS-mounted.
COPY --chown=odoo:odoo addons/ /mnt/extra-addons/
COPY --chown=odoo:odoo docker/odoo-with-extra-addons.sh /usr/local/bin/odoo-with-extra-addons.sh

RUN chmod 0755 /usr/local/bin/odoo-with-extra-addons.sh \
    && python3 - <<'PY'
import ast
import pathlib
import xml.etree.ElementTree as ET

root = pathlib.Path("/mnt/extra-addons")
for manifest in root.glob("*/__manifest__.py"):
    ast.parse(manifest.read_text(encoding="utf-8"), filename=str(manifest))
for source in root.rglob("*.py"):
    compile(source.read_text(encoding="utf-8"), str(source), "exec")
for xml_file in root.rglob("*.xml"):
    ET.parse(xml_file)
print("Validated addon manifests, Python syntax and XML files.")
PY

USER odoo
