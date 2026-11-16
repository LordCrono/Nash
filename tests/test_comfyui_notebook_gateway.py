import ast
import json
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


class ComfyUINotebookExecutionTests(unittest.TestCase):
    def test_colab_and_kaggle_code_cells_are_valid_python_or_magics(self):
        for name in ("NASH_ComfyUI_Colab.ipynb", "NASH_ComfyUI_Kaggle.ipynb"):
            notebook = json.loads((ROOT / "notebooks" / name).read_text(encoding="utf-8"))
            for index, cell in enumerate(notebook.get("cells", [])):
                if cell.get("cell_type") != "code":
                    continue
                source = "".join(cell.get("source", []))
                # IPython magics are valid notebook syntax but not Python AST syntax.
                if source.lstrip().startswith("%cd ") or source.lstrip().startswith("!"):
                    continue
                ast.parse(source, filename=f"{name}:cell-{index}")

    def test_comfyui_is_loopback_only_and_does_not_create_public_tunnels(self):
        for name in ("NASH_ComfyUI_Colab.ipynb", "NASH_ComfyUI_Kaggle.ipynb"):
            notebook = json.loads((ROOT / "notebooks" / name).read_text(encoding="utf-8"))
            code = "\n".join(
                "".join(cell.get("source", []))
                for cell in notebook.get("cells", [])
                if cell.get("cell_type") == "code"
            )
            self.assertIn('COMFY_LOCAL_URL = "http://127.0.0.1:8188"', code)
            self.assertIn('"--listen", "127.0.0.1"', code)
            self.assertIn('requests.post(COMFY_LOCAL_URL + "/prompt"', code)
            self.assertIn('requests.get(COMFY_LOCAL_URL + "/view"', code)
            self.assertIn('display(Image(data=result.content))', code)
            self.assertNotIn("trycloudflare.com", code)
            self.assertNotIn("cloudflared", code)
            self.assertNotIn("public_url", code)
            self.assertNotIn("gateway_token", code)

    def test_image_result_is_validated_as_png(self):
        notebook = json.loads((ROOT / "notebooks" / "NASH_ComfyUI_Colab.ipynb").read_text(encoding="utf-8"))
        image_cell = "".join(notebook["cells"][6].get("source", []))
        self.assertIn('result.content.startswith(b"\\x89PNG\\r\\n\\x1a\\n")', image_cell)
        self.assertIn('NASH_first_image.png', image_cell)


if __name__ == "__main__":
    unittest.main()
