import ast
import json
import re
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


class ComfyUINotebookGatewayTests(unittest.TestCase):
    def test_startup_and_png_smoke_test_cells_are_valid_python(self):
        for name in ("NASH_ComfyUI_Colab.ipynb", "NASH_ComfyUI_Kaggle.ipynb"):
            notebook = json.loads((ROOT / "notebooks" / name).read_text(encoding="utf-8"))
            for index in (5, 6, 7):
                cell = notebook["cells"][index]
                source = cell.get("source", [])
                code = "".join(source) if isinstance(source, list) else source
                compile(code, f"{name}:cell-{index}", "exec")
            startup = "".join(notebook["cells"][5].get("source", []))
            smoke = "".join(notebook["cells"][6].get("source", []))
            self.assertIn('route.path == "/upload/image"', startup)
            self.assertIn('re.search(r"https://[a-z0-9-]+\\.trycloudflare\\.com"', startup)
            self.assertIn('startswith(b"\\x89PNG\\r\\n\\x1a\\n")', smoke)

    def test_colab_and_kaggle_embed_the_same_authenticated_gateway_source(self):
        expected_gateway = (ROOT / "scripts" / "comfyui_auth_gateway.py").read_text(encoding="utf-8")
        embedded_sources = []
        for name in ("NASH_ComfyUI_Colab.ipynb", "NASH_ComfyUI_Kaggle.ipynb"):
            notebook = json.loads((ROOT / "notebooks" / name).read_text(encoding="utf-8"))
            code = "\n".join(
                "".join(cell.get("source", [])) if isinstance(cell.get("source", []), list) else cell.get("source", "")
                for cell in notebook.get("cells", [])
                if cell.get("cell_type") == "code"
            )
            match = re.search(r'gateway_code\s*=\s*("(?:\\.|[^"\\])*")', code)
            self.assertIsNotNone(match, f"{name} must embed the authenticated gateway source")
            embedded = ast.literal_eval(match.group(1))
            self.assertEqual(embedded, expected_gateway, f"{name} gateway must match the repository source")
            self.assertIn('Path(os.path.join(WORK, "nash-comfyui-auth-gateway.py"))', code)
            self.assertNotIn("raw.githubusercontent.com", code, f"{name} must not require public access to the private repository")
            embedded_sources.append(embedded)
        self.assertEqual(embedded_sources[0], embedded_sources[1])


if __name__ == "__main__":
    unittest.main()
