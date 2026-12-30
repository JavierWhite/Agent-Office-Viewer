# Agent Office

A local React dashboard for observing sessions and managing a team at a pixel office. The demo has 25 fictional residents across six departments. Live mode reads local Codex, Claude Code, Claude Desktop, OpenCode and custom snapshot metadata. Harness, model and deployment are separate fields.

![Agent Office in demo mode with the six departments, team filters and agent roster](docs/screenshots/office.png)

**Watch the office.** Filter by team, harness or model, then select a desk or name to inspect the agent. The screenshots use fictional demo data with the clock set to UTC.

## Quick start

Choose a package under **Releases** on GitHub. Verify it against the published SHA256SUMS.txt before opening it. The release packages include Node.js. No developer tools or AI accounts are required for the demo.

| Platform | Package | How to start |
| --- | --- | --- |
| Windows x64 | Setup.exe | Install for your account. Start Agent Office from the Start menu or desktop shortcut. |
| Windows x64 | Portable.zip | Extract the whole ZIP to a folder you control. Open **Agent Office.exe**. |
| Ubuntu x64 or WSL2 | ubuntu-x64.tar.gz | Extract the archive, open the Agent-Office directory in a terminal and run `./Agent-Office.sh`. Visit the local address it prints. |

On Windows, **Desktop** opens a dedicated Edge or Chrome app window. **Web** uses your default browser. Both use a loopback server. The Windows launchers are unsigned, so Windows may display an unknown-publisher warning. The installer requires the previous version to be uninstalled first. The portable build stores some preferences in your Windows and browser profiles.

**Try demo** starts offline. **Connect live** enables local session access. **Detect local tools** checks the executable search path and a local Ollama catalog on request. Install and configure your own tools separately for real tasks. Updates are optional. An update check contacts GitHub for release information and never installs software.

![First launch with Demo, Live and local tool detection, both preference checkboxes off](docs/screenshots/welcome.png)

## Explore the dashboard

**Agent details** shows the selected agent's role, harness, software and deployment. For example, choosing Dev highlights that team and lets you open Forge's profile. Use Escape to return to the roster.

