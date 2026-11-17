"""기업 API의 실제 계약을 모의 제공기관 응답으로 검증한다."""

import asyncio
from unittest.mock import patch

import httpx
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app import companies
from app.main import app


@pytest.fixture(autouse=True)
def reset_cache():
    companies._cache.clear()


def run_query(payload=None, employers=None):
    transport = httpx.MockTransport(lambda request: httpx.Response(200, json=payload, request=request))
    real_client = httpx.AsyncClient

    def client(**kwargs):
        return real_client(transport=transport, **kwargs)

    with (
        patch.object(companies, "load_env", return_value={"FSC_API_KEY": "test-secret"}),
        patch.object(companies.httpx, "AsyncClient", side_effect=client),
        patch.object(
            companies, "EMPLOYERS", employers if employers is not None else {"1": "삼성전자", "2": "삼성전자판매"}
        ),
    ):
        return asyncio.run(companies.companies("삼성전자", 1))


def test_latest_company_and_exact_name_first():
    result = run_query(
        {
            "response": {
                "header": {"resultCode": "00"},
                "body": {
                    "totalCount": 3,
                    "items": {
                        "item": [
                            {"crno": "2", "corpNm": "삼성전자판매", "lastOpegDt": "20261020"},
                            {"crno": "1", "corpNm": "삼성전자(주)", "lastOpegDt": "20250301", "enpEmpeCnt": "1"},
                            {"crno": "1", "corpNm": "삼성전자(주)", "lastOpegDt": "20261020", "enpEmpeCnt": "100"},
                        ]
                    },
                },
            }
        }
    )
    assert result["total"] == 2
    assert result["items"][0]["employees"] == 100
    assert "test-secret" not in str(result)


def test_missing_values_and_unsafe_website():
    result = companies._company({"crno": "1", "corpNm": "시험", "enpEmpeCnt": "0", "enpHmpgUrl": "javascript:alert(1)"})
    assert result["employees"] is None
    assert result["ceo"] is None
    assert result["website"] is None


def test_empty_result():
    assert (
        run_query({"response": {"header": {"resultCode": "00"}, "body": {"totalCount": 0, "items": ""}}})["items"] == []
    )


@pytest.mark.parametrize("keyword", ["lg전자", "엘지 전자"])
def test_company_search_falls_back_to_verified_legal_id(keyword):
    company_id = "1101112487050"
    requested = []

    def provider(request):
        requested.append(dict(request.url.params))
        items = [{"crno": company_id, "corpNm": "엘지전자(주)"}] if "crno" in request.url.params else []
        return httpx.Response(200, json={"response": {
            "header": {"resultCode": "00"},
            "body": {"totalCount": len(items), "items": {"item": items}},
        }})

    transport = httpx.MockTransport(provider)
    real_client = httpx.AsyncClient
    with (
        patch.object(companies, "load_env", return_value={"FSC_API_KEY": "test-secret"}),
        patch.object(companies.httpx, "AsyncClient", side_effect=lambda **kw: real_client(transport=transport, **kw)),
        patch.object(companies, "EMPLOYERS", {company_id: "LG전자"}),
    ):
        result = asyncio.run(companies.companies(keyword, 1))

    assert requested[0]["corpNm"] == keyword
    assert requested[1]["crno"] == company_id
    assert [item["id"] for item in result["items"]] == [company_id]


def test_provider_error_does_not_leak_key():
    with pytest.raises(HTTPException) as error:
        run_query({"response": {"header": {"resultCode": "30", "resultMsg": "test-secret"}}})
    assert error.value.status_code == 502
    assert "test-secret" not in error.value.detail


def test_missing_key_falls_back_to_directory_names():
    """제공기관 인증키가 없어도 탐색 목록과 이름 검색은 오류 없이 이름만으로 동작한다."""
    with patch.object(companies, "load_env", return_value={}):
        found = asyncio.run(companies.companies("삼성전자", 1))
        listed = asyncio.run(companies.discover_companies(1))
        missing = asyncio.run(companies.companies("없는기업이름", 1))
    assert [item["displayName"] for item in found["items"]] == ["삼성전자"]
    assert found["detailsUnavailable"] is True
    assert found["items"][0]["ceo"] is None and found["items"][0]["industry"] is None
    assert listed["total"] == len(companies.DIRECTORY) == len(listed["items"])
    assert len(listed["quickItems"]) == 8 and listed["unavailableCount"] == 0
    assert missing["items"] == [] and missing["total"] == 0


def test_missing_key_keeps_insights_unavailable():
    """상세 자료는 제공기관 없이는 만들 수 없으므로 계속 준비 전으로 알린다."""
    with patch.object(companies, "load_env", return_value={}), pytest.raises(HTTPException) as error:
        asyncio.run(companies.company_insights("1301110006246"))
    assert error.value.status_code == 503


def test_validation():
    client = TestClient(app)
    assert client.get("/api/v1/companies", params={"keyword": "가"}).status_code == 422
    assert client.get("/api/v1/companies", params={"keyword": "삼성전자", "page": 0}).status_code == 422


def test_pagination():
    data = {"items": list(range(50)), "total": 50, "truncated": False}
    assert companies._page(data, 1)["items"] == list(range(24))
    assert companies._page(data, 1)["pageSize"] == 24
    assert companies._page(data, 2)["items"] == list(range(24, 48))
    assert companies._page(data, 3)["items"] == [48, 49]


