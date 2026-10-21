"""첨부파일 자소서 문항 읽기 시험."""
from collector import attachments

# 실제 잡알리오 입사지원서 PDF(한국가스기술공사)에서 pypdf가 뽑은 글 모양 그대로
FORM = """자기소개 등
활동사항
바탕 줄간격 10p, 160%※
1. 한국가스기술공사에 지원하게 된 동기와 입사 후 목표 및 포부를 기술해 주십시오.
최소 자 최대 자 입력가능   ( 300 , 600 )
2. 지원한 직무와 관련된 경력이나 경험에서 본인의 역할을 기술하고 입사 후 업무수행에
어떠한 도움을 줄 수 있을지 기술해 주십시오 .
최소 자 최대 자 입력가능   ( 300 , 600 )
작성요령을 확인하여 작성하며 개인정보 제공 동의서 작성 및 제출 필수, ※
작 성 요 령
1. 성명
주민등록상 이름과 동일하게 작성 바랍니다
"""


def test_parse_questions_from_application_form():
    qs = attachments.parse_questions(FORM)
    assert [q["maxLength"] for q in qs] == [600, 600]
    assert qs[0]["question"] == "한국가스기술공사에 지원하게 된 동기와 입사 후 목표 및 포부를 기술해 주십시오."
    assert qs[1]["question"].endswith("기술해 주십시오.")


def test_parse_question_limit_styles():
    text = "자기소개서\n1. 지원 동기를 기술하시오. (1,000자 이내)\n2) 본인의 강점은 무엇입니까? 500 byte\n3. 지원 분야"
    qs = attachments.parse_questions(text)
    assert qs == [{"question": "지원 동기를 기술하시오.", "maxLength": 1000},
                  {"question": "본인의 강점은 무엇입니까?", "maxLength": 500}]


def test_no_questions_without_cover_letter_section():
    assert attachments.parse_questions("1. 지원 동기를 기술하시오.") == []


def test_application_files_first():
    page = ('<a href="https://www.alio.go.kr/download/download.json?fileNo=1" target="_blank">1. 채용 공고.pdf</a>'
            '<a href="https://www.alio.go.kr/download/download.json?fileNo=2" target="_blank">2. 입사지원서.pdf</a>')
    assert [name for _, name in attachments.alio_files(page)] == ["2. 입사지원서.pdf", "1. 채용 공고.pdf"]


def test_instructions_and_leftovers_are_not_questions():
    text = ("자기소개서\n1. 응시원서에는 반드시 연락가능한 연락처를 기재하여 주시기 바랍니다.\n"
            "2. 당시 본인이 취한 행동과 그 결과를 기술해 주십시오. (최소 /\n"
            "3. 지원분야와\u3000관련한 경험에 대해 기술하시오. 500자 이내)\n"
            "4. 협업한 경험을 기술해 주십시오. □ 첨부서류 (* 입사지원 시 제출)")
    assert [q["question"] for q in attachments.parse_questions(text)] == [
        "당시 본인이 취한 행동과 그 결과를 기술해 주십시오.",
        "지원분야와 관련한 경험에 대해 기술하시오.",
        "협업한 경험을 기술해 주십시오.",
    ]
