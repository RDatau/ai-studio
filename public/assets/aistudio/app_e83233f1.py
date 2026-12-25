"""Steppe 2.0 image upscaling with AyVAE-2D on ZeroGPU."""

import math
import os
import random
import tempfile
import time

os.environ.setdefault("PYTORCH_CUDA_ALLOC_CONF", "expandable_segments:True")

import spaces  # noqa: E402, I001

import gradio as gr  # noqa: E402
import numpy as np  # noqa: E402
import torch  # noqa: E402
import torch.nn.functional as functional  # noqa: E402
from huggingface_hub import hf_hub_download  # noqa: E402
from PIL import Image, ImageOps  # noqa: E402
from steppe.ayvae import load_ayvae  # noqa: E402
from steppe.model import load_upscaler_file  # noqa: E402
from steppe.sampling import UpscaleSettings  # noqa: E402

MAX_PIXELS = 1_500_000
MAX_SIDE = 2560
MAX_SEED = 2**31 - 1
FACTORS = {"2x": 1, "4x (2x → 2x)": 2}
DEFAULT = "500M · One step"
BASE = "500M · Six steps"
VARIANTS = {
    DEFAULT: "500M_1step",
    BASE: "500M_base",
    "100M · One step": "100M_1step",
    "20M · One step": "20M_1step",
}
DECODERS = ["High", "Medium", "Low"]
VAE_PATH = hf_hub_download(
    "TensorForger/AyVAE-2D", "ayvae_2d.safetensors", revision="a06cf7c2d4b01a16217e0e8852e9e7e445c51390"
)
VAE = load_ayvae(VAE_PATH, device="cuda")
UPSCALERS = {}
for label, suffix in VARIANTS.items():
    path = hf_hub_download(
        "TensorForger/Steppe-AyVAE-2D",
        f"steppe_ayvae_2d_{suffix}.safetensors",
        revision="103f0767bc2e12262b6ef3214d6003b29012b51a",
    )
    network = load_upscaler_file(path, resolve_vae=lambda: VAE_PATH)
    network.model.to("cuda")
    UPSCALERS[label] = network


def prepare(image: Image.Image) -> tuple[Image.Image, str]:
    """Preserve meaningful opacity, limit the input size and keep its aspect ratio."""
    image = ImageOps.exif_transpose(image).convert("RGBA")
    if image.getextrema()[3][0] == 255:
        image = image.convert("RGB")
    width, height = image.size
    ratio = min(1.0, math.sqrt(MAX_PIXELS / (width * height)), MAX_SIDE / max(width, height))
    if ratio == 1:
        return image, ""
    size = (max(1, int(width * ratio)), max(1, int(height * ratio)))
    return image.resize(size, Image.Resampling.LANCZOS), f"Resized from {width} × {height} to fit the demo. "


