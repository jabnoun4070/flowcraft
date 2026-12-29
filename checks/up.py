"""Wait until the program that a check has started answers: on a busy computer that takes some seconds."""
import os
import socket
import time

SLOW = float(os.environ.get("SLOW") or 1)       # a slower computer may take this many times longer


def up(srv, most=60):
    port, end = int(srv.args[srv.args.index("--port") + 1]), time.monotonic() + most
    while time.monotonic() < end and srv.poll() is None:
        try:
            socket.create_connection(("127.0.0.1", port), 1).close()
            return srv
        except OSError:
            time.sleep(.1)
    return srv
