"""Owned IntelliJ IDEA headless process and checkout-scoped MCP transport."""

import argparse
import hmac
import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import signal
import subprocess
import sys
from threading import Lock, Thread
import tempfile
import time


IDEA = Path("/Applications/IntelliJ IDEA.app/Contents/MacOS/idea")
PROTOCOL = "2025-03-26"
MAX_RESPONSE = 4 * 1024 * 1024


def has_exited(process):
    # Keep the group leader unreaped until after the final group signal.
    return os.waitid(os.P_PID, process.pid, os.WEXITED | os.WNOHANG | os.WNOWAIT) is not None


def await_port(process, log):
    while not has_exited(process):
        if log.exists():
            # IDEA also starts an unrelated built-in server before this marker.
            _, marker, startup = log.read_text(errors="replace").partition(
                "Projects are configured, starting MCP server"
            )
            address = re.search(r"Responding at http://127\.0\.0\.1:(\d+)\s*$", startup, re.M)
            if marker and address:
                port = int(address[1])
                listeners = subprocess.run(
                    ["/usr/sbin/lsof", "-nP", "-a", "-p", str(process.pid),
                     f"-iTCP:{port}", "-sTCP:LISTEN", "-Fn"],
                    capture_output=True, text=True, timeout=5,
                )
                names = [line for line in listeners.stdout.splitlines() if line.startswith("n")]
                if names != [f"n127.0.0.1:{port}"]:
                    raise ValueError("Could not verify an IDEA-owned loopback MCP listener")
                return port
        time.sleep(0.1)
    raise ValueError("IDEA exited before MCP was ready")


class Client:
    def __init__(self, port):
        self.port = port
        self.session = None
        self.request_id = 0

    def request(self, method, params, notification=False):
        self.request_id += 1
        message = {"jsonrpc": "2.0", "method": method, "params": params}
        if not notification:
            message["id"] = self.request_id
        headers = {
            "Content-Type": "application/json",
            "Accept": "application/json, text/event-stream",
            "MCP-Protocol-Version": PROTOCOL,
        }
        if self.session:
            headers["Mcp-Session-Id"] = self.session
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=60)
        try:
            connection.request("POST", "/stream", json.dumps(message), headers)
            with connection.getresponse() as response:
                if notification and response.status == 202:
                    return None
                if response.status != 200 or notification:
                    raise ValueError(f"{method}: unexpected MCP HTTP status {response.status}")
                self.session = response.getheader("Mcp-Session-Id", self.session)
                reply = self.read_reply(response)
                if reply.get("id") != self.request_id or "result" not in reply:
                    raise ValueError(f"{method}: MCP returned an error or invalid reply")
                return reply["result"]
        finally:
            connection.close()

    def read_reply(self, response):
        content_type = response.headers.get_content_type()
        if content_type == "application/json":
            data = response.read(MAX_RESPONSE + 1)
            if len(data) <= MAX_RESPONSE:
                return json.loads(data)
        elif content_type == "text/event-stream":
            remaining = MAX_RESPONSE
            data = []
            while remaining:
                line = response.readline(remaining + 1)
                remaining -= len(line)
                if not line or remaining < 0:
                    break
                if line.startswith(b"data:"):
                    data.append(line[5:].strip())
                elif not line.strip() and data:
                    reply = json.loads(b"\n".join(data))
                    if reply.get("id") == self.request_id:
                        return reply
                    data.clear()
        raise ValueError("Missing, unsupported, or oversized MCP response")


def stop(process):
    # The private process group also covers import/build children of the IDE.
    try:
        os.killpg(process.pid, signal.SIGTERM)
    except ProcessLookupError:
        pass
    deadline = time.monotonic() + 5
    while not has_exited(process) and time.monotonic() < deadline:
        time.sleep(0.1)
    try:
        os.killpg(process.pid, signal.SIGKILL)
    except ProcessLookupError:
        pass
    process.wait()


def with_idea(project, use, monitor_owner=None):
    if not IDEA.is_file():
        raise ValueError(f"IntelliJ IDEA launcher not found: {IDEA}")
    process = None
    cancelled = None

    def cancel(signum, _frame):
        nonlocal cancelled
        if cancelled is None:
            cancelled = signum
        # Never raise asynchronously: Popen may have started IDEA but not
        # returned its handle. Once owned, stopping IDEA also unblocks MCP.
        if process is not None:
            try:
                os.killpg(process.pid, signal.SIGKILL)
            except OSError:
                pass

    def check_cancellation():
        if cancelled == signal.SIGALRM:
            raise ValueError("IDEA verification exceeded the 120 second deadline")
        if cancelled is not None:
            raise ValueError("IDEA verification was interrupted")

    handlers = {sig: signal.getsignal(sig) for sig in (signal.SIGALRM, signal.SIGINT, signal.SIGTERM)}
    try:
        for sig in handlers:
            signal.signal(sig, cancel)
        if monitor_owner:
            Thread(target=monitor_owner, daemon=True).start()
        with tempfile.TemporaryDirectory(prefix="opencode-intellij-") as temporary:
            state = Path(temporary).resolve()
            properties = state / "idea.properties"
            properties.write_text("".join(
                f"idea.{name}.path={state / name}\n" for name in ("config", "system", "plugins", "log")
            ))
            home = state / "home"
            home.mkdir()
            env = {"HOME": str(home), "PATH": "/usr/bin:/bin:/usr/sbin:/sbin",
                   "IDEA_PROPERTIES": str(properties)}
            try:
                check_cancellation()
                signal.alarm(120)
                process = subprocess.Popen(
                    [IDEA, "mcpServer", f"--project={project}", "--port=0",
                     "--invocation-mode=direct", "--allowed-tools=lint_files"],
                    cwd=project, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL, start_new_session=True,
                )
                check_cancellation()
                client = Client(await_port(process, state / "log" / "idea.log"))
                initialized = client.request("initialize", {
                    "protocolVersion": PROTOCOL, "capabilities": {},
                    "clientInfo": {"name": "opencode-intellij", "version": "1"},
                })
                if initialized.get("protocolVersion") != PROTOCOL:
                    raise ValueError("Unsupported IDEA MCP protocol version")
                client.request("notifications/initialized", {}, notification=True)
                return use(client, initialized, lambda: cancelled is not None or has_exited(process))
            finally:
                signal.alarm(0)
                if process is not None:
                    owned_process, process = process, None
                    stop(owned_process)
    finally:
        for sig, previous in handlers.items():
            signal.signal(sig, previous)
        check_cancellation()



