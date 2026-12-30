# -*- coding: utf-8 -*-
"""飞书桥直连保护 - 本地中继服务（开机/登录自启）。
hosts 白名单域名 -> 本机回环IP:443，本进程 TLS 透传 -> 物理网卡直连真实服务器。
"""
import http.client
import json
import os
import socket
import ssl
import struct
import subprocess
import sys
import threading
import time
import traceback

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C

DOH_IPS = ['223.5.5.5', '223.6.6.6']
IP_UNICAST_IF = 31
IPPROTO_IP = 0
PORT = 443

_ifindex = 0
_ifindex_ts = 0.0
_if_lock = threading.Lock()
_cache = {}
_cache_lock = threading.Lock()
_entries = []
_log_lock = threading.Lock()


def log(msg):
    with _log_lock:
        C.log(msg, 'guard')


def get_ifindex(force=False):
    global _ifindex, _ifindex_ts
    now = time.time()
    if not force and _ifindex and now - _ifindex_ts < 60:
        return _ifindex
    with _if_lock:
        if _ifindex and now - _ifindex_ts < (4 if force else 60):
            return _ifindex
        v = C.query_ifindex()
        if not v:
            raise OSError("No direct interface available")
        _ifindex = v
        _ifindex_ts = time.time()
        return v


class _BoundHTTPS(http.client.HTTPSConnection):
    def __init__(self, host_ip, ifindex):
        self._ifindex = ifindex
        super().__init__(host_ip, 443, timeout=4, context=ssl.create_default_context())

    def connect(self):
        sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        sock.settimeout(4)
        sock.setsockopt(IPPROTO_IP, IP_UNICAST_IF, struct.pack('!I', self._ifindex))
        sock.connect((self.host, 443))
        self.sock = self._context.wrap_socket(sock, server_hostname=self.host)


def resolve_a(host):
    ifidx = get_ifindex()
    for ip in DOH_IPS:
        conn = None
        try:
            conn = _BoundHTTPS(ip, ifidx)
            conn.request('GET', '/resolve?name=%s&type=A' % host,
                         headers={'Host': ip, 'Accept': 'application/json', 'Connection': 'close'})
            resp = conn.getresponse()
            data = json.loads(resp.read().decode('utf-8', 'replace'))
            ips = [a.get('data') for a in data.get('Answer', []) if a.get('type') == 1]
            ips = [x for x in ips if x and x.count('.') == 3]
            if ips:
                return ips
        except Exception as e:
            log('DoH %s resolve %s failed: %r' % (ip, host, e))
        finally:
            if conn:
                try:
                    conn.close()
                except Exception:
                    pass
    return []


def dial_upstream(host, port=443):
    now = time.time()
    with _cache_lock:
        ent = _cache.get(host)
    if not ent or ent[0] < now:
        ips = resolve_a(host)
        if not ips:
            raise OSError('resolve failed for %s' % host)
        with _cache_lock:
            _cache[host] = (now + 25, ips)
        ent = (now + 25, ips)
    ips = ent[1]
    last = None
    for attempt in range(2):
        ifidx = get_ifindex()
        for ip in ips:
            s = None
            try:
                s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
                s.settimeout(8)
                s.setsockopt(IPPROTO_IP, IP_UNICAST_IF, struct.pack('!I', ifidx))
                s.connect((ip, port))
                s.settimeout(None)
                log('dial %s -> %s:%d if=%s' % (host, ip, port, ifidx))
                return s
            except OSError as e:
                last = e
                if s:
                    try:
                        s.close()
                    except Exception:
                        pass
        if attempt:
            break
        get_ifindex(force=True)
        with _cache_lock:
            _cache.pop(host, None)
        ips = resolve_a(host) or ips
        with _cache_lock:
            _cache[host] = (time.time() + 25, ips)
    raise last or OSError('dial failed for %s' % host)


