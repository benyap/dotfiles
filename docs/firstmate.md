# Firstmate

The dotfiles provide a global `firstmate` command for managing agent tasks
across projects. Its shared home is `~/firstmate`. Set `FIRSTMATE_DIR` to an
absolute path to use a different home. `XDG_DATA_HOME` does not change this path.

## Get started

After installing the dotfiles, open your configured terminal and run:

```sh
firstmate
```

Review and approve any project trust prompt. Follow the agent's instructions
if authentication or additional setup is needed.

To add a project, launch Firstmate from that project's directory:

```sh
firstmate "Register $PWD. Keep work local and ask before publishing or merging."
```

The shell expands `$PWD` before Firstmate changes directories. No project is
registered automatically during installation. Use absolute paths when naming
other projects or files.

Ask for a small task first, preferably in a disposable project. Confirm that a
worker starts, its result returns to the main conversation, and cleanup
completes. A successful installation is not a live worker test.

## Install or reapply

Run these commands from the dotfiles repository:

```sh
./install.sh -n                # Preview changes
./install.sh                  # Apply the dotfiles
```

To reapply only the Firstmate package after prerequisites are available:

```sh
./install.sh firstmate
```

Firstmate installation adds software without launching agents or starting
services. Required services can start on demand when a task needs them.
Reinstalling preserves existing settings, private data, checkout changes, and
service state.

Dependency ownership and installation settings are defined in the
[package](../packages/firstmate/), [installation hook](../hooks/firstmate.sh),
and shared prerequisite packages. Consult those files rather than maintaining
a separate configuration list here.

## Services

The no-mistakes daemon runs validation pipelines. Installation makes the tool
available without starting its daemon or registering automatic startup.
Firstmate can start it when a task requires that pipeline.

Inspect or start it explicitly:

```sh
no-mistakes daemon status
no-mistakes daemon start
```

An on-demand start may register a managed service. To remove automatic startup
while keeping the tool and its data:

```sh
no-mistakes daemon uninstall
```

Reapplying the dotfiles does not stop an existing service or start a stopped
one.

## Maintenance

Ask Firstmate to update itself when needed. Reapplying the dotfiles does not
update an existing Firstmate checkout.

For launcher help and offline package tests:

```sh
firstmate --help
ruby tests/test_firstmate_hook.rb
```

The tests do not make model calls or launch a live fleet.

To remove the package links without deleting installed software or private
state:

```sh
./install.sh -D firstmate
```

Unstowing does not change running services.

For Firstmate's own workflows and runtime requirements, see the
[upstream documentation](https://github.com/kunchenguid/firstmate#documentation).
