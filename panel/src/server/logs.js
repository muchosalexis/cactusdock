export function technical(line) {
  if (parseChat(line)) return false;
  if (!/\/INFO\]/i.test(line) || /\b(error|warn|failed|failure|exception|fatal)\b/i.test(line)) return false;
  return (
    /\[RCON (?:Listener|Client) .*?: Thread RCON Client \/[\da-f:.]+ (?:started|shutting down)$/i.test(line) ||
    /\[.*sable.*\]: Saving sub-levels for level 'ServerLevel\[.*?\]'\/[\w:./-]+$/i.test(line) ||
    /: (?:\[Rcon: )?(?:Automatic saving is now (?:disabled|enabled)|Saving (?:disabled|enabled)|Turned (?:on|off) world auto-saving)\.?\]?$/i.test(
      line,
    )
  );
}

export function parseChat(line) {
  const match = line
    .replace(/^\[(\d\d:\d\d:\d\d) INFO\]: /, '[$1] [Server thread/INFO]: ')
    .replace(/§[0-9a-fklmnorx]/gi, '')
    .match(
      /^\[(?:[^\]]*? )?(\d\d:\d\d:\d\d)(?:\.\d+)?\] \[(?:Server thread|Async Chat Thread[^/]*|Async Chat Executor[^/]*)?\/INFO\](?: \[[^\]]+\])?: (?:\[Not Secure\] )?(?:<([\w]{1,16})>|\[(Rcon|Server)\]) (.+)$/i,
    );
  if (!match) return null;
  return { time: match[1], player: match[2] || 'Server', server: !!match[3], text: match[4] };
}

export function lines(emit) {
  let pending = '';
  return (chunk) => {
    const parts = (pending + chunk).split(/\r?\n/);
    pending = parts.pop();
    if (pending.length > 262144) {
      parts.push(pending);
      pending = '';
    }
    for (const part of parts) emit(part.replace(/\x1b\[[0-9;]*[A-Za-z]/g, ''));
  };
}

export function chatCommand(text) {
  if (typeof text !== 'string' || !text.trim() || text.length > 256 || /[\p{Cc}\u2028\u2029]/u.test(text))
    throw new Error('Invalid chat message');
  return 'say ' + text.trim();
}
