"""공고 첨부파일에서 자소서 문항 읽기.  python -m collector.attachments [--limit N] [--all]

공기업 공고는 본문에 문항이 없고 첨부한 입사지원서·공고문(PDF·HWP)에 "1. 지원 동기를 기술해 주십시오 (최대 600자)"처럼 있다.
잡알리오 공고 화면의 첨부 목록에서 지원서·자기소개서 파일을 먼저 읽고, 문항을 찾으면 posting_questions에 저장한다.
- PDF(pypdf), HWP 5.0(olefile로 본문 레코드), HWPX·DOCX(zip 안 XML)의 글을 읽는다.
  이미지 PDF·배포용(암호) HWP는 no_text, 압축파일·이미지는 unsupported로 남겨 다음에 다시 받지 않는다.
- 파일마다 결과를 posting_attachments에 남긴다. 같은 파일은 다시 받지 않는다.
- 문항이 없으면 지어내지 않는다. 문항처럼 묻는 문장(기술해 주십시오 등)만 문항으로 본다.
"""
import argparse
import html
import io
import json
import re
import struct
import unicodedata
import zipfile
import zlib
from datetime import date

from . import db, details, net

SCHEMA = """
CREATE TABLE IF NOT EXISTS posting_attachments (
  posting_id INTEGER NOT NULL,
  url TEXT NOT NULL,
  name TEXT,
  status TEXT NOT NULL,      -- questions, no_questions, no_text(이미지 PDF), unsupported(HWP 등), error
  questions INTEGER,
  checked_at TEXT NOT NULL,
  PRIMARY KEY(posting_id, url)
);
"""

ALIO_SOURCES = ("alio_web", "alio_api", "alio_gap")
ALIO_FILE = re.compile(r'href="(https?://www\.alio\.go\.kr/download/download\.json\?fileNo=\d+)"[^>]*>\s*([^<]+?)\s*</a>', re.DOTALL)
# 문항이 있을 만한 파일을 먼저 읽는다
FILE_PRIORITY = [re.compile(r"지원서|자기소개|자소서|응시원서|입사\s*지원|서식|양식"), re.compile(r"공고")]
MAX_FILES = 4
SUPPORTED = re.compile(r"\.(pdf|hwp|hwpx|docx)\s*$", re.IGNORECASE)

NUMBERED = re.compile(r"^\s*(?:\[?\s*(?:문항|질문|Q)\s*(\d{1,2})\s*\]?[.:)]?|(\d{1,2})\s*[.)]|([①-⑩]))\s*(.*)$")
ASK = re.compile(r"(기술|서술|작성|설명|기재|적어|써|말씀|제시|소개|밝혀)\s*(해|하여)?\s*(주십시오|주시기|주세요|하십시오|하시오|바랍니다|주십|줄\s*것)"
                 r"|\?\s*$|무엇입니까|있습니까|어떻게\s*생각")
# 문항 하나가 끝나는 줄, 문항 영역 자체가 끝나는 줄(작성요령·서명란 뒤의 번호 목록은 문항이 아니다)
STOP = re.compile(r"^\s*(※|개인정보)")
END = re.compile(r"^\s*(작\s*성\s*요\s*령|작성\s*방법|유\s*의\s*사\s*항|상기\s*기재|위\s*기재|본인은|년\s+월\s+일)")
NUM = r"(\d{1,2},\d{3}|\d{2,5})"
LIMITS = [
    re.compile(r"\(\s*" + NUM + r"\s*,\s*" + NUM + r"\s*\)"),          # "최소 자 최대 자 ( 300 , 600 )" → 뒤 숫자
    re.compile(r"최대\s*" + NUM + r"\s*자"),
    re.compile(NUM + r"\s*자\s*(?:이내|이하|내외|까지|미만)?"),
    re.compile(NUM + r"\s*(?:byte|bytes|Byte|BYTE|바이트)"),
]
LIMIT_TEXT = re.compile(r"\(?\s*(?:최소\s*\d*\s*자?\s*,?\s*)?(?:최대\s*\d*\s*자?\s*)?(?:입력\s*가능)?\s*\(\s*[\d,\s]+\)\s*\)?"
                        r"|[(\[]?\s*(?:공백\s*(?:포함|제외)\s*)?" + NUM + r"\s*(?:자|byte|bytes|Byte|바이트)\s*(?:이내|이하|내외|까지|미만)?"
                        r"\s*(?:\(\s*공백\s*(?:포함|제외)\s*\))?\s*[)\]]?")


