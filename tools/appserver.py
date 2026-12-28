"""Starts the app for a browser check: waits until it answers instead of guessing how long that takes, refuses a port
that is already in use (a leftover server would answer for this one), and stops it however the check ends."""
import atexit, subprocess, time, urllib.request

def _up(base):
    try:
        urllib.request.urlopen(base + '/api/health', timeout=1).read()
        return True
    except OSError:
        return False

def start(env, base, wait=30):
    if _up(base):
        raise SystemExit(f'Something already answers on {base}: stop it first.')
    server = subprocess.Popen(['node', 'server/main.js'], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    atexit.register(server.kill)
    end = time.time() + wait
    while time.time() < end and server.poll() is None:
        if _up(base):
            return server
        time.sleep(0.1)
    raise SystemExit('The server did not start.')
