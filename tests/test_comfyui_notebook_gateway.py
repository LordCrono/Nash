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
        self.assertNotIn(r"\nfrom http.server", match.group(1))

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
            if name == "NASH_ComfyUI_Colab.ipynb":
                self.assertEqual(embedded, expected_gateway, f"{name} gateway must match the repository source")
            else:
                # Kaggle's notebook gateway intentionally adds authenticated image-upload support.
                self.assertIn("MAX_UPLOAD = 20_000_000", embedded)
                self.assertIn("MAX_RESPONSE = 60_000_000", embedded)
                self.assertIn('if route.path == "/upload/image":', embedded)
            self.assertIn('Path(os.path.join(WORK, "nash-comfyui-auth-gateway.py"))', code)
            self.assertNotIn("raw.githubusercontent.com", code, f"{name} must not require public access to the private repository")
            embedded_sources.append(embedded)
        self.assertTrue(all("ThreadingHTTPServer" in source for source in embedded_sources))
        self.assertTrue(all("hmac.compare_digest" in source for source in embedded_sources))


    def test_kaggle_image_notebook_preserves_cuda_runtime(self):
        notebook = json.loads((ROOT / "notebooks" / "NASH_ComfyUI_Kaggle.ipynb").read_text(encoding="utf-8"))
        cell = notebook["cells"][2]
        source = "".join(cell.get("source", [])) if isinstance(cell.get("source", []), list) else cell.get("source", "")
        tree = ast.parse(source)
        protected_assignment = next(
            node for node in ast.walk(tree)
            if isinstance(node, ast.Assign)
            and any(isinstance(target, ast.Name) and target.id == "protected" for target in node.targets)
        )
        protected_pattern = re.compile(ast.literal_eval(protected_assignment.value.args[0]), re.I)
        protected_names = ["torch", "torch==2.0", "torchvision", "torchaudio>=2", "xformers", "triton"]
        safe_names = ["numpy==1.2", "requests>=2", "pillow"]
        self.assertTrue(all(protected_pattern.match(name) for name in protected_names))
        self.assertFalse(any(protected_pattern.match(name) for name in safe_names))
        requirements_lines = protected_names + safe_names
        filtered_lines = [line for line in requirements_lines if not protected_pattern.match(line)]
        self.assertEqual(filtered_lines, safe_names)
        self.assertIn("safe_requirements", source)
        self.assertIn('subprocess.run([sys.executable, "-c", cuda_check], check=True)', source)
        self.assertIn("torch.cuda.is_available()", source)


if __name__ == "__main__":
    unittest.main()
