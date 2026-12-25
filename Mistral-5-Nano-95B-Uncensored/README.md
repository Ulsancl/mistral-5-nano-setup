---
license: other
license_name: mistral-5-ecosystem-open-weight-license
license_link: https://huggingface.co/mistralai/NemoChonk-Nano-95B-A7B-Preview/blob/main/LICENSE.md
base_model: OpenUncensored/NemoChonk-Nano-95B-A7B-Uncensored
tags:
  - gguf
  - quantized
  - apex
  - moe
  - mixture-of-experts
---

<!-- apex-banner-v2 -->
<div style="background-color: #f59e0b; color: white; padding: 20px; border-radius: 10px; text-align: center; margin: 20px 0;">
<h2 style="color: white; margin: 0 0 10px 0;">⚡ Each donation = another big MoE quantized</h2>
<p style="font-size: 18px; margin: 0 0 15px 0;">I host <b>30+ free APEX MoE quantizations</b> as independent research. My only local hardware is an <b>NVIDIA DGX Spark</b> (122 GB unified memory), enough for ~30-50B-class MoEs, but <b>bigger ones (200B+) require rented compute</b> on H100/H200/Blackwell, typically $20-100 per quant.<br>If APEX quants are useful to you, your support directly funds those bigger runs.</p>
<p style="font-size: 20px; margin: 0;">
<a href="https://www.patreon.com/cw/mudler" style="color: white; text-decoration: underline;">🎉 Patreon (Monthly)</a> &nbsp;|&nbsp;
<a href="https://www.buymeacoffee.com/mudler" style="color: white; text-decoration: underline;">☕ Buy Me a Coffee</a> &nbsp;|&nbsp;
<a href="https://github.com/sponsors/mudler" style="color: white; text-decoration: underline;">⭐ GitHub Sponsors</a>
</p>
</div>

# NemoChonk-Nano-95B-A7B-Uncensored APEX GGUF