def ensure(con):
    con.executescript(SCHEMA)


def _limit(text):
    for i, rx in enumerate(LIMITS):
        found = rx.findall(text)
        if found:
            last = found[-1]
            value = last[-1] if isinstance(last, tuple) else last
            n = int(value.replace(",", ""))
            if 50 <= n <= 10000:
                return n
    return 0


# 지원서 작성 안내(연락처·증빙·홈페이지 확인 등)는 묻는 말투여도 문항이 아니다
NOT_QUESTION = re.compile(r"연락처|휴대폰|전화번호|이메일|증빙|첨부\s*서류|홈페이지|응시원서에는|책임은|주민등록|사진|서명|날인|"
                          r"개인\s*정보|동의|작성\s*필수|항목\s*마다|항목\s*별|정확하고\s*충실")
# 문항 뒤에 붙어 들어온 다음 안내(□ 첨부서류 …)와 글자 수 표기의 남은 조각
TRAILING = re.compile(r"\s*(?:[□■◦▶]|\(\s*최소\s*/?\s*$|\(?\s*이내\s*\)\s*$|\(\s*\)\s*$).*$")


# PDF 줄바꿈·글자 배치 때문에 떨어진 조사·어미. 이 말들은 혼자 한 단어가 될 수 없으니 앞말에 붙인다 ("본인 의" → "본인의")
SPLIT_PARTICLE = re.compile(r"(?<=[가-힣]) (의|을|를|은|는|에|에서|으로|로|와|과|시오|니다|는지|습니까|었는지|였는지|었던|였던)"
                            r"(?=[\s,.)?]|$)")


def _clean(text):
    t = unicodedata.normalize("NFKC", text)  # HWP의 고정폭·전각 공백
    t = re.sub(r"[\x00-\x1f]", " ", t)       # PDF에서 딸려 온 NUL 등 제어 문자
    t = re.sub(r"\(\s*[\d,]+\s*~\s*[\d,]+\s*자\s*\)", " ", t)  # "(0 ~ 500자)" 범위 표기
    t = LIMIT_TEXT.sub(" ", t)
    t = re.sub(r"최소\s*자\s*최대\s*자\s*입력\s*가능", " ", t)
    t = re.sub(r"(?<=[.?])\s*이상\s*으?로?\s*작성.*$", "", t)  # "N자 이상으로 작성"에서 숫자를 지운 뒤 남은 말
    t = re.sub(r"\s+", " ", t).strip(" -:·")
    t = re.sub(r"\s+([.,?)])", r"\1", t)
    t = SPLIT_PARTICLE.sub(r"\1", t)
    while (cut := TRAILING.sub("", t)) != t:
        t = cut.strip()
    return t


# 입사지원서의 이력 칸 제목 (자소서 문항이 아니다): "1. 인적사항", "2. 학력사항(*)" …
RESUME_SECTION = re.compile(r"인적\s*사항|학력|자격\s*사항|경력\s*사항|경험\s*활동|병역|어학|가족|교육\s*사항|기본\s*정보|봉사|수상|"
                            r"활동\s*사항|연구\s*실적|자격증|성\s*명")
# "지원동기/포부", "성격 및 인생관"처럼 주제만 적은 문항 (묻는 말투가 없다)
TOPIC = re.compile(r"[가-힣A-Za-z0-9 /·,()&-]{2,40}")
# 공고문의 다른 구획 제목·면접 평가요소·결격사유 (주제 모양이어도 문항이 아니다)
TOPIC_DENY = re.compile(r"제출|전형|시험|우대|결격|임용될|피성년|파산|징계|가산점|근무\s*조건|복리후생|유의\s*사항|문의|질의|"
                        r"평가|정신자세|논리성|발전\s*가능성|기타|일정|접수|채용\s*인원|모집|자격\s*요건")


