"""Exercise cancellation at the process-ownership boundary without IDEA."""

import importlib.util
from pathlib import Path
import signal
import subprocess
import tempfile
import unittest
from unittest.mock import patch


HELPER = Path(__file__).resolve().parents[1] / "opencode/plugins/intellij-mcp.py"
SPEC = importlib.util.spec_from_file_location("intellij_verify", HELPER)
verify = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(verify)


class CancellationTest(unittest.TestCase):
    def test_signals_during_spawn_and_cleanup_leave_no_process_or_state(self):
        launch = subprocess.Popen
        stop = verify.stop
        child = None

        def launch_and_interrupt(_args, **kwargs):
            nonlocal child
            child = launch(["/bin/sleep", "30"], **kwargs)
            signal.raise_signal(signal.SIGTERM)
            return child

        def stop_and_interrupt(process):
            signal.raise_signal(signal.SIGINT)
            stop(process)

        def unexpected_signal(_signum, _frame):
            raise InterruptedError("Signal escaped verification ownership")

        for sig in (signal.SIGTERM, signal.SIGINT):
            self.addCleanup(signal.signal, sig, signal.signal(sig, unexpected_signal))

        with tempfile.TemporaryDirectory() as directory:
            project = Path(directory)
            try:
                with patch.object(verify, "IDEA", Path("/bin/sleep")), \
                     patch.object(verify.subprocess, "Popen", launch_and_interrupt), \
                     patch.object(verify, "stop", stop_and_interrupt), \
                     patch.object(tempfile, "tempdir", directory):
                    with self.assertRaisesRegex(ValueError, "verification was interrupted"):
                        verify.with_idea(project, lambda *_: self.fail("Cancelled launcher became ready"))
                self.assertIsNotNone(child)
                self.assertIsNotNone(child.poll())
                self.assertEqual(list(project.iterdir()), [])
            finally:
                if child is not None and child.poll() is None:
                    child.kill()
                    child.wait()


class CheckoutTest(unittest.TestCase):
    def test_native_call_is_confined_to_checkout_files(self):
        with tempfile.TemporaryDirectory() as directory:
            parent = Path(directory).resolve()
            checkout = parent / "checkout"
            checkout.mkdir()
            (checkout / "Probe.java").touch()
            outside = parent / "Other.kt"
            outside.touch()
            (checkout / "Other.kt").symlink_to(outside)
            self.assertEqual(verify.checkout_files(checkout, {"files": ["Probe.java"]}), ["Probe.java"])
            with self.assertRaises(ValueError):
                verify.checkout_files(checkout, {"projectPath": str(parent), "files": ["Probe.java"]})
            with self.assertRaises(ValueError):
                verify.checkout_files(checkout, {"files": ["Other.kt"]})


if __name__ == "__main__":
    unittest.main()