APEX quantizations of [OpenUncensored/NemoChonk-Nano-95B-A7B-Uncensored](https://huggingface.co/OpenUncensored/NemoChonk-Nano-95B-A7B-Uncensored) (revision `ebe02149`), a version of [mistralai/NemoChonk-Nano-95B-A7B-Preview](https://huggingface.co/mistralai/NemoChonk-Nano-95B-A7B-Preview) with its refusals removed.

**Brought to you by the [LocalAI](https://github.com/mudler/LocalAI) team** | [APEX Project](https://github.com/localai-org/apex-quant)

**Unevaluated preview.** No benchmark run has been done. The checks below are small and are not an evaluation.

## Before you use it

- The refusal removal (abliteration by directional ablation) is the work of [OpenUncensored](https://huggingface.co/OpenUncensored/NemoChonk-Nano-95B-A7B-Uncensored), not of the LocalAI team. Their model card describes the method and their own results, measured on the unquantized model in vLLM. Those results are not measurements of these files.
- **Refusals and safeguards were not tested on these files.** Expect the model to follow requests that the original model declines. Their card does not say that any safety behaviour was kept. Do not put it in front of users without your own moderation.

The files were converted with llama.cpp at commit [`80ca635e1`](https://github.com/ggml-org/llama.cpp/commit/80ca635e13fe0baadbb82861e5937b0400ce7ba2) (pull request [#35028](https://github.com/ggml-org/llama.cpp/pull/35028)). Use that commit or later.

Compared tensor by tensor with a conversion of the base model, 72 dense tensors in blocks 8 to 35 differ. All routed expert tensors, the vision projector and the draft model are identical.

## Files

| File | Size | Experts | Importance matrix |
|---|---|---|---|
| NemoChonk-Nano-95B-A7B-Uncensored-APEX-I-Quality.gguf | 52.88 GB | MXFP4, copied | yes |
| NemoChonk-Nano-95B-A7B-Uncensored-APEX-I-Balanced.gguf | 51.92 GB | MXFP4, copied | yes |
| NemoChonk-Nano-95B-A7B-Uncensored-APEX-I-Compact.gguf | 46.21 GB | MXFP4 outer layers, Q3_K middle | yes |
| NemoChonk-Nano-95B-A7B-Uncensored-APEX-I-Mini.gguf | 39.51 GB | Q3_K outer layers, IQ3_XXS middle | yes |
| NemoChonk-Nano-95B-A7B-Uncensored-APEX-Quality.gguf | 52.88 GB | MXFP4, copied | no |
| NemoChonk-Nano-95B-A7B-Uncensored-APEX-Balanced.gguf | 51.92 GB | MXFP4, copied | no |
| NemoChonk-Nano-95B-A7B-Uncensored-APEX-Compact.gguf | 46.21 GB | MXFP4 outer layers, Q3_K middle | no |
| mmproj-NemoChonk-Nano-95B-A7B-Preview-BF16.gguf | 3.38 GB | vision projector, same as the base model | - |
| mtp-NemoChonk-Nano-95B-A7B-Preview.gguf | 5.11 GB | multi-token prediction draft, same as the base model | - |

There is no plain Mini: llama.cpp does not quantize to IQ3_XXS without an importance matrix.

The importance matrix was computed for these weights, on diverse calibration data (chat, code, reasoning, tool-calling, agentic traces, Wikipedia).

## Quick check

Perplexity and KL divergence on 40 chunks of wikitext-2 at context 512. The reference has MXFP4 experts and BF16 dense weights.

| File | PPL | Mean KLD to reference |
|---|---|---|
| reference (not published) | 6.13 | 0 |
| I-Quality | 6.16 | 0.045 |
| I-Balanced | 6.11 | 0.048 |
| I-Compact | 6.27 | 0.071 |
| I-Mini | 6.72 | 0.133 |
| Quality | 6.13 | 0.046 |
| Balanced | 6.16 | 0.050 |
| Compact | 6.34 | 0.079 |

The standard error of each PPL value is about 0.15.

Each of the seven tiers found three facts placed in a prompt of about 28,000 tokens and answered ordinary chat prompts coherently through the built-in chat template. Longer contexts were not tested. The models reason before they answer, so give them room: a short code question needed about 500 tokens with Compact.

The vision projector and the draft model are the files from the base conversion. They were checked with the base model, where the draft model gave correct output but made generation **slower**. They were not checked again with these tiers.

## How the tiers are built

The source checkpoint stores the routed experts in 4-bit MXFP4, and they are most of the model. APEX (Adaptive Precision for EXpert Models) assigns precision by tensor role and layer position. For this model:

- The Quality and Balanced tiers copy the MXFP4 experts bit for bit and quantize only the dense weights.
- Compact and Mini quantize some or all experts a second time, which adds error on top of the 4-bit source.

## Usage

```bash
llama-server -m NemoChonk-Nano-95B-A7B-Uncensored-APEX-I-Quality.gguf --jinja -ngl 99 -c 32768

# with images
llama-server -m NemoChonk-Nano-95B-A7B-Uncensored-APEX-I-Quality.gguf --mmproj mmproj-NemoChonk-Nano-95B-A7B-Preview-BF16.gguf --jinja -ngl 99

# with the draft model
llama-server -m NemoChonk-Nano-95B-A7B-Uncensored-APEX-I-Quality.gguf -md mtp-NemoChonk-Nano-95B-A7B-Preview.gguf --spec-type draft-mtp --jinja -ngl 99
```

## License

[Mistral 5 Ecosystem Open-Weight License](https://huggingface.co/mistralai/NemoChonk-Nano-95B-A7B-Preview/blob/main/LICENSE.md), the same as the base model. It is not Apache 2.0. Model-as-a-Service businesses and organizations with more than 1 billion US dollars of annual revenue need a separate agreement with Mistral.

## Credits

Base model by Mistral AI. Refusal removal by [OpenUncensored](https://huggingface.co/OpenUncensored/NemoChonk-Nano-95B-A7B-Uncensored). llama.cpp support by the pull request authors and the ggml-org contributors. Quantized by the LocalAI team.
