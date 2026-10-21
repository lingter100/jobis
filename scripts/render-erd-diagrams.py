"""중앙 MySQL DDL에서 ERD 다이어그램(SVG)을 만든다.

스키마별 그림 3개(모든 컬럼)와 통합 그림 1개(PK·FK 컬럼만)를 docs/database에 쓴다.
mmdc(@mermaid-js/mermaid-cli)가 필요하다. 예:
    npm install -g @mermaid-js/mermaid-cli
    python scripts/render-erd-diagrams.py
"""
from pathlib import Path
import argparse
import json
import re
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
DB = ROOT / "docs/database"
SCHEMAS = ("server", "personal", "execution")
FK_PATTERN = re.compile(r"FOREIGN KEY\s*\(([^)]*)\)\s*REFERENCES\s+(\w+)")


def split_top_level(body):
    """CREATE TABLE 본문을 괄호 밖 쉼표로 나눈다."""
    parts, depth, current = [], 0, ""
    for ch in body:
        depth += (ch == "(") - (ch == ")")
        if ch == "," and depth == 0:
            parts.append(current)
            current = ""
        else:
            current += ch
    parts.append(current)
    return [p.strip() for p in parts if p.strip()]


def column_names(text):
    return [c.strip(" `") for c in text.split(",")]


def parse(filename):
    """테이블별 (컬럼 목록, PK 집합, FK 컬럼 집합)과 FK 목록을 돌려준다."""
    source = (DB / filename).read_text(encoding="utf-8")
    source = re.sub(r"--[^\n]*", "", source)
    source = re.sub(r"COMMENT\s+'(?:[^']|'')*'", "", source)
    tables, fks = {}, []
    for name, body in re.findall(r"CREATE TABLE (\w+) \((.*?)\n\) ENGINE", source, re.S):
        columns, pk, fk_columns = [], set(), set()
        for part in split_top_level(body):
            match = re.match(r"PRIMARY KEY\s*\(([^)]*)\)", part)
            if match:
                pk.update(column_names(match.group(1)))
                continue
            match = FK_PATTERN.search(part)
            if match:
                cols = column_names(match.group(1))
                fk_columns.update(cols)
                fks.append((name, match.group(2), cols))
                continue
            if re.match(r"(CONSTRAINT|UNIQUE|KEY|INDEX|CHECK)\b", part, re.I):
                continue
            match = re.match(r"(\w+)\s+(\w+)", part)
            if match:
                columns.append((match.group(1), match.group(2).lower()))
                if "PRIMARY KEY" in part.upper():
                    pk.add(match.group(1))
        tables[name] = (columns, pk, fk_columns)
    # 생성 순환을 피하려고 ALTER TABLE로 뒤에서 추가한 FK도 포함한다.
    for name, alteration in re.findall(r"ALTER TABLE (\w+)\s+(.*?);", source, re.S):
        for cols_text, parent in FK_PATTERN.findall(alteration):
            cols = column_names(cols_text)
            tables[name][2].update(cols)
            fks.append((name, parent, cols))
    return tables, fks


def mermaid(tables, fks, title, keys_only):
    """다른 스키마의 부모 테이블은 관계선만 그려 이름 박스로 남긴다."""
    lines = ["---", f"title: {title}", "---", "erDiagram"]
    for child, parent, cols in fks:
        lines.append(f'  {parent} ||--o{{ {child} : "{",".join(cols)}"')
    for name, (columns, pk, fk_columns) in tables.items():
        lines.append(f"  {name} {{")
        for column, type_ in columns:
            keys = [k for k, hit in (("PK", column in pk), ("FK", column in fk_columns)) if hit]
            if keys_only and not keys:
                continue
            lines.append(f"    {type_} {column}" + (f" {','.join(keys)}" if keys else ""))
        lines.append("  }")
    return "\n".join(lines) + "\n"


def render(source, target, mmdc, puppeteer_config):
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        (tmp / "in.mmd").write_text(source, encoding="utf-8")
        (tmp / "config.json").write_text(json.dumps({"maxTextSize": 1_000_000, "maxEdges": 2000}))
        command = [mmdc, "-i", str(tmp / "in.mmd"), "-o", str(target), "-c", str(tmp / "config.json")]
        if puppeteer_config:
            command += ["-p", puppeteer_config]
        subprocess.run(command, check=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--mmdc", default=shutil.which("mmdc") or "mmdc", help="mmdc 실행 파일 경로")
    parser.add_argument("--puppeteer-config", help="mmdc -p로 넘길 puppeteer 설정 파일")
    args = parser.parse_args()

    all_tables, all_fks = {}, []
    for schema in SCHEMAS:
        tables, fks = parse(f"{schema}-schema.sql")
        all_tables.update(tables)
        all_fks.extend(fks)
        render(mermaid(tables, fks, schema, keys_only=False), DB / f"{schema}-diagram.svg",
               args.mmdc, args.puppeteer_config)
        print(f"{schema}-diagram.svg: {len(tables)} tables, {len(fks)} FKs")
    render(mermaid(all_tables, all_fks, "database (PK·FK 컬럼만)", keys_only=True),
           DB / "database-diagram.svg", args.mmdc, args.puppeteer_config)
    print(f"database-diagram.svg: {len(all_tables)} tables, {len(all_fks)} FKs")


if __name__ == "__main__":
    main()
