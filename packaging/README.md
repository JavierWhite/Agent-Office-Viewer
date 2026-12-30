# Local release procedure

Use a dedicated checkout of the public edition. Keep build outputs, user settings and test profiles outside the checkout. Review the diff, validate the version in package.json, then run the test, lint, build and privacy commands from the main README on a trusted development machine.

## Build

Supply the official Node.js 24.24.0 Windows x64 ZIP and Linux x64 tar.xz from [Node.js distributions](https://nodejs.org/dist/v24.24.0/). Check the published checksums. Both scripts pin the archive digest. Windows also checks the OpenJS executable signature. The scripts do not install dependencies or fetch releases. Include the npm package notices, runtime license and MIT license in each package. Each package also contains the pinned native terminal module for its platform. After updating it, review the new files and their digests in scripts/package-files.mjs.

Windows x64 builds require PowerShell 7 and the .NET Framework 4.8 compiler. Use a new output folder.

    ./packaging/windows/Package.ps1 -RuntimeArchive $archive -Output $out
    ./scripts/qa/windows.ps1 -Installer $installer -Archive $portable -Work $freshTestDirectory

Pass the generated Setup EXE and Portable ZIP to the QA script. Use a new absolute test path. It tests the embedded payload, isolated install and uninstall, loopback server ownership and Edge headless browser and app mode. It skips Windows integration. Review the desktop, tablet and phone captures locally.

From Ubuntu x64 with Bash, tar, xz and Node available, use absolute paths.

    bash packaging/ubuntu/Package.sh "$archive" "$out"
    mkdir -p "$work/home" "$work/tmp"
    tar -xzf "$out"/Agent-Office-*-ubuntu-x64.tar.gz -C "$work"
    check="$PWD/scripts/qa/ubuntu.mjs"
    cd "$work/Agent-Office"
    env -i HOME="$work/home" TMPDIR="$work/tmp" PATH=/usr/bin:/bin ./runtime/node "$check"

Review the three artifacts and their SHA-256 digests together. Test the exact release bytes with empty profiles. Check source privacy again after staging and after committing. Confirm screenshots show only fictional data and contain no personal information or embedded metadata. Publish only the reviewed release files and a combined SHA256SUMS.txt. Never upload a staging directory, test folder, runtime archive or logs.

## Clean Windows check

On a supported local Windows Pro, Enterprise or Education machine with virtualization enabled, enable Windows Sandbox in Windows Features and restart if prompted. Windows Home requires a different local test machine or a licensed local Windows VM. See [Microsoft's requirements](https://learn.microsoft.com/en-us/windows/security/application-security/application-isolation/windows-sandbox/) and [configuration reference](https://learn.microsoft.com/en-us/windows/security/application-security/application-isolation/windows-sandbox/windows-sandbox-configure-using-wsb-file).

Create a fresh folder named `C:\AgentOfficeQA` containing only the reviewed Windows release files and checksums. Open [Offline.wsb](windows/Offline.wsb). The template disables networking, clipboard, camera, microphone and printer sharing. It maps only that folder read-only to `C:\Release`. Copy the packages inside the disposable guest before running them. Keep the project, credentials and home folders out of the mapping.

1. Verify hashes. On a fresh instance, extract the ZIP, open Agent Office.exe and enter Demo. Test Web and Desktop, filtering, keyboard navigation, Settings and shutdown.
2. In a new sandbox, run Setup as a regular user. Test Start menu and optional desktop shortcuts, both viewing modes and reopening. Confirm an existing installation is protected.
3. Stop Agent Office, uninstall through Installed apps and verify shortcuts are gone and unrelated files remain. Record guest OS, browser, results and defects before closing. Closing destroys guest changes.
4. Repeat on the exact release candidate after changes. A clean profile test alone leaves shell integration unverified.

## Branches

Keep shared changes on main. Use develop for integration, short-lived feature branches such as feature/plug-and-play for working changes, release/1.0 for maintenance and tags such as v1.0.0 for immutable builds. Use platform/windows and platform/ubuntu for platform testing. Merge fixes back to the shared code promptly. Keep local QA evidence off GitHub.
