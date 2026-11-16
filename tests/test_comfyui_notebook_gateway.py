import json
import re
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


class ComfyUINotebookGatewayTests(unittest.TestCase):
    def test_colab_and_kaggle_use_the_same_versioned_gateway_source(self):
        refs = []
        for name in ("NASH_ComfyUI_Colab.ipynb", "NASH_ComfyUI_Kaggle.ipynb"):
            notebook = json.loads((ROOT / "notebooks" / name).read_text(encoding="utf-8"))
            code = "\n".join(
                "\n".join(cell.get("source", []))
                for cell in notebook.get("cells", [])
                if cell.get("cell_type") == "code"
            )
            match = re.search(
                r"https://raw\.githubusercontent\.com/LordCrono/Nash/([0-9a-f]{40})/scripts/comfyui_auth_gateway\.py",
                code,
            )
            self.assertIsNotNone(match, f"{name} must fetch the shared gateway from a pinned commit")
            self.assertIn("gateway_source.raise_for_status()", code)
            self.assertIn("Path(os.path.join(WORK, \"nash-comfyui-auth-gateway.py\"))", code) if name == "NASH_ComfyUI_Kaggle.ipynb" else self.assertIn('Path("/content/nash-comfyui-auth-gateway.py").write_bytes(gateway_source.content)', code)
            refs.append(match.group(1))
            if name == "NASH_ComfyUI_Kaggle.ipynb":
                self.assertNotIn("/content/", code, "Kaggle notebook must not use the Colab filesystem")
                self.assertIn('Path(os.path.join(WORK, "nash-comfyui-auth-gateway.py"))', code)
                self.assertIn('os.path.join(WORK, "nash-comfyui-auth-gateway.py")', code)
        self.assertEqual(refs[0], refs[1], "Colab and Kaggle must use the same gateway revision")


if __name__ == "__main__":
    unittest.main()
