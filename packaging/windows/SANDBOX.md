# Windows release verification

Use a fresh, offline Windows Sandbox for each installed or portable run. If Sandbox is absent, record the run as **queued**. Do not substitute the host desktop, WSL, a Docker Linux container or another person's machine. A Windows profile with temporary folders cannot validate Explorer integration.

## Prepare the input

Keep release preparation separate from guest testing. On an authorized preparation machine, supply a trusted release manifest and an unused path outside the source checkout. Do not run the packaging pipeline to prepare a guest from an existing release.

    ./packaging/windows/PrepareSandbox.ps1 -ReleaseDirectory $artifacts -Output $kit -Version $version

The script stages only the matching Windows Setup EXE, portable ZIP and Windows-only checksum manifest. It checks file digests before and after copying. Digests establish equality with a reviewed manifest. Verify the source of that manifest separately. A failed preparation may leave an incomplete temporary folder. Never map it or add it to a release.

When an independently reviewed SHA-256 for SHA256SUMS.txt is available, pass it as `-ExpectedManifestSha256`. The pin applies to the exact input bytes, including line endings. The staged manifest has Windows entries only and may have a different digest. Compare the individual package hashes with the original approved values inside the guest. A matching checksum from the same untrusted folder cannot establish publisher identity.

Inspect the generated Offline.wsb. It should have exactly one read-only mapping to C:\Release and no startup command, networking, shared clipboard, microphone, camera, printer or virtual GPU. Keep the generated configuration private because it includes a local path. Confirm that the mapped folder still has just the three reviewed files immediately before opening. Do not use a checkout, home directory, writable results mapping or build staging tree. Do not disable Windows protections.

## Run inside the guest

Copy the three files to a new folder in guest storage. Compare both SHA-256 values with the approved digests before opening a program. Record the Windows build, architecture, browser, edition, version and results without account names, full paths, network identifiers or logs. Use only fictional Demo data. Stop and record a blocker if a security prompt, missing browser or guest policy prevents the check.

1. **Portable** — extract the ZIP in full to a path with spaces. Open the launcher. Test Desktop and Web separately and confirm the expected local UI opens. Confirm no Installed Apps entry or shell shortcut was created. Stop the server with its own launcher and close the guest.
2. **Installed** — start a fresh guest. Run Setup with the optional shortcut enabled. Verify Installed Apps, Start menu and desktop links, target and working directory. Open both links. Try both launch modes. Reopen the launcher and ensure it reuses only its own instance. Verify an unrelated process occupying the port is left alone and an existing install cannot be overwritten.
3. **Remove** — use the app's Stop control and close the launcher and clients. Uninstall via Installed Apps. Check the installed components and owned shortcuts are gone. Reinstall on this clean guest without the desktop link. Verify Start works and Desktop stays absent.
4. **Preservation** — use another fresh guest with a pre-existing desktop shortcut and opt out of desktop integration. Edit the created Start link after install. Place an unrelated file in the install folder. Check that all three survive uninstall and the registration is gone. A nonempty folder must not be silently overwritten by reinstall.
5. **Layout** — from Settings → Building add one left and two right columns, then a Dev reservation. Verify CEO, break room, basement and elevator stay aligned. Inspect every outer room after zoom, pan, reset and resize. Confirm a width reset retains the team reservation and a full reset returns to the original count. Check phone, tablet and desktop sizes.
6. **Evidence** — record each outcome before closing the disposable guest. Mark unobserved cases pending. Repeat on the exact signed artifacts after any binary change. A signed-file build requires separate authorization and a verified publisher.

## Separate source regression

Use a separate Windows Sandbox provisioned with the reviewed public sources, PowerShell 7 and the required offline tools. A basic package-only guest needs none of these. Keep the source tree layout intact so `scripts/qa/windows.ps1` can load `packaging/windows/ReleaseInputs.ps1`. Supply guest-local absolute paths to the matching Setup and Portable files beside SHA256SUMS.txt, plus an unused work folder under a separate existing parent. The same optional manifest pin is available. Run the guest checks only after verifying the source of the input manifest. The harness verifies both digests before extracting its own copies.

The automated run exercises synthetic integration and headless browser paths. Record its results separately from the manual Explorer, Installed Apps and default-browser checks. If any prerequisite is missing, leave the affected rows queued.

## Release signing

Unsigned QA packages are for local evaluation. Signing requires separate approval and a publisher identity. Keep signing keys and credentials out of the checkout and test guests. On an authorized release system the packaging scripts accept `-Signer` and `-ExpectedPublisher` together. The signer should use SHA-256 and an RFC 3161 timestamp. The build checks for a valid Authenticode signature, the exact expected certificate subject and a timestamp certificate on the launcher, remover and installer. Preserve the bundled runtime's OpenJS signature. Signing changes the output bytes. Review a fresh manifest and repeat the guest checks on the exact final packages.
