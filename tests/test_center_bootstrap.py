"""Exercise the control center's isolated import without starting an engine."""
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


APP = Path(__file__).resolve().parents[1] / "Mistral-5-Nano-Fast"


class CenterBootstrapTests(unittest.TestCase):
    def test_isolated_host_import_and_context(self):
        # Run from an unrelated folder without PYTHONPATH or site initialization.
        probe = """
from pathlib import Path
import runpy, sys
from unittest.mock import patch
path = Path(sys.argv[1])
host = runpy.run_path(str(path), run_name='center_bootstrap_test')
assert Path(sys.modules['m5_admission'].__file__).resolve() == path.with_name('m5_admission.py')
assert Path(sys.modules['web'].__file__).resolve() == path.parents[1] / 'web.py'
import runtime
with patch.object(runtime, 'APP', Path.cwd()), patch.object(runtime, 'OwnedJob'):
    for size in (131072, 1048576):
        status = runtime.Engine(context=size).status()
        assert status['context_length'] == status['context'] == size
"""
        with tempfile.TemporaryDirectory() as cwd:
            result = subprocess.run(
                [sys.executable, "-I", "-B", "-S", "-u", "-X", "utf8", "-c", probe,
                 str(APP / "center" / "host_code.py")],
                cwd=cwd, capture_output=True, text=True, encoding="utf-8", timeout=15)
        self.assertEqual(result.returncode, 0, result.stderr)
