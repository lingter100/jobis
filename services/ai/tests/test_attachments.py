"""첨부파일 자소서 문항 읽기 시험."""
from collector import attachments


def test_pdf_reader_extracts_generated_document():
    """PDF 파서 보안 갱신 뒤에도 실제 PDF 바이트에서 본문을 읽는다."""
    import io

    from pypdf import PdfWriter
    from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

    writer = PdfWriter()
    page = writer.add_blank_page(width=200, height=100)
    font = DictionaryObject({
        NameObject("/Type"): NameObject("/Font"),
        NameObject("/Subtype"): NameObject("/Type1"),
        NameObject("/BaseFont"): NameObject("/Helvetica"),
    })
    page[NameObject("/Resources")] = DictionaryObject({
        NameObject("/Font"): DictionaryObject({NameObject("/F1"): font}),
    })
    stream = DecodedStreamObject()
    stream.set_data(b"BT /F1 12 Tf 10 10 Td (synthetic-pdf-content) Tj ET")
    page[NameObject("/Contents")] = stream
    output = io.BytesIO()
    writer.write(output)
    assert "synthetic-pdf-content" in attachments.file_text("sample.pdf", output.getvalue())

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


def test_split_particles_and_leftovers_are_joined():
    assert attachments._clean("기여방법을 본인 의 직무 역량을 바탕 으로 서술해 주십 시오.") == \
        "기여방법을 본인의 직무 역량을 바탕으로 서술해 주십시오."
    assert attachments._clean("협업한 경험을 작성하시오. 이상 로 작성") == "협업한 경험을 작성하시오."
    assert attachments._clean("또는\x00 성과에\x00 대해 기술하시오.") == "또는 성과에 대해 기술하시오."


def test_topic_items_with_limits_and_resume_sections():
    """'지원동기/포부(0 ~ 500자)'처럼 주제만 적은 문항은 받고, 이력 칸 제목·짧은 칸 설명은 받지 않는다."""
    form = ("자기소개서\n 1)지원동기/포부(0 ~ 500자) (예시)\n□\n 2)성장배경(0 ~ 500자) (예시)\n□\n"
            "위 사항은 사실과 다름이 없음을 확인합니다.\n")
    assert attachments.parse_questions(form) == [{"question": "지원동기/포부", "maxLength": 500},
                                                 {"question": "성장배경", "maxLength": 500}]
    resume = "입사지원서 및 자기소개서 등\n1. 인적사항\n2. 학력사항(*)\n3. 교육 약술(50자 이내)\n"
    assert attachments.parse_questions(resume) == []


def test_vertical_table_text():
    """세로쓰기 표에서 한 글자씩 줄이 나뉜 글도 문항을 찾는다."""
    text = "\n".join("자기소개서") + "\n" + "\n".join("1\x00\x00성장과정 2\x00\x00성격\x00및\x00인생관")
    assert [q["question"] for q in attachments.parse_questions(text)] == ["성장과정", "성격 및 인생관"]


def test_announcement_sections_are_not_topic_questions():
    """공고문의 구획 제목·면접 평가요소·결격사유는 주제 모양이어도 문항이 아니다. 서식 파일이 아니면 글자 수 없는 주제는 받지 않는다."""
    notice = "자기소개서 1부\n1. 필기시험\n2. 면접시험\n3. 우대사항 및 제출서류\n4. 공단 직원으로서의 정신자세\n"
    assert attachments.parse_questions(notice) == []
    topics = "자기소개서\n1. 성장과정\n2. 임용 후 포부\n"
    assert len(attachments.parse_questions(topics)) == 2
    assert attachments.parse_questions(topics, allow_topics=False) == []


def test_consent_and_writing_instructions_are_not_questions():
    text = ("자기소개서\n1. 개인정보 수집 및 이용주체\n2. 동의를 거부할 권리\n"
            "3. 입사지원서의 항목마다 정확하고 충실하게 작성해 주시기 바랍니다.\n4. 반드시 각 항목별 500자 이상 작성 필수\n"
            "5. 지원 동기를 작성하시오. (500자)\n")
    assert [q["question"] for q in attachments.parse_questions(text)] == ["지원 동기를 작성하시오."]
