import hashlib
import json

import pytest

from modeling.form_agent.matching import messages
from modeling.form_agent.selection_train import validate_training_rows


def test_training_rejects_target_tampering_and_split_leakage():
    def example(split):
        candidates = [{"material_ref": "m-1"}]
        chat = messages({"label": split}, candidates)
        return {"id": split, "family": split, "split": split, "field": {"label": split},
                "candidates": candidates, "messages": chat, "gold": "m-1",
                "completion": '{"material_ref":"m-1"}',
                "input_sha256": hashlib.sha256(json.dumps(chat, ensure_ascii=False, sort_keys=True).encode()).hexdigest()}
    train, dev = example("train"), example("dev")
    validate_training_rows([train], [dev])
    with pytest.raises(ValueError, match="TRAINING_TARGET_INVALID"):
        validate_training_rows([{**train, "completion": '{"material_ref":"__none__"}'}], [dev])
    with pytest.raises(ValueError, match="TRAIN_DEV_LEAKAGE"):
        validate_training_rows([train], [{**dev, "family": "train"}])
