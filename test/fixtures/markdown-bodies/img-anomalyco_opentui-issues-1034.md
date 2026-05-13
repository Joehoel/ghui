 ## Description

  Running a packaged OpenTUI-based CLI in Warp (macOS, zsh) causes terminal control/query responses to leak into stdin and appear as
  normal input.

  I see lines like:

  - `zsh: command not found: 924t`
  - `10;rgb:ffff/ffff/ffff`
  - `11;rgb:0000/0000/0000`

  This makes the TUI unusable.

  ## Versions

  - `@opentui/core`: `0.1.103`
  - Bun: `1.3.13`
  - OS: macOS (Apple Silicon)
  - Shell: zsh
  - Terminal: Warp

  ## Steps to reproduce

  1. Build/package any OpenTUI-based CLI app.
  2. Run packaged launcher in Warp:
     ```bash
     ./<binary-name>

  3. Observe terminal output and shell behavior.

  ## Expected behavior

  OpenTUI should consume terminal query responses internally and keep stdin clean for user input. No terminal query response text
  should appear in the prompt or execute as commands.

  ## Actual behavior

  Terminal query response fragments appear in output and/or get interpreted as shell input (924t, 10;rgb..., 11;rgb...), breaking
  interaction.

  ## Additional notes

  - Non-interactive commands (e.g. --help, --version) work.
  - Interactive mode is where failure occurs.
  - Symptom resembles OSC/CSI response leakage (terminal probe replies leaking to input stream).
  - Also, i did tested same in native iterm facing same issues

  ## Screenshot / logs

<img width="275" height="131" alt="Image" src="https://github.com/user-attachments/assets/3507b2fb-8d62-4a24-9ed6-291ad6b58cf6" />