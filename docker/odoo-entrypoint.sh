#!/bin/bash
set -euo pipefail
exec odoo -c /etc/odoo/odoo.conf "$@"