def _topic_ok(question, limit, allow_topics):
    if not TOPIC.fullmatch(question) or RESUME_SECTION.search(question) or TOPIC_DENY.search(question):
        return False
    # 글자 수가 붙은 주제("지원동기/포부 500자")는 어디서나, 글자 수 없는 주제는 지원서·자기소개서 서식 파일에서만
    return limit >= 100 if limit else allow_topics


def _unvertical(text):
    """세로쓰기 표에서 한 글자씩 줄이 나뉜 글을 다시 붙인다 ("자\\n기\\n소\\n개\\n서" → "자기소개서").
    이어 붙인 뒤 "1 성장과정 2 성격 및 인생관"의 번호 앞에서 줄을 나눈다."""
    lines = text.splitlines()
    filled = [ln for ln in lines if ln.strip()]
    if not filled or sum(len(ln.strip()) <= 1 for ln in filled) / len(filled) < 0.6:
        return text
    joined = "".join(ln if ln.strip() else " " for ln in lines).replace("\x00", " ")
    joined = re.sub(r" {2,}", " ", joined)
    return re.sub(r"(?<![\d.])\s*(\d{1,2})\s+(?=[가-힣])", r"\n\1. ", joined)


def parse_questions(text, allow_topics=True):
    """첨부 문서 텍스트 → [{"question", "maxLength"}]. "자기소개" 이후의 번호 붙은 항목 중
    묻는 문장이거나, 글자 수 제한이 붙었거나, 주제만 적은 항목이 둘 이상 이어지면 문항으로 본다.
    allow_topics=False(공고문 등 서식이 아닌 파일)면 글자 수 없는 주제 항목은 받지 않는다."""
    text = _unvertical(text)
    start = text.find("자기소개")
    if start < 0:
        return []
    blocks, current = [], None
    for line in text[start:].splitlines():
        m = NUMBERED.match(line)
        if m:
            if current:
                blocks.append(current)
            current = [m.group(4)]
        elif END.match(line):
            break
        elif current is not None:
            if STOP.match(line):
                blocks.append(current)
                current = None
            else:
                current.append(line)
    if current:
        blocks.append(current)
    out, topics, seen = [], [], set()
    for block in blocks:
        raw = " ".join(block)
        question = _clean(raw.replace("(예시)", ""))
        limit = _limit(raw)
        # 다른 번호 항목이 섞여 들어온 덩어리(서식 설명 등)는 문항이 아니다
        mixed = len(re.findall(r"(?<!\d)\d{1,2}\s*\.(?!\d)", question)) >= 2
        if NOT_QUESTION.search(question) or question in seen or mixed or not 2 <= len(question) <= 500:
            continue
        item = {"question": question, "maxLength": limit}
        if ASK.search(question) and len(question) >= 10:
            out.append(item)
        elif _topic_ok(question, limit, allow_topics):
            topics.append(item)  # "지원동기/포부(0 ~ 500자)", "성장과정"
        else:
            continue
        seen.add(question)
    # 주제만 적은 항목은 하나만 있으면 우연일 수 있어 둘 이상일 때만 문항으로 본다 (글자 수가 붙었으면 하나도 인정)
    if len(topics) >= 2 or any(t["maxLength"] for t in topics):
        out += topics
    return out


def reclean(con):
    """정리 규칙을 고친 뒤 이미 저장한 첨부 문항에 다시 적용한다 (파일을 다시 받지 않는다). 바뀐 공고 수."""
    changed = 0
    rows = con.execute("SELECT q.posting_id, q.questions FROM posting_questions q WHERE EXISTS "
                       "(SELECT 1 FROM posting_attachments a WHERE a.posting_id = q.posting_id AND a.status = 'questions')")
    for posting_id, stored in rows.fetchall():
        old = json.loads(stored)
        new = []
        for q in old:
            text = _clean(q["question"])
            ok = (ASK.search(text) and len(text) >= 10) or _topic_ok(text, q["maxLength"], True)
            if ok and not NOT_QUESTION.search(text) and len(text) <= 500:
                new.append({"question": text, "maxLength": q["maxLength"]})
        if new != old:
            changed += 1
            if new:
                details.save_questions(con, posting_id, new)
            else:
                con.execute("DELETE FROM posting_questions WHERE posting_id = ?", (posting_id,))
    con.commit()
    return changed