def relay_pair(a, b):
    import selectors
    sel = selectors.DefaultSelector()
    sel.register(a, selectors.EVENT_READ, b)
    sel.register(b, selectors.EVENT_READ, a)
    reads = 2
    try:
        while reads > 0:
            events = sel.select(timeout=600)
            if not events:
                break
            for key, _ in events:
                src, dst = key.fileobj, key.data
                try:
                    data = src.recv(65536)
                except BlockingIOError:
                    continue
                except OSError:
                    data = b''
                if not data:
                    try:
                        sel.unregister(src)
                    except Exception:
                        pass
                    reads -= 1
                    try:
                        dst.shutdown(socket.SHUT_WR)
                    except OSError:
                        pass
                    continue
                try:
                    dst.settimeout(30)
                    dst.sendall(data)
                    dst.setblocking(False)
                except OSError:
                    reads = 0
                    break
    finally:
        sel.close()


def handle(client, host, addr, port):
    up = None
    try:
        client.setblocking(True)
        client.settimeout(15)
        first = client.recv(4096, socket.MSG_PEEK)
        if not first:
            client.close()
            return
        up = dial_upstream(host, port)
        client.setblocking(False)
        up.setblocking(False)
        relay_pair(client, up)
    except Exception as e:
        log('%s relay error (%s): %r' % (host, addr, e))
    finally:
        for s in (up, client):
            if s:
                try:
                    s.close()
                except Exception:
                    pass


def serve_loop(srv, host):
    while True:
        try:
            c, addr = srv.accept()
        except OSError as e:
            log('accept error %s: %r' % (host, e))
            time.sleep(0.5)
            continue
        threading.Thread(target=handle, args=(c, host, addr, srv.getsockname()[1]), daemon=True).start()


def spawn_safety():
    try:
        subprocess.Popen([C.PYTHONW, '-I', '-B', C.SAFETY_PY], cwd=C.BASE, creationflags=C.NO_WINDOW,
                         stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        log('spawned safety watchdog')
    except Exception as e:
        log('spawn safety error %r' % (e,))


def main():
    global _entries
    os.makedirs(C.BASE, exist_ok=True)
    os.makedirs(C.LOG_DIR, exist_ok=True)
    _entries = C.load_whitelist()
    # 绑定全部回环IP:443（短重试：兼容升级瞬间旧进程尚未完全退出）
    servers = []
    deadline = time.time() + 10
    while True:
        try:
            for bind_ip, host in _entries:
                for port in ((443, 80, 8080) if host.endswith(("long.weixin.qq.com","short.weixin.qq.com")) else (443, 80)):
                    srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
                    try:
                        srv.bind((bind_ip, port))
                        srv.listen(128)
                    except OSError:
                        srv.close()
                        if port == 80:
                            log('optional HTTP port busy on ' + bind_ip)
                            continue
                        raise
                    servers.append((srv, host))
            break
        except OSError as e:
            for srv, _ in servers:
                srv.close()
            servers = []
            if time.time() < deadline:
                time.sleep(0.5)
                continue
            log('bind failed, exiting (another instance running?): %r' % (e,))
            return
    try:
        with open(C.PIDFILE, 'w') as f:
            f.write(str(os.getpid()))
    except Exception:
        pass
    if not os.path.exists(C.STOPPING) and not C.tcp_open('127.0.0.1', C.SAFETY_MUTEX_PORT, timeout=0.5):
        spawn_safety()
    C.patch_hosts(_entries)
    for srv, host in servers:
        threading.Thread(target=serve_loop, args=(srv, host), daemon=True).start()
    log('guard started pid=%d ifindex=%s entries=%s' % (os.getpid(), _ifindex, _entries))
    last_safety_check = time.time()
    while True:
        try:
            with open(C.HEARTBEAT, 'w') as f:
                f.write(str(time.time()))
        except Exception:
            pass
        now = time.time()
        if now - last_safety_check > 10:
            last_safety_check = now
            if not os.path.exists(C.STOPPING) and not C.tcp_open('127.0.0.1', C.SAFETY_MUTEX_PORT, timeout=0.3):
                spawn_safety()
        time.sleep(3)


if __name__ == '__main__':
    try:
        main()
    except SystemExit:
        pass
    except Exception:
        log('FATAL ' + traceback.format_exc())
