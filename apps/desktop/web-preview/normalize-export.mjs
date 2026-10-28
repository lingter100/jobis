import { copyFile, readdir, readFile } from "node:fs/promises";
import { constants } from "node:fs";
import { join, relative, sep } from "node:path";

export async function normalizeExport(root) {
  let aliases = 0;
  for (const item of await readdir(root, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!item.isFile() || !item.name.endsWith(".txt")) continue;
    const source = join(item.parentPath, item.name);
    const parts = relative(root, source).split(sep);
    const segmentIndex = parts.findIndex((part) => part.startsWith("__next."));
    if (segmentIndex < 0 || segmentIndex === parts.length - 1) continue;
    // Next 16.4의 Windows export가 남기는 중첩 세그먼트에 브라우저 요청 이름의 별칭을 만든다.
    // 기존 out과 웹 소스는 보존하고 패키지 복사본에서만 처리한다.
    const target = join(
      root,
      ...parts.slice(0, segmentIndex),
      parts.slice(segmentIndex).join("."),
    );
    try {
      await copyFile(source, target, constants.COPYFILE_EXCL);
      aliases++;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      if (!(await readFile(source)).equals(await readFile(target)))
        throw new Error("RSC_ALIAS_CONFLICT");
    }
  }
  return aliases;
}
