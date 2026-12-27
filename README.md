# Agent Office

A local React dashboard for observing sessions and managing a team at a pixel office. The demo has 25 fictional residents across six departments. Live mode reads local Codex, Claude Code, OpenCode and custom snapshot metadata. Harness, model and deployment are separate fields.

## Run locally

Review the source before installing dependencies. The privacy scanner uses only Node.js 24.

    node scripts/audit.mjs

Use a trusted source tree and pnpm. Package manager commands can automatically install dependencies and contact the registry. Run these commands only when you intend to download packages.

    pnpm install --frozen-lockfile
    pnpm build
    node server/start.ts

Open [Agent Office](http://127.0.0.1:5180/) on the same machine. Stop the server with Ctrl+C. Set AGENT_OFFICE_PORT before startup to choose a different port. For development run `pnpm dev`. The Windows launcher needs PowerShell 7 and Edge or Chrome.

    pwsh -NoProfile -File ./server/desktop.ps1 -DryRun
    pwsh -NoProfile -File ./server/desktop.ps1
    pwsh -NoProfile -File ./server/desktop.ps1 -Portrait nova -Outfit team

Closing an app window leaves the server running. After finishing active work, use `pwsh -File ./server/office.ps1 -Stop` to stop a background server started from this checkout.

## Choose your data

Startup choices control local task history, metrics, system sampling and smaller lead models. When enabled, smaller lead models allow automatic text swarm leads to answer blockers directly via local Ollama with Gemma. The event and usage records distinguish this from a Claude Code fallback. Pinned models, customized profiles and project advice keep their configured route. Saving history, carrying over metrics and sampling system use are opt-in. Settings lets you revisit those choices and reorder or hide dashboard links. Session-only proposals expire with the session. Check the setup preview and approve the selected workflow before attaching a project. Existing instruction files stay in place.

In text swarms, set separate word limits for assignments, specialist responses and the final answer. Unsatisfied limits block submissions. Checklist checks and explicitly distinct contributions are compared for repeated wording. This is a text check and cannot detect every paraphrase.

Choose Demo or Live in Data sources. Live is the default. You can choose active sources in Settings, filter the roster, inspect an agent and use Escape to close details. The desktop window and browser use the same origin and server when opened at the same address. Stored preferences depend on the browser profile.

The local server checks session metadata in the background, even when Demo is selected. To try Demo without accessing your session data, use a dedicated account or a static preview of an isolated build without the local API. Native source overrides are CODEX_HOME, CLAUDE_CONFIG_DIR, OPENCODE_DB and AGENT_OFFICE_DIR. Recent session counts can be partial. The source panel discloses limits.

Management and chat are optional. Atlas can call installed Codex, Claude Code and OpenCode tools. Hosted requests may send task content using your own sign-in. Local inference requires a running Ollama installation and the configured local model. Review the chosen route, permissions and project before submitting work. Project tests and builds can execute code under your account. Use trusted projects only.

## Source-only edition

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

The source-only edition uses the repository's [MIT license](LICENSE). Third-party dependencies retain their own licenses. The private edition's models, portraits, music and other media are excluded.
