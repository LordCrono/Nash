import ast
import json
import re
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


class ComfyUINotebookGatewayTests(unittest.TestCase):
    def test_kaggle_quality_notebook_embedded_gateway_is_valid_python(self):
        notebook = json.loads((ROOT / "notebooks" / "NASH_ComfyUI_Kaggle_Quality.ipynb").read_text(encoding="utf-8"))
        cell = notebook["cells"][4]
        source = "".join(cell.get("source", [])) if isinstance(cell.get("source", []), list) else cell.get("source", "")
        match = re.search(r"gateway_code\s*=\s*'''(.*?)'''", source, re.DOTALL)
        self.assertIsNotNone(match, "Kaggle quality notebook must embed gateway source")
        ast.parse(match.group(1))
        self.assertIn("ThreadingHTTPServer", match.group(1))
        self.assertNotIn(r"\\nfrom http.server", match.group(1))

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