![Forge's profile next to the highlighted Dev department](docs/screenshots/profile.png)

**Settings** lets you revisit setup, choose the clock's time zone, change dashboard navigation and manage updates. Connect live to change session privacy options.

![Settings showing Session and privacy, launch preferences and optional update checks](docs/screenshots/settings.png)

When finished, choose **Close office** in the header, or close every Agent Office tab and window. The browser asks before a tab closes. About 20 seconds after the last one closes, the server stops by itself. Active tasks finish first, and pending reviews keep it running. You can also stop it from the Windows launcher or press Ctrl+C on Ubuntu. For Ubuntu under WSL2 the server sees Linux sessions. Enter a Linux project path manually. If Windows localhost forwarding is unavailable, open the address from Ubuntu. Never expose the server on your network.

## Run from source

Review the source before installing dependencies. The privacy scanner uses only Node.js 24.

    node scripts/audit.mjs

Use a trusted source tree and pnpm. Package manager commands can automatically install dependencies and contact the registry. Run these commands only when you intend to download packages.

    pnpm install --frozen-lockfile
    pnpm build
    node server/start.ts

Open [Agent Office](http://127.0.0.1:5180/) on the same machine. Stop the server with Ctrl+C. Set AGENT_OFFICE_PORT before startup to choose a different port. For development run `pnpm dev`. The source checkout's Windows developer launcher needs PowerShell 7 and Edge or Chrome.

    pwsh -NoProfile -File ./server/desktop.ps1 -DryRun
    pwsh -NoProfile -File ./server/desktop.ps1
    pwsh -NoProfile -File ./server/desktop.ps1 -Portrait nova -Outfit team

The server stops about 20 seconds after its last window closes, once active work is done. If a browser crash leaves it running, use `pwsh -File ./server/office.ps1 -Stop` to stop a background server started from this checkout.

## Choose your data

Startup choices control local task history, metrics, system sampling and smaller lead models. When enabled, smaller lead models allow automatic text swarm leads to answer blockers directly via local Ollama with Gemma. The event and usage records distinguish this from a Claude Code fallback. Pinned models, customized profiles and project advice keep their configured route. Saving history, carrying over metrics and sampling system use are opt-in. Settings lets you revisit those choices and reorder or hide dashboard links. Session-only proposals expire with the session. Check the setup preview and approve the selected workflow before attaching a project. Existing instruction files stay in place.

In text swarms, set separate word limits for assignments, specialist responses and the final answer. Unsatisfied limits block submissions. Checklist checks and explicitly distinct contributions are compared for repeated wording. This is a text check and cannot detect every paraphrase.

First launch asks you to choose Demo or Live. Remembering a choice is optional. You can choose active sources in Settings, filter the roster, inspect an agent and use Escape to close details. The desktop window and browser use the same origin and server when opened at the same address. Stored preferences depend on the browser profile.

A fresh Demo session does not initialize the live backend. Once a client connects live, the backend stays active until stopped. Switching views does not end other sessions or cancel work. Source filters apply to the activity feed. Live usage reports may read totals across all supported tools. Use a trusted single-user machine. Loopback and same-origin checks do not authenticate individual local users. Do not share or tunnel the server. Native source overrides are CODEX_HOME, CLAUDE_CONFIG_DIR, CLAUDE_DESKTOP_DIR, OPENCODE_DB and AGENT_OFFICE_DIR. Recent session counts can be partial. The source panel discloses limits.

### Clear finished agents

In Live mode, **Clear finished & unused** above the agent list hides completed and inactive sessions and moves idle specialists to reserve. Review the list first, and use Undo straight afterwards if needed. A hidden session returns when it becomes active again. Logs and usage totals are never deleted.

### Desktop apps

The desktop apps are read from their own local session logs. No sign-in or setup is needed.

| Work | Shown as |
| --- | --- |
| Codex tasks in the ChatGPT or Codex desktop app, including archived ones | Codex, marked **Desktop app** |
| The Code tab in Claude Desktop | Claude Code, marked **Desktop app** |
| Cowork and other sessions Claude Desktop stores on this computer | Claude Desktop |

Ordinary chats on chatgpt.com and claude.ai, and tasks that run in the cloud, keep their usage on the provider's servers and are not counted. On Windows, a Codex agent set to run inside WSL writes to the Linux home folder. Point CODEX_HOME at that folder to include it. If you changed the session feeds before, turn on **Claude Desktop** under Integrations. These log formats are not documented by the vendors and can change.

Management and chat are optional. Atlas can call installed Codex, Claude Code and OpenCode tools. Hosted requests may send task content using your own sign-in. Local inference requires a running Ollama installation and the configured local model. Review the chosen route, permissions and project before submitting work. Project tests and builds can execute code under your account. Use trusted projects only.

## Project terminal

Human review > Project > Terminal opens a real shell in the selected folder: bash on Ubuntu and, on Windows, bash in your default Linux distribution (WSL). Windows drives are under `/mnt`, so `C:\Projects` is `/mnt/c/Projects`. If Windows has no Linux distribution, the terminal opens PowerShell instead. Run `wsl --install` once to add Ubuntu. The terminal runs under your account, loads your profile and keeps running while you use other pages. It closes with the office.

Commands that can cause lasting damage are blocked until you turn them on in **Settings > Terminal**. The groups are deleting folders and groups of files (such as `rm -rf`), discarding Git work, running as administrator, formatting drives, reconfiguring the computer and opening another shell. The office checks each command you type before the shell runs it. This prevents accidents and is not a security barrier. Scripts, programs and shell functions you start are not checked.

**Rules** in the same place chooses between the default rules and **Auto-allow commands I approved in chats**. The second option also runs a blocked command when you approved exactly that command, in the same folder, in a Claude Code or Codex chat on this computer in the last 90 days. On Windows, a chat in `C:\Projects` matches `/mnt/c/Projects` in the Linux terminal. Settings lists every command it found. It counts a command only if the chat was set to ask you and the command then succeeded. Chats in automatic, accept-edits or bypass modes, Cowork sessions and commands sent to a reviewing agent do not count. Commands with variables, wildcards or pipes, and commands that open another shell, always follow the default rules. The chat logs do not record the approval click, so a command that your own allow rules, hooks or sandbox settings let through also counts.

## Public pixel edition

Canvas sprites supply both the office and profile images. The character production registry starts empty. This copy omits production artwork, generated portraits, review plates, private generation tooling, 3D fitting-room pilots, music and custom fonts. The original dependency lock is preserved.

For a private installation only, place your own sanitized square PNGs under `src/private-portraits/` using the lowercase fictional resident ID as the filename, then rebuild. Images are optional. They will be served locally and bundled in that build. Do this in a separate personal working copy and never share its build. The privacy check rejects private images.

## Verification and release

    pnpm test
    pnpm lint
    pnpm build
    node scripts/audit.mjs
    node scripts/audit.mjs --build

The test suite uses synthetic data, temporary Git repositories and loopback services. Tests for excluded production assets are outside this edition. Keep the API on loopback. Never expose a development or management server to the internet. Do not commit settings, history, project data, credentials, personal assets or generated output. Keep the local application data directory private.

The source check scans the working files and also inspects the Git index and reachable history when the project has its own repository. The build check independently inspects dist. Treat any failure or incomplete check as a publication hold. Manually inspect the complete diff and repository metadata before sharing. Automated checks cannot certify the absence of secrets.

See the [local release and offline Sandbox guide](packaging/README.md) for building packages, QA and the branch policy.

## Contributors and license

AI coding contributors include **OpenAI Codex** and **Anthropic Claude Code**. See [contributors](CONTRIBUTORS.md) for attribution.

The public edition uses the repository's [MIT license](LICENSE). Third-party dependencies retain their own licenses. The private edition's models, portraits, music and other media are excluded.
