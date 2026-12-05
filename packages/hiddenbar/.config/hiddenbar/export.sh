#!/usr/bin/env bash
set -eo pipefail

if [[ $# != 0 ]]; then
    printf 'Usage: %s\n' "$0" >&2
    exit 2
fi

if [[ $(uname -s) != Darwin ]]; then
    printf 'Hidden Bar preferences require macOS.\n' >&2
    exit 1
fi

config_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
preferences_dir="$config_dir/preferences"
source "$config_dir/schema.sh"

snapshot=$(mktemp)
trap 'rm -f "$snapshot"' EXIT
defaults export "$HIDDENBAR_DOMAIN" - > "$snapshot"
plutil -lint -s "$snapshot"

# Validate the snapshot before replacing any preference files.
keys=() values=() missing=()
while read -r key type; do
    if ! actual_type=$(plutil -type "$key" "$snapshot" 2>/dev/null); then
        missing+=("$key")
        continue
    fi
    # Older versions may have stored the delay as an integer.
    if [[ $actual_type != "$type" && ! ( $type == float && $actual_type == integer ) ]]; then
        printf 'Unexpected Hidden Bar type for %s: %s\n' "$key" "$actual_type" >&2
        exit 1
    fi
    value=$(plutil -extract "$key" raw "$snapshot")
    if ! hiddenbar_valid_value "$type" "$value"; then
        printf 'Invalid Hidden Bar value for %s\n' "$key" >&2
        exit 1
    fi
    keys+=("$key") values+=("$value")
done <<< "$HIDDENBAR_SETTINGS"

mkdir -p "$preferences_dir"
for key in "${missing[@]}"; do
    rm -f "$preferences_dir/$key"
done
for ((i = 0; i < ${#keys[@]}; i++)); do
    printf '%s\n' "${values[i]}" > "$preferences_dir/${keys[i]}"
done

printf 'Exported %d Hidden Bar preferences to %s\n' "${#keys[@]}" "$preferences_dir"
