# Lavish CLI

Install only this package with `./install.sh lavish`. Preview with
`./install.sh -n lavish`. Node.js 22 or newer and pnpm must already be available,
and pnpm's global bin directory must be on `PATH`.

This hook-only package stows no settings. Its hook installs `lavish-axi` at a
reviewed version when the command is absent, fails its version check, or is below
Firstmate's minimum of 0.1.77. Compatible installations are left unchanged.
Installation disables package lifecycle scripts and does not start a server,
open a browser, or modify running sessions. Binaries, credentials, and runtime
state remain outside the dotfiles repository.

Verify with `command -v lavish-axi` and `lavish-axi --version`. With Firstmate
installed, run `~/firstmate/bin/fm-bootstrap.sh lavish-compatible`.
If verification fails after installation, check for an older command earlier in
`PATH`. Run `lavish-axi --help` for CLI operation.

Pi and Firstmate use the CLI directly. Lavish's optional SessionStart hooks target
other agent clients and are not enabled by this package. For those clients, review
`lavish-axi setup --help` before explicitly opting in with
`lavish-axi setup hooks`. Restart the affected agent session afterward. No restart
of current Pi sessions is required for CLI availability.

For maintenance, review a new release and update `LAVISH_VERSION` in
`hooks/lavish.sh`, then run the focused hook tests and the installer dry run.
Changing the pin does not upgrade an already compatible command. To explicitly
upgrade one, use `pnpm add --global --ignore-scripts lavish-axi@<reviewed-version>`
and repeat verification. Unstowing does not uninstall the global CLI or delete
runtime state.
