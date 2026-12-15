# Firstmate is a shared checkout, not a globally loaded Pi extension.
FIRSTMATE_SOURCE="https://github.com/kunchenguid/firstmate.git"
FIRSTMATE_REVISION="1e7552c5201828fec1dc678795575f5dd4350166"
NO_MISTAKES_INSTALLER="https://raw.githubusercontent.com/kunchenguid/no-mistakes/355181372f24b5d9ecefeafe4349693fc485bb2f/docs/install.sh"
NO_MISTAKES_INSTALLER_SHA256="7e6ae5ce185189a3aa6c12574c1c322c975f282709cbd8a45bd3203fbf4d35a0"

firstmate_prepare_no_mistakes_installer() {
  local source="$1" destination="$2" checksum
  checksum=$(shasum -a 256 "$source") || return 1
  [[ "${checksum%% *}" == "$NO_MISTAKES_INSTALLER_SHA256" ]] || {
    err "no-mistakes installer checksum mismatch; refusing to execute it"; return 1;
  }
  # Preserve the reviewed installer, omitting only its automatic service start.
  # A changed installer must be reviewed again, not silently executed.
  awk '
    $0 == "\"$BIN_PATH\" daemon restart >/dev/null" { skipped++; next }
    { print }
    END { if (skipped != 1) exit 1 }
  ' "$source" > "$destination" || {
    err "Cannot safely omit no-mistakes daemon startup"; return 1;
  }
}

firstmate_directory() {
  printf '%s\n' "${FIRSTMATE_DIR:-${TARGET_DIR:-$HOME}/firstmate}"
}

firstmate_validate_checkout() {
  local directory="$1" root origin
  [[ ! -L "$directory" ]] || { err "Firstmate checkout must not be a symlink: $directory"; return 1; }
  [[ -e "$directory" ]] || return 0
  root=$(git -C "$directory" rev-parse --show-toplevel 2>/dev/null) || {
    err "Existing Firstmate path is not a checkout: $directory"; return 1;
  }
  [[ "$root" == "$(cd "$directory" && pwd -P)" ]] || {
    err "Firstmate path must be its own repository: $directory"; return 1;
  }
  origin=$(git -C "$directory" config --get remote.origin.url) || return 1
  [[ "$origin" == "$FIRSTMATE_SOURCE" ]] || {
    err "Firstmate checkout has an unexpected origin: $origin"; return 1;
  }
  [[ -f "$directory/AGENTS.md" && -f "$directory/bin/fm-bootstrap.sh" ]] || {
    err "Existing Firstmate checkout is incomplete: $directory"; return 1;
  }
}