def test_insights_separates_historical_industry_and_partial_failure():
    async def provider(endpoint, company_id, key):
        if endpoint == "getConsSubsComp_V2":
            raise HTTPException(502, "unavailable")
        return (
            [
                {"crno": company_id, "corpNm": "시험기업", "lastOpegDt": "20261020", "enpEmpeCnt": "100", "sicNm": ""},
                {
                    "crno": company_id,
                    "corpNm": "시험기업",
                    "lastOpegDt": "20251001",
                    "enpEmpeCnt": "90",
                    "sicNm": "제조업",
                },
            ],
            2,
        )

    with (
        patch.object(companies, "load_env", return_value={"FSC_API_KEY": "test-secret"}),
        patch.object(companies, "_provider_rows", side_effect=provider),
    ):
        result = asyncio.run(companies.company_insights("1301110006246"))
    assert result["company"]["industry"] is None
    assert result["history"][1]["industry"] == "제조업"
    assert result["history"][1]["date"] == "20251001"
    assert result["subsidiariesUnavailable"] is True
    assert "test-secret" not in str(result)


def test_insights_keeps_only_latest_subsidiaries_date():
    async def provider(endpoint, company_id, key):
        if endpoint == "getCorpOutline_V2":
            return ([{"crno": company_id, "corpNm": "시험기업", "lastOpegDt": "20261020"}], 1)
        return (
            [
                {"crno": company_id, "basDt": "20260310", "sbrdEnpNm": "최신기업", "sbrdEnpMainBizCtt": "판매"},
                {"crno": company_id, "basDt": "20250310", "sbrdEnpNm": "과거기업"},
            ],
            2,
        )

    with (
        patch.object(companies, "load_env", return_value={"FSC_API_KEY": "test-secret"}),
        patch.object(companies, "_provider_rows", side_effect=provider),
    ):
        result = asyncio.run(companies.company_insights("1301110006246"))
    assert result["subsidiariesDate"] == "20260310"
    assert [row["name"] for row in result["subsidiaries"]] == ["최신기업"]


def test_discovery_has_diverse_verified_ids_and_direct_company_data():
    async def provider(endpoint, company_id, key):
        return ([{"crno": company_id, "corpNm": f"기업-{company_id}", "lastOpegDt": "20261022"}], 1)

    with (
        patch.object(companies, "load_env", return_value={"FSC_API_KEY": "test-secret"}),
        patch.object(companies, "_provider_rows", side_effect=provider),
    ):
        result = asyncio.run(companies.discover_companies(1))
    assert result["total"] == 24
    assert len(result["items"]) == 24
    assert len(result["quickItems"]) == 8
    assert len({row["id"] for row in result["items"]}) == 24
    assert result["quickItems"][1]["displayName"] == "현대자동차"


def test_discovery_partial_failure_keeps_other_companies():
    async def provider(endpoint, company_id, key):
        if company_id == companies.DIRECTORY[0][0]:
            raise HTTPException(502, "private provider error")
        return ([{"crno": company_id, "corpNm": f"기업-{company_id}"}], 1)

    with (
        patch.object(companies, "load_env", return_value={"FSC_API_KEY": "test-secret"}),
        patch.object(companies, "_provider_rows", side_effect=provider),
    ):
        result = asyncio.run(companies.discover_companies(1))
    assert len(result["items"]) == 23
    assert result["unavailableCount"] == 1
    assert "test-secret" not in str(result)
    assert "private provider error" not in str(result)


def test_employer_filter_excludes_dealers_and_old_legal_entities_before_pagination():
    rows = [{"crno": str(index), "corpNm": f"삼성전자 대리점 {index}"} for index in range(30)]
    rows += [
        {"crno": "1301110006246", "corpNm": "삼성전자(주)"},
        {"crno": "1101110398556", "corpNm": "삼성에스디에스(주)"},
        {"crno": "1101112365321", "corpNm": "(주)국민은행"},
        {"crno": "1101110015655", "corpNm": "(주)국민은행"},
        {"crno": "store", "corpNm": "삼성전자잠실판매"},
    ]
    payload = {"response": {"header": {"resultCode": "00"}, "body": {"items": {"item": rows}}}}
    result = run_query(payload, employers=companies.EMPLOYERS)
    assert result["total"] == 3
    assert {item["id"] for item in result["items"]} == {"1301110006246", "1101110398556", "1101110015655"}
    assert result["pageSize"] == 24


def test_employer_registry_contains_verified_exploration_companies():
    assert len(companies.EMPLOYERS) == 62
    assert all(company_id in companies.EMPLOYERS for company_id, _ in companies.DIRECTORY)
    assert "1101112365321" not in companies.EMPLOYERS
    assert "1101110545553" not in companies.EMPLOYERS


def test_company_api_does_not_depend_on_job_posting_database():
    # 채용공고 DB 접근이 없어도 제공기관의 기업정보로 검색이 정상 동작한다.
    payload = {
        "response": {"header": {"resultCode": "00"}, "body": {"items": {"item": [{"crno": "1", "corpNm": "삼성전자"}]}}}
    }
    assert run_query(payload)["total"] == 1