def checkout_files(checkout, arguments):
    if not isinstance(arguments, dict) or set(arguments) - {"projectPath", "files", "min_severity", "timeout"}:
        raise ValueError("Unexpected lint_files arguments")
    project = arguments.get("projectPath", str(checkout))
    if not isinstance(project, str) or (checkout / project).resolve(strict=True) != checkout:
        raise ValueError("projectPath must identify this exact checkout")
    files = arguments.get("files")
    if not isinstance(files, list) or not files or not all(isinstance(file, str) for file in files):
        raise ValueError("Expected nonempty project-relative Kotlin or Java files")
    validated = []
    for argument in files:
        relative = Path(argument)
        file = (checkout / relative).resolve(strict=True)
        if (relative.is_absolute() or not file.is_relative_to(checkout)
                or not file.is_file() or file.suffix not in {".java", ".kt", ".kts"}):
            raise ValueError("Expected a Kotlin or Java file within the checkout")
        validated.append(file.relative_to(checkout).as_posix())
    return list(dict.fromkeys(validated))


def serve(checkout, token):
    def monitor_owner():
        while os.read(sys.stdin.fileno(), 4096):
            pass
        os.kill(os.getpid(), signal.SIGTERM)

    def proxy(client, initialized, cancelled):
        native_tools = client.request("tools/list", {})
        tools = native_tools["tools"]
        lint_tools = [tool for tool in tools if tool["name"] == "lint_files"]
        # IDEA also advertises its generic wrapper in direct mode. Keep it
        # private and fail closed on unexpected native registrations.
        if (len(lint_tools) != 1 or any(tool["name"] not in {"lint_files", "execute_tool"} for tool in tools)
                or native_tools.get("nextCursor")):
            raise ValueError("IDEA returned an unexpected tool catalog")
        lock = Lock()

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *_):
                pass

            def do_GET(self):
                self.send_error(405)

            def do_POST(self):
                if self.path != "/mcp" or not hmac.compare_digest(
                    self.headers.get("Authorization", "").encode(), b"Bearer " + token,
                ):
                    self.send_error(404)
                    return
                self.connection.settimeout(10)
                call_id = None
                try:
                    size = int(self.headers.get("Content-Length", 0))
                    if not 0 < size <= MAX_RESPONSE:
                        raise ValueError("Invalid MCP request size")
                    message = json.loads(self.rfile.read(size))
                    call_id = message.get("id")
                    if message.get("jsonrpc") != "2.0":
                        raise ValueError("Invalid JSON-RPC version")
                    if "id" not in message and message.get("method", "").startswith("notifications/"):
                        self.send_response(202)
                        self.end_headers()
                        return
                    result = self.dispatch(message)
                    payload = {"result": result}
                except (ValueError, KeyError, AttributeError, TypeError, OSError, http.client.HTTPException):
                    payload = {"error": {"code": -32602, "message": "Unsupported or failed IntelliJ MCP request"}}
                encoded = json.dumps({"jsonrpc": "2.0", "id": call_id, **payload}).encode()
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(encoded)))
                self.end_headers()
                self.wfile.write(encoded)

            def dispatch(self, message):
                method = message["method"]
                if method == "initialize":
                    return {**initialized, "capabilities": {"tools": {}}}
                if method == "ping":
                    return {}
                if method == "tools/list":
                    return {"tools": lint_tools}
                if method != "tools/call":
                    raise ValueError("Unsupported method")
                params = message["params"]
                if params["name"] != "lint_files":
                    raise ValueError("Unsupported tool")
                with lock:
                    if cancelled():
                        raise ValueError("Connection is closing")
                    arguments = params.get("arguments")
                    files = checkout_files(checkout, arguments)
                    return client.request("tools/call", {
                        "name": "lint_files",
                        "arguments": {**arguments, "projectPath": str(checkout), "files": files},
                    })

        with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
            server.timeout = 0.25
            signal.alarm(0)
            print(server.server_port, flush=True)
            while not cancelled():
                server.handle_request()

    return with_idea(checkout, proxy, monitor_owner)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--serve", action="store_true", required=True)
    parser.parse_args()
    checkout = Path.cwd().resolve()
    token = sys.stdin.buffer.readline(128).strip()
    if not re.fullmatch(rb"[a-f0-9]{64}", token):
        return 2
    try:
        serve(checkout, token)
    except (ValueError, OSError, KeyError, TypeError, http.client.HTTPException, subprocess.SubprocessError) as error:
        print(str(error), file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
