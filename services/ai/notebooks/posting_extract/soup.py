"""같은 기본 모델에서 학습한 병합 모델 여러 개의 가중치를 평균한다 (Model Soup, Wortsman et al. 2022, EXP-0011).

python soup.py --models ckpt/a/merged ckpt/b/merged --out ckpt/soup/merged
설정·토크나이저 파일은 첫 모델에서 복사한다. 출력 폴더가 있으면 멈춘다.
"""
import argparse
import json
import shutil
from pathlib import Path

import torch
from safetensors.torch import load_file, save_file


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--models", type=Path, nargs="+", required=True)
    ap.add_argument("--out", type=Path, required=True)
    a = ap.parse_args()
    assert len(a.models) >= 2 and not a.out.exists(), "모델 2개 이상, 새 출력 폴더만"
    shards = sorted(p.name for p in a.models[0].glob("*.safetensors"))
    for m in a.models[1:]:
        assert sorted(p.name for p in m.glob("*.safetensors")) == shards, f"샤드 구성이 다름: {m}"
    a.out.mkdir(parents=True)
    for f in a.models[0].iterdir():
        if f.suffix != ".safetensors":
            shutil.copy2(f, a.out / f.name)
    for name in shards:
        tensors = [load_file(str(m / name)) for m in a.models]
        avg = {}
        for k, t in tensors[0].items():
            if t.is_floating_point():
                avg[k] = (sum(x[k].float() for x in tensors) / len(tensors)).to(t.dtype)
            else:
                avg[k] = t
        save_file(avg, str(a.out / name), metadata={"format": "pt"})
        print(f"[soup] {name} {len(avg)}개 텐서", flush=True)
    (a.out / "soup_info.json").write_text(json.dumps({"models": [str(m) for m in a.models]}, ensure_ascii=False))
    print("[soup] DONE", flush=True)


if __name__ == "__main__":
    main()
