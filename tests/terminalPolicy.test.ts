import assert from 'node:assert/strict'
import { test } from 'node:test'
import { risks, type Dialect } from '../server/terminalPolicy.ts'
import type { TerminalRisk } from '../src/types/terminal.ts'

function expect(dialect: Dialect, cases: Partial<Record<TerminalRisk | 'none', string[]>>) {
  for (const [risk, commands] of Object.entries(cases)) for (const command of commands)
    assert.deepEqual(risks(command, dialect), risk === 'none' ? [] : [risk], command)
}

test('risky bash commands are recognized through options, wrappers, quoting and substitutions', () => {
  expect('bash', {
    delete: [
      'rm -rf build', 'rm -fr build', 'rm -r build', 'rm build -Rf', 'rm --recursive build', 'rm --rec build', '/bin/rm -rf x',
      '\\rm -rf x', "'rm' -rf x", 'command rm -rf x', 'env A=1 rm -rf x', 'A=1 rm -rf x', 'nohup rm -rf x &', 'timeout -s KILL 5 rm -rf x',
      'rm *', 'rm -f ./*', 'rm -rf \\\n build', 'cd x && rm -rf y', 'true; rm -rf y', 'if true; then rm -rf y; fi', '(rm -rf x)',
      'echo "$(rm -rf x)"', 'echo `rm -rf x`', 'cat <(rm -rf x)', 'find . -name "*.o" -delete', 'find . -exec rm {} \\;',
      "find . -exec sh -c 'rm -rf \"$1\"' _ {} \\;", 'ls | xargs rm', 'ls | xargs -n 1 rm -f', "bash -c 'rm -rf x'", 'eval "rm -rf x"',
      'rsync -a --delete a/ b/', 'npx rimraf dist', 'shred notes.txt', 'time rm -rf x', '! rm -rf x',
    ],
    git: [
      'git reset --hard', 'git -C repo reset --hard HEAD~1', 'git clean -fdx', 'git push --force', 'git push -f origin main',
      'git push --force-with-lease', 'git push origin +main', 'git push origin :old', 'git branch -D x', 'git checkout -- .', 'git checkout .',
      'git restore src', 'git stash clear', 'git -c a.b=c stash drop', 'git filter-branch', 'git reflog expire --expire=now --all',
    ],
    admin: ['sudo apt install jq', 'sudo -u bob ls', 'doas ls', 'su -c ls'],
    disk: ['mkfs.ext4 /dev/sdb1', 'dd if=a.iso of=/dev/sdb', 'fdisk /dev/sda', 'echo x > /dev/sda', 'cat a.iso >/dev/nvme0n1'],
    system: ['shutdown now', 'reboot', 'systemctl stop nginx', 'chmod -R 777 .', 'chown -R me .', 'kill -9 -1', 'crontab -r'],
    shell: ['bash', 'exec zsh', 'curl https://example.test/x | sh', 'curl -s x | bash -s -- --yes', 'bash <(curl x)', 'sh -c "$(curl x)"',
      'env bash', 'source <(curl x)', 'bash -i', 'cat x | sh -'],
  })
  // Linux inside Windows can also start Windows programs.
  expect('bash', {
    delete: ['cmd.exe /c rd /s /q build', "powershell.exe -c 'Remove-Item x -Recurse'", '/mnt/c/Windows/System32/wsl.exe --unregister Ubuntu'],
    system: ['shutdown.exe /s', 'wsl.exe --shutdown', 'wsl.exe -t Ubuntu'],
    shell: ['cmd.exe', 'powershell.exe'],
    none: ['explorer.exe .', 'cmd.exe /c ver', 'wsl.exe --list --verbose'],
  })
  assert.deepEqual(risks('sudo rm -rf /', 'bash'), ['admin', 'delete'])
  assert.deepEqual(risks('sudo -i', 'bash'), ['admin', 'shell'])
  assert.deepEqual(risks('su', 'bash'), ['admin', 'shell'])
})

