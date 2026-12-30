# -*- coding: utf-8 -*-
"""飞书桥直连保护 控制命令：
  status | on | off | reload | add <域名> | remove <域名> | list | uninstall
"""
import os
import subprocess
import sys
import time

sys.stdout.reconfigure(encoding='utf-8')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C

TASK_NAME = 'FeishuBridge.Direct'


def first_ip(entries):
    return entries[0][0] if entries else '127.0.0.1'


def relay_up(entries):
    return C.tcp_open(first_ip(entries), 443, timeout=1.0)


def start_guard(entries):
    subprocess.Popen([C.PYTHONW, '-I', '-B', C.GUARD_PY], cwd=C.BASE, creationflags=C.NO_WINDOW,
                     stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(30):
        time.sleep(0.5)
        if relay_up(entries) and C.heartbeat_age() < 25:
            return True
    return False


def stop_all():
    open(C.STOPPING, "w").close()
    killed = []
    for pf in (C.SAFETY_PIDFILE, C.PIDFILE):
        pid = C.kill_by_file(pf)
        if pid:
            killed.append(pid)
    os.remove(C.STOPPING)
    return killed


def cmd_status():
    entries = C.load_whitelist()
    print('飞书桥直连保护状态')
    print('  中继端口 443      :', '✓ 正常' if relay_up(entries) else '✗ 未监听')
    print('  看门狗            :', '✓ 正常' if C.tcp_open('127.0.0.1', C.SAFETY_MUTEX_PORT, timeout=0.5) else '✗ 未运行')
    age = C.heartbeat_age()
    print('  心跳              :', ('✓ %.1f 秒前' % age) if age < 25 else '✗ 过期')
    print('  hosts 标记块      :', '✓ 已挂载' if C.has_any_block() else '✗ 未挂载')
    print('  白名单            :')
    for ip, host in entries:
        print('    %-12s -> %s' % (ip, host))
    task = subprocess.run(['schtasks', '/Query', '/TN', TASK_NAME],
                          capture_output=True, text=True, creationflags=C.NO_WINDOW)
    print('  登录自启任务      :', '✓ 已注册' if task.returncode == 0 else '✗ 未注册')


def cmd_on():
    entries = C.load_whitelist()
    if relay_up(entries) and C.heartbeat_age() < 25:
        print('已在运行，无需启动')
        return 0
    if start_guard(entries):
        print('✓ 已启动，hosts 已挂载')
        return 0
    print('✗ 启动失败，请查看 logs/guard.log')
    return 1


def cmd_off():
    stop_all()
    changed = C.restore_hosts()
    print('✓ 已停用，hosts %s' % ('已还原' if changed else '本就干净'))
    return 0


def cmd_reload():
    entries = C.load_whitelist()
    stop_all()
    time.sleep(0.5)
    if start_guard(entries):
        print('✓ 已重载 (%d 个域名)' % len(entries))
        return 0
    print('✗ 重载失败，已还原 hosts')
    C.restore_hosts()
    return 1


def next_free_ip(entries):
    used = {ip for ip, _ in entries}
    for i in range(1, 255):
        ip = '127.0.0.%d' % i
        if ip not in used:
            return ip
    raise RuntimeError('127.0.0.x 已耗尽')


def cmd_add(domain):
    entries = C.load_whitelist()
    domain = domain.strip().lower()
    import re
    if len(domain) > 253 or '.' not in domain or any(
        not re.fullmatch(r'[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?', part)
        for part in domain.split('.')):
        print('域名格式错误')
        return 1
    if any(h == domain for _, h in entries):
        print('已存在:', domain)
        return 0
    ip = next_free_ip(entries)
    entries.append((ip, domain))
    C.save_whitelist(entries)
    print('已添加 %s -> %s，重载中...' % (domain, ip))
    return cmd_reload()


def cmd_remove(domain):
    entries = C.load_whitelist()
    domain = domain.strip().lower()
    new = [e for e in entries if e[1] != domain]
    if len(new) == len(entries):
        print('白名单里没有:', domain)
        return 1
    if not new:
        return 1
    C.save_whitelist(new)
    print('已移除 %s，重载中...' % domain)
    return cmd_reload()


def cmd_list():
    for ip, host in C.load_whitelist():
        print('%-12s %s' % (ip, host))
    return 0


def cmd_uninstall():
    stop_all()
    C.restore_hosts()
    subprocess.run(['schtasks', '/Delete', '/TN', TASK_NAME, '/F'],
                   capture_output=True, creationflags=C.NO_WINDOW)
    print('✓ 已停用中继、还原 hosts、删除登录自启任务')
    print('  可手动删除目录:', C.BASE)
    return 0


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        return 2
    cmd = sys.argv[1].lower()
    if cmd not in ('list', 'status'):
        import ctypes
        if not ctypes.windll.shell32.IsUserAnAdmin():
            print('请在管理员终端运行此操作')
            return 1
    if cmd == 'status':
        cmd_status()
        return 0
    if cmd == 'on':
        return cmd_on()
    if cmd == 'off':
        return cmd_off()
    if cmd == 'reload':
        return cmd_reload()
    if cmd == 'add' and len(sys.argv) >= 3:
        return cmd_add(sys.argv[2])
    if cmd == 'remove' and len(sys.argv) >= 3:
        return cmd_remove(sys.argv[2])
    if cmd == 'list':
        return cmd_list()
    if cmd == 'uninstall':
        return cmd_uninstall()
    print(__doc__)
    return 2


if __name__ == '__main__':
    sys.exit(main())
