package com.jobis.api.careermaterial;

import java.io.*;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.nio.file.attribute.PosixFilePermissions;
import java.security.*;
import java.util.*;
import java.util.concurrent.Semaphore;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import javax.imageio.ImageIO;
import javax.imageio.stream.MemoryCacheImageInputStream;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.cos.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.multipart.MultipartFile;

/** 검증한 원본을 암호화해 보관한다. 업로드 임시 파일에도 평문을 쓰지 않는다. */
@Component
public class MaterialStorage {
  public static final long MAX_BYTES = 10L * 1024 * 1024;
  private static final byte[] HEADER = "JOBISCM1".getBytes(StandardCharsets.US_ASCII);
  private static final Set<String> PDF_FORBIDDEN =
      Set.of("JS", "JavaScript", "AA", "OpenAction", "EmbeddedFiles", "RichMedia", "XFA");
  private static final Set<String> PDF_ACTIONS =
      Set.of(
          "JavaScript",
          "Launch",
          "SubmitForm",
          "ImportData",
          "GoToR",
          "Rendition",
          "Movie",
          "Sound");
  private final Path root;
  private final String encodedKey;
  private final SecureRandom random = new SecureRandom();
  private final Semaphore operations = new Semaphore(2);

  public MaterialStorage(
      @Value("${CAREER_STORAGE_ROOT:./data/career}") String root,
      @Value("${CAREER_STORAGE_ENCRYPTION_KEY:}") String encodedKey) {
    this.root = Path.of(root).toAbsolutePath().normalize();
    this.encodedKey = encodedKey;
  }

  public final class Upload implements AutoCloseable {
    private final String name, mimeType, hash;
    private final byte[] bytes;

    private Upload(String name, String mimeType, byte[] bytes, String hash) {
      this.name = name;
      this.mimeType = mimeType;
      this.bytes = bytes;
      this.hash = hash;
    }

    public String name() {
      return name;
    }

    public String mimeType() {
      return mimeType;
    }

    public byte[] bytes() {
      return bytes;
    }

    public String hash() {
      return hash;
    }

    @Override
    public void close() {
      Arrays.fill(bytes, (byte) 0);
      operations.release();
    }
  }

  public Upload validate(MultipartFile file, MaterialInput.Category category) {
    key();
    if (file == null || file.isEmpty()) throw invalid("첨부할 파일을 선택해 주세요.");
    if (file.getSize() > MAX_BYTES) throw tooLarge();
    acquire();
    byte[] bytes = null;
    try (InputStream in = file.getInputStream()) {
      bytes = in.readNBytes((int) MAX_BYTES + 1);
      if (bytes.length > MAX_BYTES) throw tooLarge();
      String name = safeName(file.getOriginalFilename());
      String extension = name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
      String mime;
      if (extension.equals("pdf") && category != MaterialInput.Category.PHOTO) {
        validatePdf(bytes);
        mime = "application/pdf";
      } else if (Set.of("png", "jpg", "jpeg").contains(extension)) {
        mime = validateImage(bytes, extension);
      } else throw invalid("PDF·JPG·PNG 파일만 등록할 수 있습니다. 증명사진은 JPG·PNG를 사용해 주세요.");
      return new Upload(name, mime, bytes, hash(bytes));
    } catch (MaterialException e) {
      if (bytes != null) Arrays.fill(bytes, (byte) 0);
      operations.release();
      throw e;
    } catch (IOException | RuntimeException e) {
      if (bytes != null) Arrays.fill(bytes, (byte) 0);
      operations.release();
      throw invalid("파일을 읽을 수 없습니다. 손상 여부와 파일 형식을 확인해 주세요.");
    }
  }

  public String publish(long memberId, Upload upload) {
    Path staging = null;
    try {
      initialize();
      Path owner = root.resolve(Long.toString(memberId));
      directory(owner);
      String storageKey = memberId + "/" + UUID.randomUUID() + ".bin";
      byte[] nonce = new byte[12];
      random.nextBytes(nonce);
      Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
      cipher.init(Cipher.ENCRYPT_MODE, key(), new GCMParameterSpec(128, nonce));
      cipher.updateAAD(HEADER);
      byte[] encrypted = cipher.doFinal(upload.bytes());
      staging = Files.createTempFile(root.resolve(".staging"), "cipher-", ".upload");
      permission(staging, "rw-------");
      try (OutputStream out = Files.newOutputStream(staging)) {
        out.write(HEADER);
        out.write(nonce);
        out.write(encrypted);
      }
      Files.move(staging, resolve(storageKey), StandardCopyOption.ATOMIC_MOVE);
      return storageKey;
    } catch (IOException | GeneralSecurityException e) {
      throw unavailable();
    } finally {
      if (staging != null)
        try {
          Files.deleteIfExists(staging);
        } catch (IOException ignored) {
          /* 암호문 임시 파일은 정리 작업에서 재시도한다. */
        }
    }
  }

