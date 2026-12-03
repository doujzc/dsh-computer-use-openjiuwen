import io
import os
from pathlib import Path
import subprocess
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

import health_probe


class HealthProbeTest(unittest.TestCase):
    def test_discovers_a_visible_window_without_reading_or_launching_apps(self):
        computer = Mock()
        computer.list_apps.return_value = [
            SimpleNamespace(display_name=name, is_running=running)
            for name, running in [('Installed', False), ('Visible', True), ('Conversation', True)]
        ]
        computer.list_windows.return_value.windows = [SimpleNamespace(app_id=9, window_ref=3, app_is_foreground=False)]
        with patch.object(sys, 'platform', 'darwin'):
            target = health_probe.choose_window(computer, 'Conversation')
        self.assertEqual(target, {'app': 9, 'window': 3, 'previewName': 'Conversation'})
        computer.list_windows.assert_called_once_with(app_name='Conversation')
        computer.app.assert_not_called()

    def test_a_number_in_untrusted_window_text_is_not_ax_evidence(self):
        computer = Mock()
        observation = computer.app.return_value.read.return_value
        observation.text = 'Window 2: Example\n13 button an unbound number'
        observation.read_details.side_effect = ValueError('element was not captured')
        target = {'app': 8, 'window': 2}
        self.assertIsNone(health_probe.check(computer, {'operation': 'accessibility', 'target': target}))
        observation.read_details.assert_called_once_with(element=13, length=1)
        computer.app.return_value.read.assert_called_once_with(window=2, full=True, view='tree')

        observation.read_details.side_effect = None
        observation.read_details.return_value.total = 100
        self.assertEqual(health_probe.check(computer, {'operation': 'accessibility', 'target': target}), 13)
        self.assertTrue(health_probe.check(computer, {'operation': 'screenshot', 'target': target}))
        computer.app.return_value.read.assert_called_with(window=2, full=True, view='image')
        computer.read.assert_not_called()

    def test_decodes_delivered_images_and_rejects_corrupt_content(self):
        try:
            from PIL import Image
        except ImportError:
            self.skipTest('image decoding runs with the SDK runtime containing Pillow')
        script = str(Path(health_probe.__file__))
        for fmt in ('PNG', 'JPEG'):
            with self.subTest(fmt=fmt), io.BytesIO() as output:
                Image.new('RGB', (7, 5)).save(output, format=fmt)
                pixels = output.getvalue()
                command = [sys.executable, '-I', script, fmt]
                self.assertEqual(subprocess.check_output(command, input=pixels).decode().strip(), '7 × 5')
                legacy_console = subprocess.check_output([sys.executable, script, fmt], input=pixels,
                                                          env={**os.environ, 'PYTHONIOENCODING': 'cp1252'})
                self.assertEqual(legacy_console.decode('utf-8').strip(), '7 × 5')
                broken = subprocess.run(command, input=pixels[:len(pixels) // 2], capture_output=True)
                self.assertNotEqual(broken.returncode, 0)
