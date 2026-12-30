// Kinds of command that can cause lasting damage. Every kind starts blocked.
export const terminalRisks = [
  {
    id: 'delete', label: 'Delete folders and groups of files',
    detail: 'rm -rf, rm *, find -delete, Remove-Item -Recurse, rd /s, rsync --delete',
  },
  {
    id: 'git', label: 'Discard Git work or rewrite history',
    detail: 'git reset --hard, git clean -f, git push --force, git branch -D, git stash clear',
  },
  {
    id: 'admin', label: 'Run as administrator',
    detail: 'sudo, su, doas, runas, Start-Process -Verb RunAs',
  },
  {
    id: 'disk', label: 'Format or overwrite drives',
    detail: 'mkfs, dd of=, fdisk, format, diskpart, Clear-Disk',
  },
  {
    id: 'system', label: 'Shut down or reconfigure the computer',
    detail: 'shutdown, reboot, systemctl stop, reg delete, chmod -R, icacls /t',
  },
  {
    id: 'shell', label: 'Open another shell or run piped scripts',
    detail: 'bash, cmd, powershell, curl … | sh, Invoke-Expression. Commands typed in another shell are not checked.',
  },
] as const

export type TerminalRisk = (typeof terminalRisks)[number]['id']
// "history" also allows a blocked command that the user approved in a chat.
export type TerminalMode = 'default' | 'history'
export interface TerminalSettings { allow: TerminalRisk[]; mode: TerminalMode }
export interface ApprovedCommand { command: string; folder: string; source: 'Claude Code' | 'Codex'; at: number }
export interface TerminalSession { id: string; shell: string }
export type TerminalEvent =
  // The first event repeats recent output for a page that has just connected.
  | { replay: string; fresh: boolean }
  | { output: string }
  | { exit: number; reason?: string }
