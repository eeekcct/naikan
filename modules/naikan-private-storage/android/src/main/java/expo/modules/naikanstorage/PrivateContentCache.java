package expo.modules.naikanstorage;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.attribute.BasicFileAttributes;
import java.nio.file.attribute.FileTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.regex.Pattern;

/** Bounded raw body cache; all entry points run under the single PrivateStorage owner. */
final class PrivateContentCache {
  interface FreeSpace { long bytes() throws IOException; }
  record Body(String etag, byte[] bytes) {}
  private record Row(String name, long lastUsed) {}
  private record State(long charged, List<Row> rows, long nextUse, int artifacts) {}

  static final long LIMIT = 100L * 1024 * 1024;
  private static final int MAX_BODY = 10 * 1024 * 1024;
  private static final int MAX_ETAG = 512;
  private static final int MAX_ROWS = 1024;
  private static final int MAX_ARTIFACTS = 2 * MAX_ROWS;
  private static final long ALLOCATION_UNIT = 64L * 1024;
  private static final long INITIAL_TIME = 946_684_800_000L;
  private static final long TIME_STEP = 2000;
  private static final int HEADER_BYTES = Short.BYTES;
  private static final String SHA_PATTERN = "(?:[0-9a-f]{40}|[0-9a-f]{64})";
  private static final String REPOSITORY = "data-[1-9][0-9]{0,15}-[1-9][0-9]{0,15}";
  private static final String PREFIX = REPOSITORY + "\\.cache-";
  private static final Pattern SHA = Pattern.compile(SHA_PATTERN);
  private static final Pattern OWNED = Pattern.compile(PREFIX + ".*", Pattern.DOTALL);
  private static final Pattern STANDALONE = Pattern.compile(REPOSITORY + "(?:\\.(?:stage|orphan))?");
  private static final Pattern ROW_NAME = Pattern.compile(PREFIX + SHA_PATTERN + "-" + SHA_PATTERN);
  private static final Pattern ETAG = Pattern.compile("(?:W/)?\"[!#-~]*\"");
  private final Path root;
  private final PrivateStorage storage;

  PrivateContentCache(Path root, PrivateStorage storage) {
    this.root = root;
    this.storage = storage;
  }

  Body read(String scope, String commit, String blob, int maximum, PrivateStorage.Checkpoint guard) throws Exception {
    if (maximum < 0 || maximum > MAX_BODY) throw new IOException();
    String name = name(scope, commit, blob);
    guard.check();
    byte[] packed = storage.openData(name, maximum + MAX_ETAG + HEADER_BYTES, guard);
    guard.check();
    if (packed == null) return null;
    if (packed.length < HEADER_BYTES) throw new IOException();
    var input = ByteBuffer.wrap(packed);
    int len = Short.toUnsignedInt(input.getShort());
    if (len < 2 || len > MAX_ETAG || len > input.remaining() || input.remaining() - len > maximum) throw new IOException();
    var etag = new String(packed, HEADER_BYTES, len, StandardCharsets.US_ASCII);
    if (!ETAG.matcher(etag).matches()) throw new IOException();
    var bytes = new byte[input.remaining() - len];
    input.position(HEADER_BYTES + len);
    input.get(bytes);
    var state = scan(guard);
    guard.check();
    storage.touchCache(name, FileTime.fromMillis(state.nextUse()), guard);
    guard.check();
    return new Body(etag, bytes);
  }