def comparison_preview(image: Image.Image) -> Image.Image:
    """Show alpha edges against a neutral checkerboard, keeping the download transparent."""
    image.thumbnail((2048, 2048), Image.Resampling.LANCZOS)
    if image.mode == "RGB":
        return image
    y, x = np.ogrid[: image.height, : image.width]
    tile = (56 + 24 * ((x // 24 + y // 24) % 2)).astype(np.uint8)
    preview = Image.fromarray(tile).convert("RGB")
    preview.paste(image, mask=image.getchannel("A"))
    return preview


def duration(image=None, scale="2x", *args, **kwargs) -> int:
    if image is None:
        return 20
    area = min(image.width * image.height, MAX_PIXELS)
    return int(18 + area * 4 ** FACTORS.get(scale, 1) / 1e6)


@spaces.GPU(duration=duration)
def upscale(
    image: Image.Image,
    scale: str = "2x",
    hff: float = 0.80,
    guidance: float = 1.0,
    seed: int = 200,
    randomize_seed: bool = True,
    noise_scale: float = 1.0,
    model: str = DEFAULT,
    decoder: str = "High",
    second_hff: float = 0.62,
) -> tuple[tuple[Image.Image, Image.Image], str, int, str]:
    """Upscale an RGB or transparent image with AyVAE and return a comparison and a full-size PNG."""
    if image is None:
        raise gr.Error("Upload an image or choose an example.")
    if model not in UPSCALERS or decoder not in DECODERS or scale not in FACTORS:
        raise gr.Error("Choose a listed model, decoder and scale.")
    seed = random.randint(0, MAX_SEED) if randomize_seed else int(seed)
    started = time.perf_counter()
    image, note = prepare(image)
    width, height = image.size
    alpha = image.mode == "RGBA"
    passes = FACTORS[scale]
    factor = 2**passes
    with torch.inference_mode():
        pixels = torch.from_numpy(np.array(image)).permute(2, 0, 1)[None].float().div_(255)
        pixels = functional.pad(pixels, (0, -width % 8, 0, -height % 8), mode="replicate")
        codes = VAE.encode(pixels[:, :3], pixels[:, 3:] if alpha else None)
        for index, detail in enumerate((hff, second_hff)[:passes]):
            settings = UpscaleSettings(
                hff=None if detail < 0 else float(detail),
                guidance=float(guidance),
                noise_scale=None if noise_scale < 0 else float(noise_scale),
                seed=seed + index,
            )
            codes = UPSCALERS[model].upscale(codes, settings, device="cuda")
        output = VAE.decode_image(codes, effort=decoder.lower(), decode_alpha=alpha, output_device="cpu")
        array = output[0, : height * factor, : width * factor].mul_(255).round_().byte().numpy()
        result = Image.fromarray(array)
    with tempfile.NamedTemporaryFile(prefix="steppe-", suffix=".png", delete=False) as file:
        result.save(file, format="PNG", compress_level=2)
    status = (
        f"{note}**{width} × {height} → {result.width} × {result.height}** · "
        f"{result.mode} · {time.perf_counter() - started:.1f} s · Seed {seed}"
    )
    if alpha:
        status += " · The checkerboard appears only in the preview."
    baseline = image.resize(result.size, Image.Resampling.BICUBIC)
    return (comparison_preview(baseline), comparison_preview(result)), file.name, seed, status


INTRO = """
# Steppe 2.0
Upscale a photo, illustration or transparent PNG. AyVAE encodes the image once. Steppe doubles the
resolution in one pass or chains two passes for 4×, then AyVAE decodes the final image.

[Comparison gallery](https://huggingface.co/spaces/TensorForger/Steppe-2-Gallery) ·
[Steppe 2 collection](https://huggingface.co/collections/TensorForger/steppe-2-6b28d25d42795f912a66bdd2) ·
[Upscalers](https://huggingface.co/TensorForger/Steppe-AyVAE-2D) ·
[AyVAE](https://huggingface.co/TensorForger/AyVAE-2D) ·
[ComfyUI](https://github.com/TensorForger/ComfyUI-Steppe)
"""
CSS = "#col-container { max-width: 1240px; margin: 0 auto; }"
EXAMPLES = [
    ["examples/" + name + ".png", factor, variant, 200, False]
    for name, factor, variant in (
        ("steppe_fox", "2x", DEFAULT),
        ("steppe_poster", "4x (2x → 2x)", BASE),
        ("steppe_dragon", "4x (2x → 2x)", DEFAULT),
        ("steppe_koi", "4x (2x → 2x)", BASE),
        ("cat", "4x (2x → 2x)", DEFAULT),
        ("portrait", "2x", DEFAULT),
        ("anime", "4x (2x → 2x)", DEFAULT),
        ("cloth", "2x", BASE),
        ("leaves", "2x", DEFAULT),
    )
]
with gr.Blocks(title="Steppe 2.0 · Image upscaler", delete_cache=(3600, 3600)) as demo:
    with gr.Column(elem_id="col-container"):
        gr.Markdown(INTRO)
        with gr.Row():
            with gr.Column(scale=2):
                image_input = gr.Image(
                    label="Input · RGB or RGBA", type="pil", format="png", image_mode=None, height=360
                )
                scale = gr.Radio(list(FACTORS), value="2x", label="Upscale")
                model = gr.Dropdown(list(VARIANTS), value=DEFAULT, label="Steppe-AyVAE-2D")
                run = gr.Button("Upscale", variant="primary")
                with gr.Accordion("Settings", open=False):
                    decoder = gr.Radio(DECODERS, value="High", label="AyVAE decoder")
                    hff = gr.Slider(
                        -1,
                        1,
                        value=0.80,
                        step=0.01,
                        label="Detail · HFF",
                        info="Below zero lets the model decide.",
                    )
                    second = gr.Slider(-1, 1, value=0.62, step=0.01, label="Second pass HFF · 4× only")
                    guidance = gr.Slider(
                        1,
                        3,
                        value=1,
                        step=0.1,
                        label="Guidance",
                        info="Higher values emphasize the requested detail.",
                    )
                    noise = gr.Slider(0, 2, value=1, step=0.05, label="Noise scale")
                    with gr.Row():
                        seed = gr.Number(label="Seed", value=200, precision=0, minimum=0, maximum=MAX_SEED)
                        randomize = gr.Checkbox(label="Randomize seed", value=True)
                gr.Markdown("Larger inputs are resized to fit 1.5 MP and 2,560 px per side.")
            with gr.Column(scale=3):
                comparison = gr.ImageSlider(
                    label="Bicubic ↔ Steppe · Preview", type="pil", format="png", height=545
                )
                status = gr.Markdown()
                download = gr.File(label="Full-resolution PNG")
        gr.Examples(
            examples=EXAMPLES,
            inputs=[image_input, scale, model, seed, randomize],
            visible_columns=[0, 1, 2],
            cache_examples=False,
            label="Choose an example, then press Upscale",
        )
    run.click(
        upscale,
        inputs=[image_input, scale, hff, guidance, seed, randomize, noise, model, decoder, second],
        outputs=[comparison, download, seed, status],
        api_name="upscale",
    )

if __name__ == "__main__":
    demo.launch(theme=gr.themes.Citrus(), css=CSS, mcp_server=True)
