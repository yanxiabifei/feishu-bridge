# -*- coding: utf-8 -*-
"""看门狗：guard 失联 → 尝试拉起一次；仍失败 → 还原 hosts 并记录恢复结果（防止 DeepSeek 永久失联）。"""
import os
import socket
import threading
import subprocess
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C


def log(msg):
    C.log(msg, 'safety')


def acquire_mutex():
    srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        srv.bind(('127.0.0.1', C.SAFETY_MUTEX_PORT))
        srv.listen(16)
        return srv
    except OSError:
        srv.close()
        return None


def drain_probes(listener):
    # Consume local health probes so the listen queue never fills.
    while True:
        try:
            client, _ = listener.accept()
            client.close()
        except OSError:
            return


def start_guard():
    try:
        subprocess.Popen([C.PYTHONW, '-I', '-B', C.GUARD_PY], cwd=C.BASE, creationflags=C.NO_WINDOW,
                         stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return True
    except Exception as e:
        log('start guard error %r' % (e,))
        return False


def relay_up():
    return C.tcp_open(C.load_whitelist()[0][0], 443, timeout=1.0)


def main():
    mutex = acquire_mutex()
    if not mutex:
        return
    threading.Thread(target=drain_probes, args=(mutex,), daemon=True).start()
    try:
        with open(C.SAFETY_PIDFILE, 'w') as f:
            f.write(str(os.getpid()))
    except Exception:
        pass
    log('safety watchdog started pid=%d' % os.getpid())
    while True:
        time.sleep(5)
        try:
            if not C.has_any_block():
                continue
            if C.heartbeat_age() < 25 and relay_up():
                continue
            if relay_up():
                continue
            # guard 失联且中继端口不通：清掉残留进程，拉起一次
            log('guard stale and relay down -> restart attempt')
            old = C.read_pid(C.PIDFILE)
            if old and C.owns_process(old, C.GUARD_PY):
                C.kill_pid(old)
                time.sleep(0.5)
            start_guard()
            ok = False
            for _ in range(24):
                time.sleep(0.5)
                if relay_up() and C.heartbeat_age() < 25:
                    ok = True
                    break
            if ok:
                log('guard restarted ok')
                continue
            log('guard unavailable -> restoring hosts')
            restored = C.restore_hosts()
            log('recovery failed, hosts restored=' + str(restored))
            return
        except Exception as e:
            log('safety loop error %r' % (e,))


if __name__ == '__main__':
    try:
        main()
    except Exception as e:
        log('safety fatal %r' % (e,))