  /** 인증 태그와 원본 해시를 모두 확인한 뒤에만 응답 바이트를 제공한다. */
  public Content read(String storageKey, long expectedSize, String expectedHash) {
    key();
    acquire();
    try {
      Path path = resolve(storageKey);
      if (!Files.isRegularFile(path, LinkOption.NOFOLLOW_LINKS)
          || Files.size(path) != expectedSize + HEADER.length + 12 + 16
          || expectedSize < 1
          || expectedSize > MAX_BYTES) throw unavailable();
      byte[] blob = Files.readAllBytes(path);
      ByteBuffer data = ByteBuffer.wrap(blob);
      byte[] header = new byte[HEADER.length];
      data.get(header);
      if (!Arrays.equals(header, HEADER)) throw unavailable();
      byte[] nonce = new byte[12];
      data.get(nonce);
      Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
      cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, nonce));
      cipher.updateAAD(HEADER);
      byte[] bytes = cipher.doFinal(blob, HEADER.length + 12, blob.length - HEADER.length - 12);
      if (bytes.length != expectedSize || !hash(bytes).equals(expectedHash)) {
        Arrays.fill(bytes, (byte) 0);
        throw unavailable();
      }
      return new Content(bytes);
    } catch (IOException | GeneralSecurityException | RuntimeException e) {
      operations.release();
      if (e instanceof MaterialException material) throw material;
      throw unavailable();
    }
  }

  public final class Content implements AutoCloseable {
    private final byte[] bytes;

    private Content(byte[] bytes) {
      this.bytes = bytes;
    }

    public byte[] bytes() {
      return bytes;
    }

    @Override
    public void close() {
      Arrays.fill(bytes, (byte) 0);
      operations.release();
    }
  }

  public void remove(String storageKey) {
    try {
      Files.deleteIfExists(resolve(storageKey));
    } catch (IOException e) {
      throw unavailable();
    }
  }

  private SecretKeySpec key() {
    try {
      byte[] bytes = Base64.getDecoder().decode(encodedKey);
      if (bytes.length != 32) throw unavailable();
      return new SecretKeySpec(bytes, "AES");
    } catch (IllegalArgumentException e) {
      throw unavailable();
    }
  }

  private void initialize() throws IOException {
    directory(root);
    directory(root.resolve(".staging"));
  }

  private void directory(Path path) throws IOException {
    for (Path cursor = path; cursor != null; cursor = cursor.getParent()) {
      if (Files.isSymbolicLink(cursor)) throw unavailable();
    }
    Files.createDirectories(path);
    permission(path, "rwx------");
  }

  private Path resolve(String key) {
    if (key == null || !key.matches("[1-9][0-9]*/[a-f0-9-]{36}\\.bin")) throw unavailable();
    Path path = root.resolve(key).normalize();
    if (!path.startsWith(root)) throw unavailable();
    for (Path cursor = path; cursor != null; cursor = cursor.getParent()) {
      if (Files.isSymbolicLink(cursor)) throw unavailable();
    }
    return path;
  }

  private static void permission(Path path, String value) throws IOException {
    if (Files.getFileStore(path).supportsFileAttributeView("posix")) {
      Files.setPosixFilePermissions(path, PosixFilePermissions.fromString(value));
    }
  }

  private void acquire() {
    if (!operations.tryAcquire())
      throw new MaterialException(
          HttpStatus.TOO_MANY_REQUESTS, "FILE_PROCESSING_BUSY", "파일 처리 중입니다. 잠시 후 다시 시도해 주세요.");
  }

  private static String safeName(String name) {
    if (name == null
        || name.isBlank()
        || name.length() > 255
        || name.indexOf('.') < 1
        || name.chars()
            .anyMatch(c -> Character.isISOControl(c) || c == '/' || c == '\\' || c == ':')) {
      throw invalid("파일 이름을 확인해 주세요.");
    }
    return name;
  }

  private static String validateImage(byte[] bytes, String extension) throws IOException {
    try (var input = new MemoryCacheImageInputStream(new ByteArrayInputStream(bytes))) {
      var readers = ImageIO.getImageReaders(input);
      if (!readers.hasNext()) throw invalid("이미지 파일을 읽을 수 없습니다.");
      var reader = readers.next();
      try {
        reader.setInput(input, true, true);
        String format = reader.getFormatName().toLowerCase(Locale.ROOT);
        if (!(format.equals("png") && extension.equals("png"))
            && !(format.equals("jpeg") && Set.of("jpg", "jpeg").contains(extension))) {
          throw invalid("파일 확장자와 실제 이미지 형식이 다릅니다.");
        }
        int width = reader.getWidth(0), height = reader.getHeight(0);
        if (width < 1
            || height < 1
            || width > 10000
            || height > 10000
            || (long) width * height > 25000000) throw invalid("이미지는 2,500만 화소 이하로 등록해 주세요.");
        var image = reader.read(0);
        if (image == null) throw invalid("이미지 파일이 손상되었습니다.");
        image.flush();
        return format.equals("png") ? "image/png" : "image/jpeg";
      } finally {
        reader.dispose();
      }
    }
  }

  private static void validatePdf(byte[] bytes) throws IOException {
    if (bytes.length < 12 || !new String(bytes, 0, 5, StandardCharsets.US_ASCII).equals("%PDF-")) {
      throw invalid("PDF 파일 형식이 올바르지 않습니다.");
    }
    String tail =
        new String(
            bytes,
            Math.max(0, bytes.length - 1024),
            Math.min(bytes.length, 1024),
            StandardCharsets.ISO_8859_1);
    if (!tail.stripTrailing().endsWith("%%EOF")) throw invalid("PDF 파일이 완전하지 않습니다.");
    try (var document = Loader.loadPDF(bytes)) {
      if (document.isEncrypted()
          || document.getNumberOfPages() < 1
          || document.getNumberOfPages() > 500) {
        throw invalid("암호화되지 않은 500페이지 이하 PDF를 사용해 주세요.");
      }
      Set<COSBase> visited = Collections.newSetFromMap(new IdentityHashMap<>());
      ArrayDeque<COSBase> pending = new ArrayDeque<>();
      pending.add(document.getDocumentCatalog().getCOSObject());
      while (!pending.isEmpty()) {
        COSBase value = pending.removeFirst();
        if (!visited.add(value)) continue;
        if (visited.size() > 100000) throw invalid("PDF 구조가 너무 복잡합니다.");
        if (value instanceof COSObject object) {
          if (object.getObject() != null) pending.add(object.getObject());
        } else if (value instanceof COSDictionary dictionary) {
          for (COSName name : dictionary.keySet()) {
            if (PDF_FORBIDDEN.contains(name.getName()))
              throw invalid("스크립트·첨부·자동 동작이 없는 PDF를 사용해 주세요.");
            COSBase child = dictionary.getItem(name);
            if (name.getName().equals("URI")
                && dictionary.getDictionaryObject(name) instanceof COSString uri) {
              try {
                String scheme = java.net.URI.create(uri.getString()).getScheme();
                if (scheme == null
                    || !Set.of("https", "http", "mailto").contains(scheme.toLowerCase(Locale.ROOT)))
                  throw invalid("허용되지 않는 링크 동작이 포함된 PDF입니다.");
              } catch (IllegalArgumentException e) {
                throw invalid("올바르지 않은 링크가 포함된 PDF입니다.");
              }
            }
            if (name.getName().equals("S")
                && dictionary.getDictionaryObject(name) instanceof COSName action
                && PDF_ACTIONS.contains(action.getName())) {
              throw invalid("자동 실행 동작이 포함된 PDF는 등록할 수 없습니다.");
            }
            if (child != null) pending.add(child);
          }
        } else if (value instanceof COSArray array) {
          for (COSBase child : array) if (child != null) pending.add(child);
        }
      }
    }
  }

  static String hash(byte[] bytes) {
    try {
      return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }

  static MaterialException invalid(String message) {
    return new MaterialException(HttpStatus.BAD_REQUEST, "FILE_TYPE_INVALID", message);
  }

  static MaterialException tooLarge() {
    return new MaterialException(
        HttpStatus.PAYLOAD_TOO_LARGE, "FILE_TOO_LARGE", "파일은 10MiB 이하로 등록해 주세요.");
  }

  static MaterialException unavailable() {
    return new MaterialException(
        HttpStatus.SERVICE_UNAVAILABLE,
        "STORAGE_UNAVAILABLE",
        "파일 저장소를 사용할 수 없습니다. 잠시 후 다시 시도해 주세요.");
  }
}
