#!/bin/sh
# Runs wrangler with this project's own sign-in and account, kept outside the repository.
set -eu
dir="$HOME/.config/validated-wrangler"
unset CLOUDFLARE_API_TOKEN
XDG_CONFIG_HOME="$dir" CLOUDFLARE_ACCOUNT_ID="$(cat "$dir/account_id")" WRANGLER_SEND_METRICS=false exec npx wrangler "$@"
