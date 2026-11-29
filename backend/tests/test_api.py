"""Routes, status codes, response shape, and security headers."""

import pytest


def test_health_ok(call):
    status, _, body, _ = call("GET", "/health")
    assert status == 200
    assert body == {"ok": True}


def test_schemes_lists_every_scheme_file(call, scheme_files):
    status, _, body, _ = call("GET", "/schemes")
    assert status == 200
    assert isinstance(body, list)
    assert len(body) == len(scheme_files)
    assert {item["id"] for item in body} == {p.stem for p in scheme_files}


def test_schemes_items_have_status_and_source_url(call):
    _, _, body, _ = call("GET", "/schemes")
    for item in body:
        assert set(item) == {"id", "name_en", "name_hi", "level", "state", "status", "source_url"}
        assert item["status"] in {"confirmed", "to_verify"}
        assert item["source_url"].startswith("https://")


def test_unknown_route_is_404_generic(call):
    status, _, body, text = call("GET", "/nope")
    assert status == 404
    assert body == {"error": "not_found"}
    assert "Traceback" not in text


def test_wrong_method_is_404(call):
    status, _, _, _ = call("GET", "/match")
    assert status == 404


def test_internal_error_is_generic_500(call, monkeypatch):
    import src.handler as handler

    def boom():
        raise RuntimeError("SECRET-INTERNAL-DETAIL")

    monkeypatch.setattr(handler, "get_schemes", boom)
    status, _, body, text = call("GET", "/schemes")
    assert status == 500
    assert body == {"error": "internal"}
    assert "SECRET-INTERNAL-DETAIL" not in text
    assert "Traceback" not in text
    assert "RuntimeError" not in text


@pytest.mark.parametrize("path", ["/match", "/cliff"])
def test_post_routes_send_cache_control_no_store(call, path, base_profile):
    status, headers, _, _ = call("POST", path, base_profile)
    assert status == 200
    assert headers.get("Cache-Control") == "no-store"
    assert headers.get("Content-Type") == "application/json"


@pytest.mark.parametrize("path", ["/match", "/cliff"])
def test_post_error_responses_send_cache_control_no_store(call, path):
    status, headers, _, _ = call("POST", path, raw="{bad")
    assert status == 400
    assert headers.get("Cache-Control") == "no-store"


def test_match_response_shape(call, base_profile):
    _, _, body, _ = call("POST", "/match", base_profile)
    assert set(body) == {"results", "profile_echo_count"}
    assert isinstance(body["results"], list) and body["results"]
    assert body["profile_echo_count"] == 1


def test_cliff_response_shape(call, base_profile):
    _, _, body, _ = call("POST", "/cliff", base_profile)
    assert set(body) == {"current_income_rs", "cliffs", "stacked_loss_rs"}
    assert body["current_income_rs"] == 120000
