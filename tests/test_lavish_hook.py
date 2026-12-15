"""Focused Lavish hook tests without network access or machine changes."""
import pathlib
import subprocess
import unittest

HOOK = pathlib.Path(__file__).resolve().parents[1] / "hooks" / "lavish.sh"


class LavishHookTests(unittest.TestCase):
    def run_hook(self, body):
        return subprocess.run(
            ["bash", "-c", 'set -euo pipefail; source "$1"; '
             'log() { :; }; err() { echo "$1" >&2; }; ' + body,
             "test", str(HOOK)], capture_output=True, text=True,
        )

    def test_dry_run_has_no_command_calls(self):
        result = self.run_hook(
            'lavish-axi() { exit 90; }; pnpm() { exit 91; }; '
            'DRY_RUN=1; post_stow'
        )
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_compatible_versions_are_preserved(self):
        for version in ("0.1.77", "0.1.100", "0.2.0", "1.0.0"):
            with self.subTest(version=version):
                result = self.run_hook(
                    f'lavish-axi() {{ echo {version}; }}; '
                    'pnpm() { exit 91; }; post_stow'
                )
                self.assertEqual(result.returncode, 0, result.stderr)

    def test_missing_old_and_invalid_versions_install(self):
        for response in ("return 127", "echo 0.1.76", "echo 0.0.100", "echo unknown"):
            with self.subTest(response=response):
                result = self.run_hook(
                    f'lavish-axi() {{ {response}; }}; '
                    'pnpm() { printf "%s\\n" "$*"; '
                    'lavish-axi() { echo 0.1.100; }; }; post_stow'
                )
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(result.stdout.strip(),
                                 "add --global --ignore-scripts lavish-axi@0.1.100")

    def test_install_failure_propagates(self):
        result = self.run_hook(
            'lavish-axi() { return 127; }; pnpm() { return 42; }; post_stow'
        )
        self.assertNotEqual(result.returncode, 0)

    def test_shadowed_version_fails_validation(self):
        result = self.run_hook(
            'lavish-axi() { echo 0.1.76; }; pnpm() { :; }; post_stow'
        )
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("shadowing command", result.stderr)

    def test_missing_pnpm_fails_with_actionable_message(self):
        result = self.run_hook(
            'lavish-axi() { return 127; }; '
            'command() { return 1; }; post_stow'
        )
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("pnpm is required", result.stderr)


if __name__ == "__main__":
    unittest.main()
