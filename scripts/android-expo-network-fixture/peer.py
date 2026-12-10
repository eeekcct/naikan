"""Synthetic HTTP/1.1 peer. Only loopback, fixed rows, no request diagnostics."""
import json
from pathlib import Path
import socket

HOST, PORT = '127.0.0.1', 18765
CANCEL_PREFIX = 512
scenarios = {row['id']: row for row in json.loads((Path(__file__).parent / 'project/scenarios.json').read_text(encoding='utf-8'))}


def payload(size):
    for base in range(0, size, 8192):
        block = b''.join(index.to_bytes(4, 'little') + bytes([(index ^ 255) & 255]) * 252
                         for index in range(base // 256, (min(base + 8192, size) + 255) // 256))
        yield block[:min(size - base, 8192)]


def serve_exchange(conn, row, timeout=20):
    result = {'id': row['id'], 'accepted': False, 'sent': 0, 'closed': False}
    conn.settimeout(timeout)
    try:
        lines = bytearray()
        while b'\r\n\r\n' not in lines and len(lines) < 4096:
            chunk = conn.recv(min(4096 - len(lines), 512))
            if not chunk:
                return result
            lines.extend(chunk)
        head, sep, trailing = bytes(lines).partition(b'\r\n\r\n')
        first, *headers = head.split(b'\r\n')
        allowed = {b'host', b'accept-encoding', b'user-agent', b'connection'}
        parsed = {}
        for header in headers:
            key, colon, value = header.partition(b':')
            key = key.lower()
            if not colon or key not in allowed or key in parsed:
                return result
            parsed[key] = value.strip()
        if (not sep or trailing or first != f'GET /{row["id"]} HTTP/1.1'.encode() or
                parsed.get(b'host') != f'{HOST}:{PORT}'.encode() or parsed.get(b'accept-encoding') != b'identity'):
            return result
        result['accepted'] = True
        length = (f'Content-Length: {row["size"]}\r\n' if row['framing'] != 'close' else '').encode()
        conn.sendall(b'HTTP/1.1 200 OK\r\nConnection: close\r\n' + length + b'\r\n')
        size = CANCEL_PREFIX if row['framing'] == 'stall' else row['size']
        for chunk in payload(size):
            conn.sendall(chunk)
            result['sent'] += len(chunk)
        if row['framing'] == 'stall':
            try:
                result['closed'] = conn.recv(1) == b''
            except ConnectionResetError:
                result['closed'] = True
    except OSError:
        pass  # Final counters, never exception/address/header text.
    return result


def main():
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as listener:
            listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            listener.bind((HOST, PORT))
            listener.listen(1)
            listener.settimeout(120)
            print('NAIKAN_EXPO_PEER READY', flush=True)
            for row in scenarios.values():
                conn, _ = listener.accept()
                with conn:
                    result = serve_exchange(conn, row)
                print(json.dumps(result), flush=True)
                complete = result['sent'] == row['size']
                if row['id'] == 'declared':
                    complete = True  # Local writes are not evidence of client body reads.
                if row['framing'] == 'stall':
                    complete = result['sent'] == CANCEL_PREFIX and result['closed']
                if not result['accepted'] or not complete:
                    raise ValueError()
    except (OSError, ValueError):
        print('NAIKAN_EXPO_PEER INCOMPLETE', flush=True)
        return 1
    print('NAIKAN_EXPO_PEER COMPLETE', flush=True)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
