# -*- coding: utf-8 -*-
"""公用：路径、白名单、hosts 标记块、物理网卡查询、端口/进程工具。"""
import os
import sys
import subprocess
import time
from datetime import datetime

BASE = os.path.dirname(os.path.abspath(__file__))
WHITELIST = os.path.join(BASE, 'whitelist.txt')
HOSTS = r'C:\Windows\System32\drivers\etc\hosts'
HOSTS_BAK = os.path.join(BASE, 'hosts.bak')
LOG_DIR = os.path.join(BASE, 'logs')
HEARTBEAT = os.path.join(BASE, 'heartbeat')
PIDFILE = os.path.join(BASE, 'guard.pid')
SAFETY_PIDFILE = os.path.join(BASE, 'safety.pid')
SAFETY_MUTEX_PORT = 18445
BEGIN = '# deepseek-direct BEGIN'
END = '# deepseek-direct END'
LEGACY_BLOCKS = [('# nano-deepseek-direct BEGIN', '# nano-deepseek-direct END')]
NO_WINDOW = 0x08000000
PYTHONW = os.path.join(os.path.dirname(sys.executable), 'pythonw.exe')
GUARD_PY = os.path.join(BASE, 'guard.py')
SAFETY_PY = os.path.join(BASE, 'safety.py')
DEFAULT_ENTRIES = [('127.0.0.1', 'api.deepseek.com'), ('127.0.0.2', 'open.feishu.cn')]


def log(msg, name='guard'):
    try:
        os.makedirs(LOG_DIR, exist_ok=True)
        p = os.path.join(LOG_DIR, name + '.log')
        if os.path.exists(p) and os.path.getsize(p) > 2 * 1024 * 1024:
            os.replace(p, p + '.1')
        with open(p, 'a', encoding='utf-8') as f:
            f.write('%s %s\n' % (datetime.now().strftime('%Y-%m-%d %H:%M:%S'), msg))
    except Exception:
        pass


def flushdns():
    try:
        subprocess.run(['ipconfig', '/flushdns'], capture_output=True, timeout=15, creationflags=NO_WINDOW)
    except Exception:
        pass


def load_whitelist():
    entries = []
    seen = set()
    try:
        with open(WHITELIST, 'r', encoding='utf-8-sig') as f:
            for line in f:
                line = line.strip()
                if not line or line.startswith('#'):
                    continue
                parts = line.split()
                if len(parts) >= 2 and parts[0].startswith('127.') and '.' in parts[1]:
                    e = (parts[0], parts[1].lower())
                    if e not in seen:
                        seen.add(e)
                        entries.append(e)
    except FileNotFoundError:
        pass
    return entries or list(DEFAULT_ENTRIES)


def save_whitelist(entries):
    with open(WHITELIST, 'w', encoding='utf-8') as f:
        f.write('# 飞书桥直连白名单：每行「本机回环IP 域名」\n')
        f.write('# 改完执行：python ctl.py reload\n')
        for ip, host in entries:
            f.write('%s %s\n' % (ip, host))


def _remove_block(raw, begin_b, end_b):
    while True:
        start = raw.find(begin_b)
        if start == -1:
            return raw
        ls = raw.rfind(b'\n', 0, start) + 1
        end = raw.find(end_b, start)
        if end == -1:
            return raw[:ls]
        le = raw.find(b'\n', end)
        le = len(raw) if le == -1 else le + 1
        raw = raw[:ls] + raw[le:]


def has_any_block():
    try:
        with open(HOSTS, 'rb') as f:
            raw = f.read()
        if BEGIN.encode() in raw:
            return True
        return any(b.encode() in raw for b, _ in LEGACY_BLOCKS)
    except Exception:
        return False


def patch_hosts(entries):
    with open(HOSTS, 'rb') as f:
        raw = f.read()
    if not has_any_block() and not os.path.exists(HOSTS_BAK):
        with open(HOSTS_BAK, 'wb') as f:
            f.write(raw)
    new = _remove_block(raw, BEGIN.encode(), END.encode())
    for b, e in LEGACY_BLOCKS:
        new = _remove_block(new, b.encode(), e.encode())
    if new and not new.endswith(b'\n'):
        new += b'\r\n'
    block = (BEGIN + '\r\n' + ''.join('%s %s\r\n' % x for x in entries) + END + '\r\n').encode()
    new += block
    if new == raw:
        return False
    with open(HOSTS, 'wb') as f:
        f.write(new)
    flushdns()
    log('hosts patched (%d entries)' % len(entries))
    return True


def restore_hosts():
    try:
        with open(HOSTS, 'rb') as f:
            raw = f.read()
        new = _remove_block(raw, BEGIN.encode(), END.encode())
        for b, e in LEGACY_BLOCKS:
            new = _remove_block(new, b.encode(), e.encode())
        if new == raw:
            return False
        with open(HOSTS, 'wb') as f:
            f.write(new)
        flushdns()
        log('hosts restored')
        return True
    except Exception as e:
        log('restore_hosts error %r' % (e,))
        return False


def query_ifindex():
    cmd = [
        'powershell', '-NoProfile', '-Command',
        "Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue | "
        "Where-Object { $_.InterfaceAlias -notmatch 'Nano' -and $_.InterfaceAlias -notmatch 'Loopback' } | "
        "Sort-Object RouteMetric, InterfaceIndex | Select-Object -First 1 -ExpandProperty InterfaceIndex"
    ]
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=20, creationflags=NO_WINDOW)
        v = int(r.stdout.strip().splitlines()[0])
        if v > 0:
            return v
    except Exception:
        pass
    return 0


def tcp_open(host, port, timeout=1.0):
    import socket
    try:
        s = socket.create_connection((host, port), timeout=timeout)
        s.close()
        return True
    except OSError:
        return False


def read_pid(path):
    try:
        with open(path, 'r') as f:
            return int(f.read().strip())
    except Exception:
        return 0


def owns_process(pid, script):
    if pid <= 0:
        return False
    query = "(Get-CimInstance Win32_Process -Filter 'ProcessId=%d').CommandLine" % pid
    result = subprocess.run(['powershell.exe', '-NoProfile', '-Command', query],
                            capture_output=True, timeout=10, creationflags=NO_WINDOW)
    return os.fsencode(script).lower() in result.stdout.lower()


def kill_pid(pid):
    if pid <= 0:
        return
    try:
        subprocess.run(['taskkill', '/F', '/PID', str(pid)],
                       capture_output=True, timeout=10, creationflags=NO_WINDOW)
    except Exception:
        pass


def kill_by_file(pidfile):
    pid = read_pid(pidfile)
    if pid and not owns_process(pid, SAFETY_PY if pidfile == SAFETY_PIDFILE else GUARD_PY):
        return 0
    kill_pid(pid)
    try:
        os.remove(pidfile)
    except OSError:
        pass
    return pid


def heartbeat_age():
    try:
        return time.time() - os.path.getmtime(HEARTBEAT)
    except Exception:
        return 1e9

STOPPING = os.path.join(BASE, 'stopping')