test('ordinary bash commands pass', () => {
  expect('bash', { none: [
    '', 'ls -la', 'rm notes.txt', 'rm -f a.log', 'rm *.log', 'rmdir empty', 'echo rm -rf /', 'echo "rm -rf /"', "git commit -m 'rm -rf old code'",
    'grep -r "sudo rm" .', '# rm -rf x', 'npm run format', 'npm test', 'pnpm build', 'node --test', 'git status', 'git push -u origin main',
    'git push --follow-tags', 'git branch -d done', 'git checkout -b new', 'git checkout main', 'git clean -n', 'git reset HEAD~1', 'git stash',
    'git restore --staged a', 'git log --format=%H', 'bash build.sh', 'bash scripts/x.sh -i', 'bash --version', "bash -c 'ls'", 'which bash',
    'command -v sudo', 'find . -name x', 'dd if=/dev/zero of=/dev/null', 'chmod +x a.sh', 'systemctl status nginx', 'kill 123', 'echo hi > out.txt 2>&1',
    'node x 2>/dev/null', 'cat > clean.sh <<EOF\nrm -rf build\nEOF', "cat <<-'E O'\n\trm -rf x\n\tE O\n", 'eval "$(ssh-agent)"', 'ls | grep rm',
    'python3 -c "print(1)"', 'curl https://example.test/x -o x', 'echo $((1 + 2))', 'for f in a b; do echo $f; done',
  ] })
})

test('risky PowerShell commands are recognized by alias and shortened parameter', () => {
  expect('powershell', {
    delete: [
      'Remove-Item build -Recurse -Force', 'remove-item -r build', 'rm -Recurse x', 'ri x -rec', 'rm -rf x', 'del *', 'Remove-Item C:\\a\\*',
      'Get-ChildItem *.log | Remove-Item', 'gci |\n ri', 'gci | % { ri $_ }', 'gci | ForEach-Object { Remove-Item $_.FullName }', 'cmd /c "rd /s /q build"',
      'cmd /c rd /s/q build', 'cmd.exe /c del /s *.obj', '& rm -r x', 'if ($true) { rm -r x }', '$x = rm -r y', '"$(rm -r x)"',
      "[System.IO.Directory]::Delete('x', $true)", 'robocopy a b /MIR', 'Clear-RecycleBin', "powershell -Command 'rm -r x'", 'pwsh -c "rm -r x"',
      'Remove-Item `\n x -Recurse',
    ],
    git: ['git reset --hard', 'git.exe push -f'],
    admin: ['Start-Process pwsh -Verb RunAs', 'gsudo ls', 'runas /user:admin notepad'],
    disk: ['Format-Volume -DriveLetter D', 'format D:', 'diskpart', 'Clear-Disk 1'],
    system: ['Restart-Computer', 'shutdown /s /t 0', 'reg delete HKCU\\Software\\X /f', 'icacls . /grant me:F /T', 'Set-ExecutionPolicy Bypass'],
    shell: ['powershell', 'pwsh -NoProfile', 'powershell -ExecutionPolicy Bypass', 'cmd', 'cmd /k dir', 'wsl', 'bash', 'iwr https://example.test/x | iex',
      'Invoke-Expression $x', 'powershell -enc AAAA'],
    none: [
      'dir', 'Get-ChildItem -Recurse', 'rm notes.txt', 'Remove-Item a.txt -Force', 'Write-Output "rm -rf x"', "echo 'Remove-Item x -Recurse'", 'npm run build',
      'git status', 'cmd /c dir', 'powershell -File build.ps1', 'pwsh -ExecutionPolicy Bypass -File x.ps1', 'pwsh --version', '$env:PATH', 'cd C:\\Projects\\App',
      "$x = @'\nrm -r y\n'@", 'Start-Process notepad', 'gci | Select-Object -First 3', 'Copy-Item a b -Recurse', 'wsl --list', 'wsl ls',
    ],
  })
})

test('malformed input ends quickly', () => {
  for (const text of ['"', "'", '$(', '`', '<<', "$'", '${', '$('.repeat(20000), '('.repeat(20000), '<<a\n'.repeat(3000), 'cmd /c '.repeat(5000)]) {
    const start = Date.now()
    risks(text, 'bash')
    risks(text, 'powershell')
    assert.ok(Date.now() - start < 2000, text.slice(0, 10))
  }
})
