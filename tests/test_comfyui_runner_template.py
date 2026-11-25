from pathlib import Path
import unittest


ROOT = Path(__file__).resolve().parents[1]


class ComfyUIRunnerTemplateTests(unittest.TestCase):
    def test_worker_serves_the_public_runner_asset(self):
        worker = (ROOT / "src" / "index.js").read_text(encoding="utf-8")
        self.assertIn(
            'new URL("/nash_kaggle_comfyui_runner.py", origin)',
            worker,
        )

    def test_served_runner_is_valid_python_and_uses_the_lcm_profile(self):
        runner_path = ROOT / "public" / "nash_kaggle_comfyui_runner.py"
        source = runner_path.read_text(encoding="utf-8")

        # Compile without executing the template or importing runtime dependencies.
        compile(source, str(runner_path), "exec")

        self.assertEqual(source.count("__NASH_RUNNER_CONFIG_JSON__"), 1)
        self.assertIn("DreamShaper8_LCM.safetensors", source)
        self.assertIn("MODEL_MIN_BYTES = 2_000_000_000", source)
        self.assertIn("MODEL.stat().st_size < MODEL_MIN_BYTES", source)
        self.assertIn('if "T4" not in gpu_name.upper():', source)
        self.assertNotIn("sd_xl_base_1.0.safetensors", source)

    def test_worker_pins_the_kaggle_request_to_the_free_t4(self):
        adapter = (ROOT / "src" / "kaggle-runner.js").read_text(encoding="utf-8")
        self.assertIn('machineShape: input.machineShape || "NvidiaTeslaT4"', adapter)

    def test_ci_compiles_the_same_runner_asset_used_by_worker(self):
        workflow = (
            ROOT / ".github" / "workflows" / "nash-ci.yml"
        ).read_text(encoding="utf-8")
        self.assertIn("public/nash_kaggle_comfyui_runner.py", workflow)


if __name__ == "__main__":
    unittest.main()
