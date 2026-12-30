// Startup scripts that make each shell ask the office before it runs a typed
// command. Both load the user's own profile first. If the office does not
// answer, the command does not run.

// Bash runs the DEBUG trap before each simple command, after aliases and
// history are expanded. With extdebug, a failing trap skips that command.
// Commands inside functions and sourced scripts are left alone.
export const bashHook = String.raw`
command rm -f -- "$AGENT_OFFICE_HOOK"
__office_guard_address=$AGENT_OFFICE_GUARD
__office_relay=$AGENT_OFFICE_RELAY
unset AGENT_OFFICE_HOOK AGENT_OFFICE_GUARD AGENT_OFFICE_RELAY
[ -f ~/.bashrc ] && . ~/.bashrc

__office_ask() {
  local reply= port=\${__office_guard_address% *} key=\${__office_guard_address#* }
  { { printf '%s\0%s\0%s\0' "$key" "$1" "$PWD" >&9; IFS= read -r -d '' -t 5 reply <&9; } 9<>"/dev/tcp/127.0.0.1/$port"; } 2>/dev/null ||
    # Linux inside Windows may not reach the office directly. Its Node.js can.
    { [[ -n $__office_relay ]] && IFS= read -r -d '' -t 10 reply < <(printf '%s\0%s\0%s\0' "$key" "$1" "$PWD" |
      "$__office_relay" -e "s=require('net').connect(+process.argv[1],'127.0.0.1');process.stdin.pipe(s,{end:false});s.pipe(process.stdout)" "$port" 2>/dev/null); } ||
    reply='Blocked by Agent Office. The command check did not answer.'
  __office_reply=$reply
  [[ -z $reply ]]
}
__office_check() {
  # Only commands typed at the prompt: not completions, functions or scripts.
  [[ \${#FUNCNAME[@]} -gt 1 || -n \${COMP_LINE-} || $1 == __office_* ]] && return 0
  if ((BASH_VERSINFO[0] >= 4)); then
    [[ -n \${__office_seen[x$PWD:$1]-} ]] && return 0
  fi
  if __office_ask "$1"; then
    ((BASH_VERSINFO[0] >= 4)) && __office_seen[x$PWD:$1]=1
    return 0
  fi
  printf '\033[33m%s\033[0m\n' "$__office_reply" >&2
  return 1
}
# Prompt tools may replace the trap, so restore it before every prompt and
# keep running theirs.
__office_prompt() {
  local status=$? current
  ((BASH_VERSINFO[0] >= 4)) && __office_seen=()
  current=$(trap -p DEBUG)
  if [[ $current != *__office_check* ]]; then
    __office_previous=
    if [[ -n $current ]]; then
      eval "set -- $current"
      __office_previous=$3
    fi
  fi
  shopt -s extdebug
  # Leave $_ as the last command set it.
  trap '__office_last=$_; if __office_check "$BASH_COMMAND"; then eval "$__office_previous"; : "$__office_last"; else ! : "$__office_last"; fi' DEBUG
  return $status
}
((BASH_VERSINFO[0] >= 4)) && declare -A __office_seen=()
__office_previous=
if [[ $(declare -p PROMPT_COMMAND 2>/dev/null) == 'declare -a'* ]]; then
  PROMPT_COMMAND+=(__office_prompt)
else
  PROMPT_COMMAND="\${PROMPT_COMMAND:+$PROMPT_COMMAND
}__office_prompt"
fi
__office_ask ''
`.replaceAll('\\$', '$')

// PowerShell calls PSConsoleHostReadLine for each line typed at the prompt.
export const powershellHook = String.raw`
[IO.File]::Delete($env:AGENT_OFFICE_HOOK)
$global:__office = @{ Address = $env:AGENT_OFFICE_GUARD.Split(' '); Read = $null }
Remove-Item Env:AGENT_OFFICE_HOOK, Env:AGENT_OFFICE_GUARD
if (Get-Module PSReadLine -ErrorAction Ignore) {
  $global:__office.Read = (Get-Command PSConsoleHostReadLine -ErrorAction Ignore).ScriptBlock
}
function global:__office_ask([string]$Command) {
  $client = $null
  try {
    $client = [Net.Sockets.TcpClient]::new('127.0.0.1', [int]$global:__office.Address[0])
    $client.ReceiveTimeout = 5000
    $stream = $client.GetStream()
    $zero = [string][char]0
    $folder = if ($PWD.Provider.Name -eq 'FileSystem') { $PWD.ProviderPath } else { '' }
    $bytes = [Text.Encoding]::UTF8.GetBytes($global:__office.Address[1] + $zero + $Command.Replace($zero, '') + $zero + $folder + $zero)
    $stream.Write($bytes, 0, $bytes.Length)
    $answer = [IO.StreamReader]::new($stream, [Text.Encoding]::UTF8).ReadToEnd()
    if (!$answer.EndsWith($zero)) { throw 'Incomplete answer.' }
    return $answer.TrimEnd([char]0)
  } catch { return 'Blocked by Agent Office. The command check did not answer.' }
  finally { if ($client) { $client.Dispose() } }
}
function global:PSConsoleHostReadLine {
  if ($global:__office.Read) { $line = & $global:__office.Read } else { $line = [Console]::ReadLine() }
  if ([string]::IsNullOrWhiteSpace($line)) { return $line }
  $reason = __office_ask $line
  if ($reason) {
    [Console]::WriteLine([char]27 + '[33m' + $reason + [char]27 + '[0m')
    return ''
  }
  return $line
}
$null = __office_ask ''
`
