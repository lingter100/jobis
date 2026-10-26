import json

from app.ai import form_observe_cli
from app.ai.form_store import StoreError
from app.ai.greenhouse_form import ObservationError
from tests.ai.test_form_observation import observation


def test_observe_only_is_not_saved_and_existing_file_is_preserved(tmp_path, monkeypatch, capsys):
    sample = observation()
    monkeypatch.setattr(form_observe_cli, "observe", lambda _: sample)
    output = tmp_path / "new.json"
    argv = ["--url", sample.application_url, "--output", str(output)]
    assert form_observe_cli.main(argv) == 2
    assert json.loads(capsys.readouterr().out)["storage"]["status"] == "not_configured"
    original = output.read_bytes()
    assert form_observe_cli.main(argv) == 1
    assert output.read_bytes() == original


def test_retry_uses_original_hash_without_new_source_request(tmp_path, monkeypatch, capsys):
    sample = observation()
    source = tmp_path / "observation.json"
    source.write_text(sample.model_dump_json(), encoding="utf-8")
    config = tmp_path / "central.json"
    config.write_text(json.dumps({"endpoint": "https://central.example/internal/forms", "token": "synthetic"}))

    def no_new_observation(_):
        raise AssertionError("재전송은 원문을 다시 수집하지 않는다")

    def store(value, **kwargs):
        assert value == sample
        return {"status": "stored", "readbackVerified": True}

    monkeypatch.setattr(form_observe_cli, "observe", no_new_observation)
    monkeypatch.setattr(form_observe_cli, "store_observation", store)
    assert form_observe_cli.main(["--observation", str(source), "--central-config", str(config)]) == 0
    assert "synthetic" not in capsys.readouterr().out


def test_failed_observation_preserves_reason_without_source_error_body(tmp_path, monkeypatch, capsys):
    def failed(_):
        raise ObservationError("SOURCE_AUTH_REQUIRED")

    monkeypatch.setattr(form_observe_cli, "observe", failed)
    output = tmp_path / "failed.json"
    assert form_observe_cli.main(["--url", "https://example.test", "--output", str(output)]) == 2
    assert json.loads(output.read_text())["code"] == "SOURCE_AUTH_REQUIRED"
    assert json.loads(capsys.readouterr().out)["stored"] is False


def test_lost_store_response_does_not_claim_that_nothing_was_saved(tmp_path, monkeypatch, capsys):
    source = tmp_path / "observation.json"
    source.write_text(observation().model_dump_json(), encoding="utf-8")
    config = tmp_path / "central.json"
    config.write_text(json.dumps({"endpoint": "https://central.example/internal/forms", "token": "synthetic"}))

    def lost_response(*args, **kwargs):
        raise StoreError("STORE_OUTCOME_UNKNOWN")

    monkeypatch.setattr(form_observe_cli, "store_observation", lost_response)
    assert form_observe_cli.main(["--observation", str(source), "--central-config", str(config)]) == 2
    assert json.loads(capsys.readouterr().out)["stored"] is None
