"""파일의 용도는 모델 선택과 별도로 확인한다. 불명확한 요구는 보류한다."""

import re

LANGUAGE = re.compile(r'어학|언어\s*시험|\b(?:TOEIC|TOEFL|OPIC|TOPIK|IELTS|TEPS|G-TELP|HSK|JLPT|JPT)\b|\blanguage\s+(?:test|exam)\b', re.IGNORECASE)
EVIDENCE = re.compile(r'성적\s*(?:표|증명|증빙|확인)|증빙|\bscore\s*(?:report|certificate)\b|\btest\s*(?:report|certificate)\b', re.IGNORECASE)
ACADEMIC = re.compile(r'학력|학교|대학|학점|졸업|\b(?:academic|university|college|school|gpa|diploma|graduation)\b', re.IGNORECASE)


def language_evidence_status(text):
    if not isinstance(text, str) or not LANGUAGE.search(text) or not EVIDENCE.search(text):
        return None
    return 'ambiguous' if ACADEMIC.search(text) else 'language_test'

PATTERNS = {
    "photo": r"증명\s*사진|프로필\s*사진|반명함|얼굴\s*사진|본인\s*사진|\bphoto(?:graph)?\b",
    "resume": r"이력서|\bresume\b|\bcv\b",
    "career_statement": r"경력\s*기술서|\bcareer\s+statement\b",
    "education": r"교육\s*(?:이수|수료|증명)|수료증|\btraining\s+certificate\b",
    "portfolio": r"포트폴리오|작품집|작업\s*결과물|프로젝트\s*산출물|\bportfolio\b",
    "transcript": r"성적\s*(?:증명|표|증빙|확인)|\btranscript\b",
    "graduation": r"졸업|학위\s*취득|\bdiploma\b|\bgraduation\b",
    "certificate": r"자격증|자격\s*(?:취득|증빙|사항)|\bcertification\b|\bqualification\s+certificate\b",
    "award": r"수상|상장|입상|\baward\b",
    "military": r"병적\s*증명|병역\s*증명|군\s*경력\s*증명",
}
# 중앙 category/승인 유형을 먼저 사용한다. 기타 자료를 파일명으로 임의 분류하지 않는다.
LEGACY_LABELS = {"증명사진": "photo", "이력서": "resume", "포트폴리오": "portfolio",
                 "성적증명서": "transcript", "졸업증명서": "graduation", "자격증": "certificate",
                 "자격증 사본": "certificate", "수상 증빙": "award"}


def required_purpose(field):
    label = field.get("label", "")+' '+(field.get('description') or '')
    language = language_evidence_status(label)
    if language is not None:
        return 'language_test' if language == 'language_test' else None
    found = {purpose for purpose, pattern in PATTERNS.items() if re.search(pattern, label, re.IGNORECASE)}
    return next(iter(found)) if len(found) == 1 else None


def material_purpose(item):
    explicit = item.get("purpose")
    if explicit is not None:
        if isinstance(explicit, str) and explicit.upper() == 'OTHER':
            # 원본 category는 그대로 두고 승인 제목의 좁은 하위 용도만 파생한다.
            title = item.get('title') or item.get('label') or ''
            return 'language_test' if language_evidence_status(title) == 'language_test' else None
        return explicit.lower() if isinstance(explicit, str) and explicit.lower() in PATTERNS else None
    # 과거의 고정 실험 자료만 호환한다. 자유 설명/파일명/모델 응답으로 유형을 만들지 않는다.
    return LEGACY_LABELS.get(item.get("label"))


def validate_file_purpose(field, item):
    required = required_purpose(field)
    if required is None:
        raise ValueError("FILE_PURPOSE_REQUIRES_REVIEW")
    if material_purpose(item) != required:
        raise ValueError("FILE_PURPOSE_MISMATCH")
    return required


def file_purpose_evidence(item):
    original = item.get('purpose')
    derived = material_purpose(item)
    return {'original_purpose': original, 'derived_purpose': derived,
            'basis': 'explicit_title' if str(original).upper() == 'OTHER' and derived == 'language_test' else 'registered_category'}
