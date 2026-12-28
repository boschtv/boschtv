#!/usr/bin/env python3
"""The keys of the official builds, kept in Infisical so that every laptop of the owner can build.

  tools/keys.py pull     write local.properties and the release key file from Infisical
  tools/keys.py push     put this laptop's keys in Infisical (first time, or after changing one)
  tools/keys.py check    say which keys are the same here and there; never shows a value

Needs the Infisical command line, signed in once per laptop:

  brew install infisical
  infisical login --domain https://eu.infisical.com

Nobody else needs this: without local.properties the apps build too (CONTRIBUTING.md). The project's number in
.infisical.json is not a secret; it opens nothing without a login. The Cloudflare token of the sync server is in
a folder of its own (/cloudflare), so that putting the server online never touches the release key.
"""
import base64, json, os, subprocess, sys, tempfile
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
LOCAL = REPO / 'local.properties'
KEY_FILE = Path.home() / '.android' / 'boschtv-release.jks'
CONFIG = json.loads((REPO / '.infisical.json').read_text())
FOLDER = 'app'
# Name in local.properties -> name in Infisical. sdk.dir and signing.store are places on this laptop, so they stay here.
NAMES = {
    'tmdb.token': 'TMDB_TOKEN',
    'opensubtitles.apiKey': 'OPENSUBTITLES_API_KEY',
    'update.url': 'UPDATE_URL',
    'sync.url': 'SYNC_URL',
    'sync.appKey': 'SYNC_APP_KEY',
    'signing.alias': 'SIGNING_ALIAS',
    'signing.password': 'SIGNING_PASSWORD',
}
KEYSTORE = 'SIGNING_KEYSTORE_BASE64'
SDK_PLACES = [os.environ.get('ANDROID_HOME', ''), '/opt/homebrew/share/android-commandlinetools',
              str(Path.home() / 'Library/Android/sdk')]


def infisical(*args, path='/' + FOLDER):
    cmd = ['infisical', *args, '--path', path, '--env', CONFIG['defaultEnvironment'], '--domain', CONFIG['domain'],
           '--projectId', CONFIG['workspaceId'], '--silent']
    try:
        done = subprocess.run(cmd, cwd=REPO, capture_output=True, text=True)
    except FileNotFoundError:
        sys.exit('The Infisical command line is missing: brew install infisical')
    # Its own message is left out on purpose: it could repeat a value.
    if done.returncode:
        sys.exit(f'"infisical {args[0]}" failed. Signed in? infisical login --domain {CONFIG["domain"]}')
    return done.stdout


def there():
    data = json.loads(infisical('export', '--format', 'json', '--expand=false') or '[]') or []
    return data if isinstance(data, dict) else {s['key']: s['value'] for s in data}


def properties():
    out = {}
    for line in LOCAL.read_text().splitlines() if LOCAL.exists() else []:
        if '=' in line and line.strip()[0] not in '#!':
            name, value = line.split('=', 1)
            out[name.strip()] = value.strip()
    return out


def here():
    local = properties()
    out = {theirs: local[ours] for ours, theirs in NAMES.items() if local.get(ours)}
    store = Path(local.get('signing.store') or KEY_FILE).expanduser()
    if store.exists():
        out[KEYSTORE] = base64.b64encode(store.read_bytes()).decode()
    return out


def private(path, data):
    """Written so that only this user can read it, and never half."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent)  # mkstemp makes it 0600
    with os.fdopen(fd, 'wb') as f:
        f.write(data)
    os.replace(tmp, path)


def push():
    mine, theirs = here(), there()
    if theirs.get(KEYSTORE) and mine.get(KEYSTORE) and theirs[KEYSTORE] != mine[KEYSTORE]:
        sys.exit('Infisical has another release key. Installed apps only take updates signed with the key they have, '
                 'so nothing was changed. Find out which one is right first.')
    new = {k: v for k, v in mine.items() if theirs.get(k) != v}
    if not new:
        return print('Infisical already has everything.')
    # Through a file only this user can read: on the command line every program could see the values.
    with tempfile.TemporaryDirectory() as d:
        f = Path(d) / 'keys.yaml'
        private(f, ''.join(f'{k}: {json.dumps(v)}\n' for k, v in new.items()).encode())
        infisical('secrets', 'set', '--file', str(f))
    after = there()
    wrong = [k for k in new if after.get(k) != new[k]]
    if wrong:
        sys.exit('Not saved as they are here: ' + ', '.join(wrong))
    print('Saved and read back: ' + ', '.join(new))


def pull():
    theirs = there()
    missing = [k for k in [*NAMES.values(), KEYSTORE] if not theirs.get(k)]
    if missing:
        sys.exit('Not in Infisical yet: ' + ', '.join(missing) + '. Nothing was changed.')
    local = properties()
    store = Path(local.get('signing.store') or KEY_FILE).expanduser()
    key = base64.b64decode(theirs[KEYSTORE])
    if store.exists() and store.read_bytes() != key:
        sys.exit(f'{store} is another key than the one in Infisical. Nothing was changed.')
    if not store.exists():
        private(store, key)
        print(f'Release key: {store}')
    local.update({ours: theirs[k] for ours, k in NAMES.items()}, **{'signing.store': str(store)})
    if not local.get('sdk.dir'):
        sdk = next((p for p in SDK_PLACES if p and Path(p).is_dir()), None)
        if sdk:
            local['sdk.dir'] = sdk
        else:
            print('No Android SDK found: set sdk.dir in local.properties yourself.')
    private(LOCAL, ''.join(f'{k}={v}\n' for k, v in local.items()).encode())
    print(f'Written: {LOCAL}')


def check():
    mine, theirs = here(), there()
    for k in [*NAMES.values(), KEYSTORE]:
        a, b = mine.get(k), theirs.get(k)
        print(f'{k}: ' + ('same' if a and a == b else 'DIFFERENT' if a and b else 'only here' if a else 'only in Infisical' if b else 'nowhere'))


if __name__ == '__main__':
    todo = {'push': push, 'pull': pull, 'check': check}.get(sys.argv[1] if len(sys.argv) == 2 else '')
    if not todo:
        sys.exit(__doc__)
    todo()
