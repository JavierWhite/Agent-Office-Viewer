Agent Office for Windows x64

Extract the entire ZIP to a folder you control before starting. Keep all files together.
Open Agent Office.exe. Choose Open desktop for a separate Edge or Chrome window,
or Open in browser to use your default browser. Both use a local server on this computer.
If one view cannot open, use the other button in the same launcher. The address
appears in the launcher. Keep that window available if you want to stop the server.

Choose Try demo to see the sample team without signing in. You can connect
later from Settings. Detect local tools checks supported commands and the
local Ollama catalog. Choose Connect live only on a trusted machine. This
enables access to local coding session metadata and saved office settings.
Real tasks require the relevant coding tools and models or provider accounts.
Read the project permissions before approving a workflow or running commands.

Finish or cancel active work before choosing Stop server. Stopping the server
also ends local helpers it started, including coding tools and project tests.
An interrupted task can leave temporary files. You can also choose Close office
in the app. When every Agent Office tab and window is closed, the server stops
by itself after about 20 seconds. Active tasks finish first, and pending reviews
keep it running. Closing only the launcher does not stop the server.
An active server from another copy can occupy the same local port. Use the
original launcher to stop it after work finishes. If you need both copies,
start the second with a different AGENT_OFFICE_PORT in that session only.
The app never needs a public port.

The portable copy bundles its own Node.js runtime. It still uses your Windows
user profile for local app settings and your browser for display preferences.
No agent models or cloud credentials are bundled. Checking for updates contacts
GitHub only when requested or enabled. Install new releases manually.
