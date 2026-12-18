"""One-shot client for the installed macOS IntelliJ IDEA headless MCP server."""

import argparse
import http.client
import json
import os
from pathlib import Path
import re
import signal
import subprocess
import tempfile
import time


IDEA = Path("/Applications/IntelliJ IDEA.app/Contents/MacOS/idea")
PROTOCOL = "2025-03-26"
MAX_RESPONSE = 4 * 1024 * 1024


def project_files(project_arg, file_args):
    checkout = Path.cwd().resolve()
    project = (checkout / project_arg).resolve(strict=True)
    if not project.is_dir() or not project.is_relative_to(checkout):
        raise ValueError("Project must be a directory inside the current checkout")
    files = []
    for argument in file_args:
        relative = Path(argument)
        file = (project / relative).resolve(strict=True)
        if (relative.is_absolute() or not file.is_relative_to(project)
                or not file.is_file() or file.suffix not in {".java", ".kt", ".kts"}):
            raise ValueError(f"Expected a Kotlin or Java file within the project: {argument}")
        files.append(file.relative_to(project).as_posix())
    return project, list(dict.fromkeys(files))


def await_port(process, log):
    while process.poll() is None:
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
    raise ValueError(f"IDEA exited before MCP was ready (exit {process.returncode})")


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
    try:
        process.wait(timeout=5)
    except subprocess.TimeoutExpired:
        pass
    try:
        os.killpg(process.pid, signal.SIGKILL)
    except ProcessLookupError:
        pass
    process.wait()


def inspect(project, files):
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
        with tempfile.TemporaryDirectory(prefix="intellij-verify-") as temporary:
            state = Path(temporary).resolve()
            properties = state / "idea.properties"
            properties.write_text("".join(
                f"idea.{name}.path={state / name}\n" for name in ("config", "system", "plugins", "log")
            ))
            # Do not forward session credentials or user-specific IDEA overrides.
            env = {name: os.environ[name] for name in ("HOME", "PATH", "LANG", "TMPDIR") if name in os.environ}
            env["IDEA_PROPERTIES"] = str(properties)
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
                    "clientInfo": {"name": "intellij-verify", "version": "1"},
                })
                if initialized.get("protocolVersion") != PROTOCOL:
                    raise ValueError("Unsupported IDEA MCP protocol version")
                client.request("notifications/initialized", {}, notification=True)
                return client.request("tools/call", {
                    "name": "lint_files", "arguments": {"projectPath": str(project), "files": files},
                })
            finally:
                signal.alarm(0)
                if process is not None:
                    owned_process, process = process, None
                    stop(owned_process)
    finally:
        for sig, previous in handlers.items():
            signal.signal(sig, previous)
        check_cancellation()


def diagnostics(result, files):
    if result.get("isError") is not False:
        raise ValueError("IDEA did not return a successful lint_files result")
    items = result.get("structuredContent", {}).get("items")
    if not isinstance(items, list):
        raise ValueError("IDEA lint_files returned no structured file results")

    by_file = {}
    for item in items:
        file = item["filePath"]
        if file not in files or file in by_file:
            raise ValueError("IDEA lint_files returned an unexpected or duplicate file")
        by_file[file] = item

    findings = []
    incomplete = []
    for file in files:
        item = by_file.get(file)
        if item is None:
            incomplete.append({"file": file, "reason": "IDEA omitted the file"})
            continue
        if item.get("notAnalyzedReason") or not isinstance(item.get("problems"), list):
            incomplete.append({"file": file, "reason": item.get("notAnalyzedReason")
                               or "IDEA returned no diagnostics list"})
            continue
        for problem in item["problems"]:
            if not isinstance(problem.get("severity"), str) or not isinstance(problem.get("description"), str):
                raise ValueError("IDEA lint_files returned an invalid diagnostic")
            findings.append({"file": file, **{key: problem[key] for key in
                             ("severity", "description", "line", "column", "inspectionId") if key in problem}})
    return {"status": "incomplete" if incomplete else "complete",
            "diagnostics": findings, "incompleteFiles": incomplete}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project", default=".")
    parser.add_argument("files", nargs="+")
    args = parser.parse_args()
    output = {}
    try:
        project, files = project_files(args.project, args.files)
        output.update(project=str(project), files=files)
        output.update(diagnostics(inspect(project, files), files))
    except (ValueError, OSError, RuntimeError, TypeError, KeyError, AttributeError, http.client.HTTPException,
            subprocess.SubprocessError) as error:
        output.update(status="incomplete", reason=str(error))
    print(json.dumps(output, indent=2))
    return 0 if output["status"] == "complete" else 2


if __name__ == "__main__":
    raise SystemExit(main())
