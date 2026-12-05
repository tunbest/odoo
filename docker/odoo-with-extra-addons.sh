#!/bin/bash
set -euo pipefail
CONFIG=/etc/odoo/odoo.conf
ADDONS_PATH="$(python3 - <<'PY'
import configparser
config = configparser.ConfigParser()
config.read('/etc/odoo/odoo.conf')
print(config.get('options', 'addons_path', fallback='/usr/lib/python3/dist-packages/odoo/addons'))
PY
)"
case ",$ADDONS_PATH," in
  *,/mnt/extra-addons,*) ;;
  *) ADDONS_PATH="${ADDONS_PATH},/mnt/extra-addons" ;;
esac
exec odoo -c "$CONFIG" --addons-path="$ADDONS_PATH" "$@"
