import pytest

from modeling.question_navigation.visual_action_train import check_gpu_budget


def test_shared_gpu_requires_explicit_permission_and_memory_cap():
    with pytest.raises(RuntimeError, match="기존 프로세스 보존"):
        check_gpu_budget(143771, 74888, "123", allow_shared=False, max_memory_gib=50)
    with pytest.raises(ValueError, match="명시적 메모리 상한"):
        check_gpu_budget(143771, 74888, "123", allow_shared=True, max_memory_gib=None)


def test_shared_gpu_preserves_memory_headroom():
    assert check_gpu_budget(143771, 63 * 1024, "123", allow_shared=True, max_memory_gib=50) == 50
    with pytest.raises(RuntimeError, match="여유 메모리 부족"):
        check_gpu_budget(143771, 57 * 1024, "123", allow_shared=True, max_memory_gib=50)
    with pytest.raises(ValueError, match="유효하지 않은"):
        check_gpu_budget(143771, 74888, "123", allow_shared=True, max_memory_gib=float("nan"))