def pdf_text(content):
    from pypdf import PdfReader
    return "\n".join(page.extract_text() or "" for page in PdfReader(io.BytesIO(content)).pages)


HWP_PARA_TEXT = 67  # HWPTAG_BEGIN(16) + 51
# 글자 하나 크기인 제어 문자. 나머지 제어 문자(표·그림 등)는 8글자(16바이트) 자리를 차지한다
HWP_CHAR_CTRL = {0, 10, 13, 24, 25, 26, 27, 28, 29, 30, 31}


def hwp_text(content):
    """HWP 5.0 문서의 본문 글. 문단마다 한 줄 (표 칸도 문단이다)."""
    import olefile
    ole = olefile.OleFileIO(io.BytesIO(content))
    props = struct.unpack("<I", ole.openstream("FileHeader").read()[36:40])[0]
    if props & 2:  # 암호·배포용 문서
        return ""
    sections = sorted((e for e in ole.listdir() if e[0] == "BodyText"), key=lambda e: int(e[1][7:]))
    paras = []
    for section in sections:
        data = ole.openstream(section).read()
        if props & 1:
            data = zlib.decompress(data, -15)
        i = 0
        while i + 4 <= len(data):
            head = struct.unpack("<I", data[i:i + 4])[0]
            tag, size = head & 0x3FF, (head >> 20) & 0xFFF
            i += 4
            if size == 0xFFF:
                size = struct.unpack("<I", data[i:i + 4])[0]
                i += 4
            if tag == HWP_PARA_TEXT:
                paras.append(_hwp_chars(data[i:i + size]))
            i += size
    return "\n".join(paras)


def _hwp_chars(rec):
    chars, j = [], 0
    while j + 2 <= len(rec):
        c = struct.unpack("<H", rec[j:j + 2])[0]
        if c < 32:
            if c in (10, 13):
                chars.append("\n")
            j += 2 if c in HWP_CHAR_CTRL else 16
            continue
        chars.append(chr(c))
        j += 2
    return "".join(chars)


def zip_xml_text(content, prefix, para_tag, text_tag):
    """HWPX(Contents/section*.xml)·DOCX(word/document.xml)의 글. 문단마다 한 줄."""
    out = []
    with zipfile.ZipFile(io.BytesIO(content)) as z:
        for name in sorted(n for n in z.namelist() if n.startswith(prefix) and n.endswith(".xml")):
            xml = z.read(name).decode("utf-8", "replace")
            for para in re.findall(rf"<{para_tag}[ >].*?</{para_tag}>", xml, re.DOTALL):
                out.append("".join(re.findall(rf"<{text_tag}(?: [^>]*)?>([^<]*)</{text_tag}>", para)))
    return html.unescape("\n".join(out))


OLE_MAGIC = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"


def file_text(name, content):
    """첨부파일 글. 읽을 수 없는 형식이면 None."""
    ext = name.lower().rsplit(".", 1)[-1].strip()
    if ext == "pdf" or content[:4] == b"%PDF":
        return pdf_text(content)
    if ext == "hwp" or content[:8] == OLE_MAGIC:
        return hwp_text(content)
    if ext == "hwpx":
        return zip_xml_text(content, "Contents/section", "hp:p", "hp:t")
    if ext == "docx":
        return zip_xml_text(content, "word/document", "w:p", "w:t")
    return None


def alio_files(page_html):
    files = [(url, html.unescape(re.sub(r"\s+", " ", name)).strip()) for url, name in ALIO_FILE.findall(page_html)]

    def rank(f):
        return next((i for i, rx in enumerate(FILE_PRIORITY) if rx.search(f[1])), len(FILE_PRIORITY))
    return sorted(dict.fromkeys(files), key=rank)


