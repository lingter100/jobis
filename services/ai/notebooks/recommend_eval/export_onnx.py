"""EXP-0038: 크로스 인코더 리랭커를 ONNX로 내보내고 int8 동적 양자화한다 (로컬 CPU).

uv run --no-project --with torch --with transformers --with onnx --with onnxruntime --with sentencepiece \
  python export_onnx.py --model <체크포인트 또는 허브 이름> --out <폴더> [--keep-layers 6]
- <폴더>/model.onnx(fp32), model.int8.onnx(동적 양자화 QInt8), tokenizer.json 등 토크나이저 파일을 쓴다.
- 서비스는 onnxruntime + tokenizers(fastembed 의존성)만으로 읽을 수 있다. torch는 변환 때만 쓴다.
- --keep-layers는 학습 없는 모델로 층 수별 지연만 미리 잴 때 쓴다(학습한 체크포인트는 이미 층이 줄어 있다).
"""
import argparse
from pathlib import Path


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--keep-layers", type=int)
    a = ap.parse_args()
    import torch
    from onnxruntime.quantization import QuantType, quantize_dynamic
    from transformers import AutoModelForSequenceClassification, AutoTokenizer
    tok = AutoTokenizer.from_pretrained(a.model)
    model = AutoModelForSequenceClassification.from_pretrained(a.model, num_labels=1).eval()
    if a.keep_layers:
        encoder = model.base_model.encoder
        encoder.layer = torch.nn.ModuleList(list(encoder.layer)[:a.keep_layers])
        model.config.num_hidden_layers = a.keep_layers
    a.out.mkdir(parents=True, exist_ok=True)
    tok.save_pretrained(a.out)
    sample = tok(["질의"], ["문서"], return_tensors="pt")
    names = [k for k in ("input_ids", "attention_mask", "token_type_ids") if k in sample]
    dyn = {k: {0: "batch", 1: "seq"} for k in names}
    torch.onnx.export(model, tuple(sample[k] for k in names), a.out / "model.onnx", input_names=names,
                      output_names=["logits"], dynamic_axes={**dyn, "logits": {0: "batch"}}, opset_version=17,
                      dynamo=False)
    quantize_dynamic(a.out / "model.onnx", a.out / "model.int8.onnx", weight_type=QuantType.QInt8)
    for f in ("model.onnx", "model.int8.onnx"):
        print(f, round((a.out / f).stat().st_size / 1e6, 1), "MB")


if __name__ == "__main__":
    main()