firstmate_require_version() {
  local tool="$1" minimum="$2" output version actual wanted i
  output=$("$tool" --version 2>&1) || { err "Cannot read $tool version: $output"; return 1; }
  [[ "$output" =~ ([0-9]+)\.([0-9]+)\.([0-9]+) ]] || {
    err "Cannot parse $tool version: $output"; return 1;
  }
  version="${BASH_REMATCH[0]}"
  IFS=. read -r -a actual <<< "$version"
  IFS=. read -r -a wanted <<< "$minimum"
  for i in 0 1 2; do
    (( 10#${actual[$i]} > 10#${wanted[$i]} )) && return 0
    if (( 10#${actual[$i]} < 10#${wanted[$i]} )); then
      err "$tool $version is below Firstmate's minimum $minimum; upgrade it separately and rerun."
      return 1
    fi
  done
  return 0
}

pre_stow() {
  if [[ "${DRY_RUN:-0}" == "1" ]]; then
    log "Skipping Firstmate directory setup during dry run"
    return 0
  fi
  # Prevent Stow from folding .local into this package. Runtime data must not
  # land in the dotfiles checkout through a parent-directory symlink.
  [[ ! -L "$TARGET_DIR/.local" ]] || { err "Refusing a symlinked ~/.local; review its target first."; return 1; }
  mkdir -p "$TARGET_DIR/.local/bin"
}

post_stow() {
  if [[ "${DRY_RUN:-0}" == "1" ]]; then
    log "Skipping Firstmate checkout, dependencies, and defaults during dry run"
    return 0
  fi

  local directory parent resolved_root tool temporary defaults destination
  directory=$(firstmate_directory)
  [[ "$directory" == /* ]] || { err "FIRSTMATE_DIR must be an absolute path"; return 1; }
  firstmate_validate_checkout "$directory" || return 1
  parent=$(dirname "$directory")
  mkdir -p "$parent"
  parent=$(cd "$parent" && pwd -P) || return 1
  resolved_root=$(cd "$DOTFILES_DIR" && pwd -P) || return 1
  case "$parent/$(basename "$directory")/" in
    "$resolved_root/"*) err "Firstmate runtime data must live outside the dotfiles repository"; return 1 ;;
  esac

  for tool in git curl pnpm; do
    command -v "$tool" >/dev/null 2>&1 || { err "$tool is required to install Firstmate"; return 1; }
  done
  for tool in gh-axi chrome-devtools-axi tasks-axi quota-axi; do
    if command -v "$tool" >/dev/null 2>&1; then
      log "$tool is already installed (left unchanged)"
    else
      log "Installing $tool with pnpm"
      pnpm add --global --ignore-scripts "$tool" || return 1
    fi
  done
  firstmate_require_version gh-axi 0.1.29 || return 1
  firstmate_require_version tasks-axi 0.2.6 || return 1
  firstmate_require_version quota-axi 0.1.51 || return 1

  temporary=$(mktemp -d "$parent/.firstmate-install.XXXXXX") || return 1
  # install.sh runs this hook in a subshell, so cleanup cannot affect other hooks.
  trap "$(printf 'rm -rf -- %q' "$temporary")" EXIT
  if command -v no-mistakes >/dev/null 2>&1; then
    log "no-mistakes is already installed (left unchanged)"
  else
    [[ ! -e "$TARGET_DIR/.local/bin/no-mistakes" && ! -L "$TARGET_DIR/.local/bin/no-mistakes" ]] || {
      err "Refusing to overwrite an existing no-mistakes command"; return 1;
    }
    log "Installing no-mistakes without starting or registering its daemon"
    curl --fail --location --silent --show-error --retry 2 "$NO_MISTAKES_INSTALLER" -o "$temporary/no-mistakes-install.sh" || return 1
    firstmate_prepare_no_mistakes_installer "$temporary/no-mistakes-install.sh" "$temporary/no-mistakes-install-only.sh" || return 1
    NO_MISTAKES_INSTALL_DIR="$TARGET_DIR/.no-mistakes/bin" \
      NO_MISTAKES_LINK_DIR="$TARGET_DIR/.local/bin" \
      sh "$temporary/no-mistakes-install-only.sh" || return 1
  fi
  firstmate_require_version no-mistakes 1.46.0 || return 1

  if [[ ! -e "$directory" ]]; then
    log "Installing Firstmate at $directory ($FIRSTMATE_REVISION)"
    mkdir "$temporary/checkout"
    git -c core.hooksPath=/dev/null -C "$temporary/checkout" init -q || return 1
    git -C "$temporary/checkout" remote add origin "$FIRSTMATE_SOURCE" || return 1
    git -C "$temporary/checkout" fetch --depth=1 origin "$FIRSTMATE_REVISION" || return 1
    git -c core.hooksPath=/dev/null -C "$temporary/checkout" checkout -q -b main FETCH_HEAD || return 1
    chmod 700 "$temporary/checkout"
    [[ ! -e "$directory" && ! -L "$directory" ]] || { err "Firstmate destination appeared during installation"; return 1; }
    mv "$temporary/checkout" "$directory" || return 1
  else
    log "Firstmate is already installed (checkout and private state left unchanged)"
  fi

  [[ ! -L "$directory/config" && ! -L "$directory/data" ]] || {
    err "Refusing symlinked Firstmate config or data directories"; return 1;
  }
  mkdir -p "$directory/config" "$directory/data"
  defaults="$PKG_PATH/.config/firstmate"
  for tool in backend crew-harness; do
    destination="$directory/config/$tool"
    [[ ! -L "$destination" ]] || { err "Refusing symlinked Firstmate setting: $destination"; return 1; }
    if [[ ! -e "$destination" ]]; then
      cp "$defaults/$tool" "$destination" || return 1
    elif ! cmp -s "$defaults/$tool" "$destination"; then
      warn "Existing $destination differs from shared defaults (left unchanged)"
    fi
  done
  destination="$directory/data/captain.md"
  [[ ! -L "$destination" ]] || { err "Refusing symlinked captain preferences"; return 1; }
  if [[ ! -e "$destination" ]]; then
    cp "$defaults/captain.md" "$destination" || return 1
  else
    log "Existing captain preferences left unchanged; review ~/.config/firstmate/captain.md for defaults"
  fi

  for tool in gh treehouse; do
    command -v "$tool" >/dev/null 2>&1 || warn "$tool is managed separately by packages/brew/.homebrew/Brewfile; install it before dispatching workers."
  done
  if command -v treehouse >/dev/null 2>&1; then
    firstmate_require_version treehouse 3.0.1 || return 1
  fi
  command -v pi >/dev/null 2>&1 || warn "Pi is managed by the ai package; run ./install.sh ai before launching."
  log "Firstmate ready. Launch firstmate inside Rex, approve Pi project trust, and run gh auth login when GitHub is needed."
}