  boolean put(String scope, String commit, String blob, Body body, long limit, long minimumFree,
      FreeSpace free, PrivateStorage.Checkpoint guard) throws Exception {
    if (limit < 0 || limit > LIMIT || minimumFree < 0 || body == null || body.bytes() == null ||
        body.bytes().length > MAX_BODY || body.etag() == null || body.etag().length() > MAX_ETAG ||
        !ETAG.matcher(body.etag()).matches()) throw new IOException();
    String name = name(scope, commit, blob);
    int len = HEADER_BYTES + body.etag().length() + body.bytes().length;
    long incoming = charge(len + PrivateStorage.FRAME_OVERHEAD);
    var state = scan(guard);
    var old = state.rows().stream().filter(row -> row.name().equals(name)).findFirst();
    // Do not evict the old representation to make a staged replacement fit.
    long mandatory = ALLOCATION_UNIT + incoming + (old.isPresent() ? charge(existingSize(name)) : 0);
    if (mandatory > limit) return false;
    for (;;) {
      guard.check();
      if (fits(state, name, incoming, limit, minimumFree, free)) break;
      var victim = state.rows().stream().filter(row -> !row.name().equals(name))
          .min(Comparator.comparingLong(Row::lastUsed).thenComparing(Row::name));
      if (victim.isEmpty()) return false;
      guard.check();
      storage.evictCache(victim.get().name(), guard);
      state = scan(guard); // Re-measure usable space in the next admission test.
    }
    byte[] packed = ByteBuffer.allocate(len).putShort((short) body.etag().length())
        .put(body.etag().getBytes(StandardCharsets.US_ASCII)).put(body.bytes()).array();
    storage.sealData(name, packed, len, FileTime.fromMillis(state.nextUse()), () -> {
      // Encryption can take time; recheck ledger, actual free space and the guard at allocation.
      if (!fits(scan(guard), name, incoming, limit, minimumFree, free)) throw new IOException();
      guard.check();
    }, guard);
    guard.check();
    return true;
  }

  void requireStandaloneAllocation(int frameBytes, long limit, long minimumFree, FreeSpace free,
      PrivateStorage.Checkpoint guard) throws IOException {
    // Do not evict siblings or credit the old file or any pre-existing stage before writing.
    if (!fitsAllocation(scan(guard), charge(frameBytes), limit, minimumFree, free)) throw new IOException();
    guard.check();
  }

  private static boolean fits(State state, String name, long incoming, long limit, long minimumFree,
      FreeSpace free) throws IOException {
    return fitsAllocation(state, incoming, limit, minimumFree, free) &&
        (state.rows().size() < MAX_ROWS || state.rows().stream().anyMatch(row -> row.name().equals(name)));
  }

  private static boolean fitsAllocation(State state, long incoming, long limit, long minimumFree, FreeSpace free)
      throws IOException {
    long available = free.bytes();
    if (available < 0) throw new IOException();
    return state.charged() <= limit - incoming && available >= incoming && available - incoming >= minimumFree &&
        state.artifacts() < MAX_ARTIFACTS;
  }

  private static long charge(long length) throws IOException {
    if (length < 0 || length > LIMIT) throw new IOException();
    return ALLOCATION_UNIT + ((length + ALLOCATION_UNIT - 1) / ALLOCATION_UNIT) * ALLOCATION_UNIT;
  }

  private long existingSize(String name) throws IOException {
    return Files.readAttributes(root.resolve(name), BasicFileAttributes.class, LinkOption.NOFOLLOW_LINKS).size();
  }

  private State scan(PrivateStorage.Checkpoint guard) throws IOException {
    guard.check();
    var rows = new ArrayList<Row>();
    long charged = ALLOCATION_UNIT, last = INITIAL_TIME;
    int artifacts = 0;
    try (var entries = Files.newDirectoryStream(root)) {
      for (var entry : entries) {
        String name = entry.getFileName().toString();
        if (!OWNED.matcher(name).matches() && !STANDALONE.matcher(name).matches()) continue;
        guard.check();
        if (++artifacts > MAX_ARTIFACTS) throw new IOException();
        var attr = Files.readAttributes(entry, BasicFileAttributes.class, LinkOption.NOFOLLOW_LINKS);
        if (!attr.isRegularFile()) throw new IOException();
        // Standalone fixture records and staged/orphaned bytes count but are not LRU victims or hits.
        charged += charge(attr.size());
        if (ROW_NAME.matcher(name).matches()) {
          if (rows.size() >= MAX_ROWS) throw new IOException();
          long used = attr.lastModifiedTime().toMillis();
          if (used < INITIAL_TIME || used > Long.MAX_VALUE - TIME_STEP) throw new IOException();
          last = Math.max(last, used);
          rows.add(new Row(name, used));
        }
      }
    }
    return new State(charged, rows, last + TIME_STEP, artifacts);
  }

  private static String name(String scope, String commit, String blob) throws IOException {
    if (commit == null || blob == null || !SHA.matcher(commit).matches() || !SHA.matcher(blob).matches()) throw new IOException();
    return scope + ".cache-" + commit + "-" + blob;
  }
}