import socket
import threading
import unittest

from peer import serve_exchange, scenarios, payload


class PeerTests(unittest.TestCase):
    def exchange(self, scenario, client_action, *, request=None):
        client, server = socket.socketpair()
        client.settimeout(2)
        output = []
        def run():
            with server:
                output.append(serve_exchange(server, scenario, timeout=0.5))
        thread = threading.Thread(target=run)
        thread.start()
        with client:
            client.sendall(request or f'GET /{scenario["id"]} HTTP/1.1\r\nHost: 127.0.0.1:18765\r\nAccept-Encoding: identity\r\n\r\n'.encode())
            client_action(client)
        thread.join(2)
        self.assertFalse(thread.is_alive())
        return output[0]

    def test_close_delimited_body(self):
        row = scenarios['overflow']
        def receive(client):
            with client.makefile('rb') as stream:
                header, body = stream.read().split(b'\r\n\r\n', 1)
            self.assertNotIn(b'Content-Length', header)
            self.assertEqual(body, b''.join(payload(row['size'])))
        report = self.exchange(row, receive)
        self.assertEqual(report['sent'], row['size'])

    def test_stall_must_observe_peer_close_not_timeout(self):
        def receive(client):
            with client.makefile('rb') as stream:
                for line in iter(stream.readline, b''):
                    if line == b'\r\n':
                        break
                self.assertEqual(stream.read(512), b''.join(payload(512)))
        row = scenarios['cancel']
        self.assertEqual(self.exchange(row, receive)['closed'], True)
        self.assertEqual(self.exchange(row, lambda client: threading.Event().wait(0.7))['closed'], False)

    def test_rejects_credentials_and_wrong_target(self):
        row = scenarios['recover']
        for request in [b'GET /recover HTTP/1.1\r\nAccept-Encoding: identity\r\nAuthorization: placeholder\r\n\r\n',
                        b'GET /elsewhere HTTP/1.1\r\nAccept-Encoding: identity\r\n\r\n']:
            self.assertFalse(self.exchange(row, lambda _: None, request=request)['accepted'])


if __name__ == '__main__':
    unittest.main()