def _record(con, posting_id, url, name, status, count=None):
    con.execute("INSERT INTO posting_attachments(posting_id,url,name,status,questions,checked_at) VALUES(?,?,?,?,?,?) "
                "ON CONFLICT(posting_id,url) DO UPDATE SET status=excluded.status, questions=excluded.questions, "
                "checked_at=excluded.checked_at", (posting_id, url, name, status, count, db.now()))


def read_posting(con, posting_id, page_url):
    """공고 한 건의 첨부를 읽어 문항을 찾으면 저장하고 문항 수를 돌려준다."""
    page = net.get(page_url)
    for url, name in alio_files(page.text)[:MAX_FILES]:
        if con.execute("SELECT 1 FROM posting_attachments WHERE posting_id=? AND url=?", (posting_id, url)).fetchone():
            continue
        if not SUPPORTED.search(name):
            _record(con, posting_id, url, name, "unsupported")
            continue
        try:
            text = file_text(name, net.get(url).content)
        except Exception as e:  # 깨진 파일·네트워크 오류는 이 파일만 오류로 남긴다
            _record(con, posting_id, url, name, "error")
            print(f"[attachments] {posting_id} {name}: {e}", flush=True)
            continue
        if len((text or "").strip()) < 50:
            _record(con, posting_id, url, name, "no_text")
            continue
        questions = parse_questions(text, allow_topics=bool(FILE_PRIORITY[0].search(name)))
        _record(con, posting_id, url, name, "questions" if questions else "no_questions", len(questions))
        if questions:
            details.save_questions(con, posting_id, questions)
            return len(questions)
    return 0


def targets(con, all_postings=False, limit=None):
    """마감 전 잡알리오 공고 중 첨부를 아직 안 읽었고 문항도 없는 것."""
    today = date.today().strftime("%Y%m%d")
    holders = ",".join("?" * len(ALIO_SOURCES))
    sql = (f"SELECT p.id, p.url FROM postings p WHERE p.source IN ({holders}) AND p.url IS NOT NULL "
           "AND NOT EXISTS (SELECT 1 FROM posting_attachments a WHERE a.posting_id = p.id) "
           "AND NOT EXISTS (SELECT 1 FROM posting_questions q WHERE q.posting_id = p.id)")
    args = list(ALIO_SOURCES)
    if not all_postings:
        sql += " AND (p.due_date IS NULL OR p.due_date >= ?)"
        args.append(today)
    sql += " ORDER BY p.due_date DESC"
    if limit:
        sql += f" LIMIT {int(limit)}"
    return con.execute(sql, args).fetchall()


def run(con=None, all_postings=False, limit=None):
    con = con or details.connect()
    ensure(con)
    rows = targets(con, all_postings, limit)
    found = postings = 0
    for posting_id, url in rows:
        try:
            n = read_posting(con, posting_id, url)
        except net.Disallowed:
            _record(con, posting_id, url, None, "blocked")
            n = 0
        except Exception as e:
            print(f"[attachments] {posting_id}: {e}", flush=True)
            n = 0
        con.commit()
        found += n
        postings += 1 if n else 0
    summary = dict(con.execute("SELECT status, COUNT(*) FROM posting_attachments GROUP BY status").fetchall())
    return {"targets": len(rows), "postings_with_questions": postings, "questions": found, "files": summary}


if __name__ == "__main__":
    p = argparse.ArgumentParser(description="공고 첨부파일에서 자소서 문항 읽기")
    p.add_argument("--limit", type=int)
    p.add_argument("--all", action="store_true", help="마감된 공고까지")
    p.add_argument("--reclean", action="store_true", help="저장한 문항에 정리 규칙만 다시 적용")
    a = p.parse_args()
    if a.reclean:
        print(f"정리한 공고 {reclean(details.connect())}건")
    else:
        print(json.dumps(run(all_postings=a.all, limit=a.limit), ensure_ascii=False, indent=1))
