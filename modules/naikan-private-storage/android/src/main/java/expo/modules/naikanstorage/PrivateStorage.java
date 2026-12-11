package expo.modules.naikanstorage;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.nio.file.DirectoryIteratorException;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.NoSuchFileException;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.StandardOpenOption;
import java.nio.file.attribute.BasicFileAttributes;
import java.nio.file.attribute.FileTime;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;
import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Single-process, single-owner store. There are no cached record values. */
final class PrivateStorage {
  interface DirectorySync { void sync(Path directory) throws IOException; }
  interface Checkpoint {
    void check() throws IOException;
    default void publish(Checkpoint mutation) throws IOException { checkAccess(this); mutation.check(); }
  }
  private static final class AdmissionLost extends IOException {
    private static final long serialVersionUID = 1L;
  }
  static void checkAccess(Checkpoint guard) throws IOException {
    try { guard.check(); }
    catch (IOException failure) { throw new AdmissionLost(); }
  }
  interface Key {
    SecretKey get(boolean create) throws Exception;
    void reset() throws Exception;
  }

  enum Record {
    SESSION, PURGE
  }

  private static final int CREDENTIAL_LIMIT = 2048;
  private static final int PRIVATE_LIMIT = 64 * 1024;
  private static final int JOURNAL_SIZE = 2 * Long.BYTES;
  private static final long MAX_SAFE_ID = 9_007_199_254_740_991L;
  private static final int IV_SIZE = 12;
  private static final int TAG_SIZE = 16;
  static final int FRAME_OVERHEAD = IV_SIZE + TAG_SIZE;
  private static final byte[] STAMP = {1};
  private static final String FENCE = "purge.block";
  private static final String SCOPE = "purge";
  private static final String SESSION_PREFIX = "session-";
  private static final String STAGE_SUFFIX = ".stage";
  // Process lifetime, not Activity, bridge, or storage-owner lifetime.
  private static final ConcurrentHashMap<Path, PurgeBoundary> BOUNDARIES = new ConcurrentHashMap<>();
  private static final class PurgeBoundary {
    final Object admission = new Object();
    volatile byte[] awaitingJournal;
    byte[] activeLogout;
    byte[] retryScope;
    volatile byte[] failedClear;
    boolean publishingLogout;
    boolean journalUncertain;
    volatile long generation;
  }
  private final Path root;
  private final PurgeBoundary boundary;
  private final DirectorySync disk;
  private final Key credentialKey;
  private final Key dataKey;
  private final Checkpoint device;
  private final long sharedLimit;
  private final long sharedMinimumFree;
  private final PrivateContentCache.FreeSpace sharedFree;
  private final PrivateContentCache cache;
  private final PrivateReading reading;
  private boolean initialized;
  private byte[] verifiedScope;
  private byte[] lastRetry;
  private long generation;

  PrivateStorage(Path root, DirectorySync disk, Key credentialKey, Key dataKey) {
    this(root, disk, credentialKey, dataKey, () -> {});
  }

  PrivateStorage(Path root, DirectorySync disk, Key credentialKey, Key dataKey, Checkpoint device) {
    this(root, disk, credentialKey, dataKey, device, PrivateContentCache.LIMIT, 0,
        () -> Files.getFileStore(root).getUsableSpace());
  }

  PrivateStorage(Path root, DirectorySync disk, Key credentialKey, Key dataKey, Checkpoint device,
      long sharedLimit, long sharedMinimumFree, PrivateContentCache.FreeSpace sharedFree) {
    if (sharedLimit < 0 || sharedLimit > PrivateContentCache.LIMIT || sharedMinimumFree < 0 || sharedFree == null) {
      throw new IllegalArgumentException();
    }
    this.root = root.toAbsolutePath().normalize();
    this.boundary = BOUNDARIES.computeIfAbsent(this.root, unused -> new PurgeBoundary());
    this.disk = disk;
    this.credentialKey = credentialKey;
    this.dataKey = dataKey;
    this.device = device;
    this.sharedLimit = sharedLimit;
    this.sharedMinimumFree = sharedMinimumFree;
    this.sharedFree = sharedFree;
    this.cache = new PrivateContentCache(this.root, this);
    this.reading = new PrivateReading(this);
  }

  record Position(String workId, String editionId, String chapterId, String anchor, long order) {}

  synchronized List<Position> readPositions(long account, long repository) throws Exception {
    requireAvailable(Record.SESSION);
    var result = reading.load(dataName(account, repository) + ".position");
    requireAvailable(Record.SESSION);
    return result;
  }

  synchronized void savePosition(long account, long repository, Position position, Checkpoint guard) throws Exception {
    requireAvailable(Record.SESSION);
    String name = dataName(account, repository) + ".position";
    reading.save(name, accountSettings(account), position, guard);
  }

  synchronized Integer readReadingSize(long account) throws Exception {
    requireAvailable(Record.SESSION);
    var result = reading.readSize(accountSettings(account));
    requireAvailable(Record.SESSION);
    return result;
  }

  synchronized void saveReadingSize(long account, int size, Checkpoint guard) throws Exception {
    requireAvailable(Record.SESSION);
    reading.saveSize(accountSettings(account), size, guard);
  }

  private static String accountSettings(long account) throws IOException {
    validateId(account);
    return "data-" + account + "-0.reading";
  }

  synchronized PrivateContentCache.Body cacheRead(long account, long repository, String commit, String blob,
      int maximum, Checkpoint guard) throws Exception {
    return cache.read(dataName(account, repository), commit, blob, maximum, guarded(guard));
  }

  synchronized boolean cachePut(long account, long repository, String commit, String blob,
      PrivateContentCache.Body body, long limit, long minimumFree, PrivateContentCache.FreeSpace free,
      Checkpoint guard) throws Exception {
    if (limit < 0 || limit > PrivateContentCache.LIMIT || minimumFree < 0) throw new IOException();
    return cache.put(dataName(account, repository), commit, blob, body, Math.min(sharedLimit, limit),
        Math.max(sharedMinimumFree, minimumFree), () -> Math.min(sharedFree.bytes(), free.bytes()), guarded(guard));
  }

  boolean cachePut(long account, long repository, String commit, String blob,
      PrivateContentCache.Body body, Checkpoint guard) throws Exception {
    return cachePut(account, repository, commit, blob, body, sharedLimit, sharedMinimumFree, sharedFree, guard);
  }

  long cacheGeneration() { return boundary.generation; }

  private Checkpoint guarded(Checkpoint guard) {
    return new Checkpoint() {
      @Override public void check() throws IOException { requireAvailable(Record.SESSION); guard.check(); }
      @Override public void publish(Checkpoint mutation) throws IOException {
        checkAccess(() -> requireAvailable(Record.SESSION));
        guard.publish(mutation);
      }
    };
  }

  // Only for delegates called under this owner's monitor with private access already checked.
  byte[] openData(String name, int maximum) throws Exception {
    device.check();
    return open(name, name, maximum, dataKey);
  }

  void sealData(String name, byte[] data, int maximum, FileTime time,
      Checkpoint allocate, Checkpoint publishGuard) throws Exception {
    seal(name, data, maximum, dataKey, time, guarded(allocate), guarded(publishGuard));
    device.check();
  }

  byte[] openData(String name, int maximum, Checkpoint guard) throws Exception {
    return open(name, name, maximum, dataKey, guard);
  }

  void touchCache(String name, FileTime time, Checkpoint guard) throws IOException {
    synchronized (boundary) { touchAvailableCache(name, time, guard); }
  }

  private void touchAvailableCache(String name, FileTime time, Checkpoint guard) throws IOException {
    var path = root.resolve(name);
    guard.check();
    try (var file = FileChannel.open(path, LinkOption.NOFOLLOW_LINKS, StandardOpenOption.WRITE)) {
      synchronized (boundary.admission) {
        guard.publish(() -> Files.setLastModifiedTime(path, time));
      }
      file.force(true);
    } catch (AdmissionLost revoked) {
      throw revoked;
    } catch (IOException failure) {
      initialized = false;
      throw failure;
    }
  }

  void evictCache(String name, Checkpoint guard) throws IOException {
    synchronized (boundary) {
      try {
        synchronized (boundary.admission) {
          guard.publish(() -> Files.delete(root.resolve(name)));
        }
        disk.sync(root);
      } catch (AdmissionLost revoked) {
        throw revoked;
      } catch (IOException failure) {
        initialized = false;
        throw failure;
      }
    }
  }

  synchronized void initialize() throws Exception {
    synchronized (boundary) { initializeOwner(); }
  }

  private void initializeOwner() throws Exception {
    if (boundary.failedClear != null) throw new IOException();
    initialized = false;
    verifiedScope = null;
    lastRetry = null;
    device.check();
    if (attributes(root) == null) Files.createDirectory(root);
    if (!Files.isDirectory(root, LinkOption.NOFOLLOW_LINKS)) throw new IOException();
    disk.sync(root.getParent());
    byte[] stamp = read("install", STAMP.length);
    if (stamp == null) {
      // Never reset over a pending or ambiguous purge, even if the stamp is missing.
      if (boundary.journalUncertain || boundary.awaitingJournal != null || boundary.activeLogout != null ||
          exists(SCOPE) || exists(SCOPE + STAGE_SUFFIX)) throw new IOException();
      requireNoFence();
      // The stamp is published last, after scoped deletion and key reset.
      try (var entries = Files.newDirectoryStream(root)) {
        for (var entry : entries) Files.delete(entry);
      }
      disk.sync(root);
      try (var entries = Files.newDirectoryStream(root)) {
        if (entries.iterator().hasNext()) throw new IOException();
      }
      credentialKey.reset();
      dataKey.reset();
      if (credentialKey.get(true) == null || dataKey.get(true) == null) throw new IOException();
      replace("install", STAMP);
    } else if (!Arrays.equals(stamp, STAMP)) {
      throw new IOException();
    }
    disk.sync(root);
    generation = boundary.generation;
    initialized = true;
  }

  synchronized byte[] readCredential(Record record) throws Exception {
    requireAvailable(record);
    long owner = credentialOwner();
    byte[] result = null;
    if (owner != 0) {
      String name = SESSION_PREFIX + owner;
      result = open(name, name, CREDENTIAL_LIMIT, credentialKey);
      if (result == null) throw new IOException(); // A stage alone is not a published session.
    }
    requireAvailable(record);
    return result;
  }

  synchronized void writeCredential(Record record, long account, byte[] data) throws Exception {
    requireAvailable(record);
    validateId(account);
    long owner = credentialOwner();
    if (owner != 0 && owner != account) throw new IOException();
    var guard = guarded(() -> {});
    seal(SESSION_PREFIX + account, data, CREDENTIAL_LIMIT, credentialKey, null, guard, guard);
    requireAvailable(record);
  }

  // The native owner is part of the atomic slot name and of the ciphertext AAD.
  // Discover it without requiring a recent credential authentication to finish a purge.
  private long credentialOwner() throws IOException {
    long owner = 0;
    try (var entries = Files.newDirectoryStream(root, "session*")) {
      for (var entry : entries) {
        String name = entry.getFileName().toString();
        if (!name.startsWith(SESSION_PREFIX)) throw new IOException();
        String id = name.substring(SESSION_PREFIX.length());
        if (id.endsWith(STAGE_SUFFIX)) id = id.substring(0, id.length() - STAGE_SUFFIX.length());
        long account;
        try { account = Long.parseLong(id); }
        catch (NumberFormatException invalid) { throw new IOException(); }
        validateId(account);
        if (!id.equals(Long.toString(account)) || (owner != 0 && owner != account)) throw new IOException();
        owner = account;
      }
    } catch (DirectoryIteratorException failure) {
      throw failure.getCause();
    }
    return owner;
  }

  private void requireCredentialScope(long account) throws IOException {
    long owner = credentialOwner();
    if (owner != 0 && owner != account) throw new IOException();
  }

  synchronized byte[] readPrivate(long account, long repository) throws Exception {
    requireAvailable(Record.SESSION);
    String name = dataName(account, repository);
    byte[] result = open(name, name, PRIVATE_LIMIT, dataKey);
    requireAvailable(Record.SESSION);
    return result;
  }

  synchronized void writePrivate(long account, long repository, byte[] data) throws Exception {
    requireAvailable(Record.SESSION);
    String name = dataName(account, repository);
    if (data.length == 0 || data.length > PRIVATE_LIMIT) throw new IOException();
    Checkpoint access = guarded(() -> {});
    Checkpoint allocate = () -> cache.requireStandaloneAllocation(data.length + FRAME_OVERHEAD,
        sharedLimit, sharedMinimumFree, sharedFree, access);
    allocate.check();
    // Reserve under the same monitor as cache mutations and purge. Recheck before stage creation.
    seal(name, data, PRIVATE_LIMIT, dataKey, null, allocate, access);
  }

  /** Acknowledged absence, or the authenticated scope [account, repository-or-zero]. */
  synchronized long[] readPendingPurge() throws Exception {
    return wireScope(pendingScope());
  }

  private static long[] wireScope(byte[] scope) {
    if (scope == null) return null;
    var ids = ByteBuffer.wrap(scope);
    return new long[]{ids.getLong(), ids.getLong()};
  }

  /** Acknowledge the synchronous process gate, before storage or device I/O. */
  boolean closeForLogout(long account) throws IOException {
    validateId(account);
    byte[] scope = ByteBuffer.allocate(JOURNAL_SIZE).putLong(account).putLong(0).array();
    latchLogout(scope);
    return true;
  }

  private void latchLogout(byte[] scope) throws IOException {
    synchronized (boundary.admission) {
      if ((boundary.awaitingJournal != null && !Arrays.equals(scope, boundary.awaitingJournal)) ||
          (boundary.failedClear != null && !Arrays.equals(scope, boundary.failedClear))) throw new IOException();
      if (boundary.awaitingJournal == null && boundary.failedClear == null) {
        boundary.awaitingJournal = scope;
        boundary.generation++;
      }
    }
  }

  /** Process-owned candidate scope for explicit retry. beginPurge still validates against disk. */
  synchronized long[] readPurgeRecovery() throws Exception {
    synchronized (boundary) {
      device.check();
      if (boundary.failedClear != null) return wireScope(boundary.failedClear);
      if (boundary.awaitingJournal != null) return wireScope(boundary.awaitingJournal);
      if (boundary.activeLogout != null) return wireScope(boundary.activeLogout);
      return boundary.journalUncertain ? wireScope(inspectPendingScope()) : null;
    }
  }

  synchronized void beginPurge(long account, Long repository) throws Exception {
    validateId(account);
    if (repository != null) validateId(repository);
    byte[] scope = ByteBuffer.allocate(JOURNAL_SIZE).putLong(account)
        .putLong(repository == null ? 0L : repository).array();
    synchronized (boundary) { beginPurge(scope, account, repository); }
  }

  private void beginPurge(byte[] scope, long account, Long repository) throws Exception {
    if (boundary.failedClear != null) {
      rearmFailedClear(scope, account);
      return;
    }
    if (boundary.awaitingJournal != null && !Arrays.equals(scope, boundary.awaitingJournal)) throw new IOException();
    if (boundary.activeLogout != null && !Arrays.equals(scope, boundary.activeLogout)) throw new IOException();
    if (boundary.retryScope != null && !Arrays.equals(scope, boundary.retryScope)) throw new IOException();
    try {
      if (!initialized && (boundary.awaitingJournal != null || boundary.activeLogout != null)) initializeOwner();
      requireInitialized();
    } catch (IOException failure) {
      if (repository == null) latchLogout(scope);
      throw failure;
    }
    // Reconcile our own fence only for the retained exact publication scope.
    boolean ownFence = boundary.publishingLogout && Arrays.equals(scope, boundary.awaitingJournal);
    if (ownFence) {
      if (exists(FENCE + STAGE_SUFFIX) || (exists(FENCE) && !Arrays.equals(read(FENCE, STAMP.length), STAMP))) throw new IOException();
    } else requireNoFence();
    verifiedScope = null;
    byte[] pending;
    boolean hasStage = exists(SCOPE + ".stage");
    if (hasStage && exists(SCOPE)) throw new IOException();
    try {
      pending = readScope(hasStage ? SCOPE + ".stage" : SCOPE);
    } catch (Exception failure) {
      // A failed widening request must not let a future reader clear an older journal.
      replace(FENCE, STAMP);
      throw failure;
    }
    boolean same = Arrays.equals(scope, pending);
    boolean knownMissing = pending == null && !hasStage && Arrays.equals(scope, boundary.activeLogout);
    if (boundary.journalUncertain && !same && !ownFence && !knownMissing) throw new IOException();
    if (pending != null && !same && (repository != null || ByteBuffer.wrap(pending).getLong() != account)) {
      throw new IOException();
    }
    try {
      requireCredentialScope(account);
    } catch (IOException failure) {
      // Keep the denial durable without replacing any journal or deleting any private data.
      replace(FENCE, STAMP);
      throw failure;
    }
    if (repository == null) latchLogout(scope);
    if (!same || hasStage || ownFence) {
      if (repository == null) boundary.publishingLogout = true;
      publishPurge(scope);
    } else disk.sync(root);
    if (repository == null) {
      synchronized (boundary.admission) {
        boundary.activeLogout = scope;
        boundary.awaitingJournal = null; // The exact scope is acknowledged on disk.
        boundary.publishingLogout = false;
      }
    }
    boundary.retryScope = null;
    boundary.journalUncertain = false;
    lastRetry = null;
  }

  // Only an explicit retry of the exact failed clear can re-acknowledge the directory.
  // Keep normal access disabled until a durable journal again guards the entire store.
  private void rearmFailedClear(byte[] requested, long account) throws Exception {
    if (!Arrays.equals(requested, boundary.failedClear)) throw new IOException();
    device.check();
    disk.sync(root);
    if (!Arrays.equals(read("install", STAMP.length), STAMP)) throw new IOException();
    byte[] pending = inspectPendingScope();
    if (pending != null && !Arrays.equals(pending, boundary.failedClear)) throw new IOException();
    requireCredentialScope(account);
    if (pending == null) publishPurge(boundary.failedClear);
    device.check();
    if (ByteBuffer.wrap(requested).getLong(Long.BYTES) == 0) boundary.activeLogout = requested;
    boundary.failedClear = null;
    boundary.retryScope = null;
    lastRetry = null;
    initialized = true;
  }

  private void publishPurge(byte[] scope) throws Exception {
    // Fence is plaintext but fixed and non-identifying. It must survive independent of crypto.
    replace(FENCE, STAMP);
    seal(SCOPE, scope, JOURNAL_SIZE, dataKey);
    try {
      Files.delete(root.resolve(FENCE));
      disk.sync(root);
    } catch (IOException failure) {
      initialized = false;
      throw failure;
    }
  }

  synchronized void finishPurge() throws Exception {
    synchronized (boundary) { finishRecordedPurge(); }
  }

  private void finishRecordedPurge() throws Exception {
    verifiedScope = null;
    // A deliberate same-owner invocation can recover an inventory failure (no
    // clear attempted). Other owners must re-acknowledge the exact journal.
    if (initialized && lastRetry != null && Arrays.equals(lastRetry, boundary.retryScope)) {
      requireInitialized();
      if (!Arrays.equals(inspectPendingScope(), lastRetry)) throw new IOException();
      disk.sync(root);
      boundary.retryScope = null;
      lastRetry = null;
    }
    byte[] scope = pendingScope();
    if (scope == null) throw new IOException();
    try {
      purgeScope(scope, true);
      disk.sync(root);
    } catch (IOException failure) {
      initialized = false;
      rememberRetry(scope);
      throw failure;
    }
  }

  synchronized void verifyPurge() throws Exception {
    synchronized (boundary) { verifyRecordedPurge(); }
  }

  private void verifyRecordedPurge() throws Exception {
    verifiedScope = null;
    byte[] scope = pendingScope();
    if (scope == null) throw new IOException();
    try {
      purgeScope(scope, false);
      disk.sync(root);
      verifiedScope = scope;
    } catch (IOException failure) {
      rememberRetry(scope);
      throw failure;
    }
  }

  synchronized void clearPurge() throws Exception {
    synchronized (boundary) { clearRecordedPurge(); }
  }

  private void clearRecordedPurge() throws Exception {
    byte[] scope = pendingScope();
    if (scope == null || !Arrays.equals(scope, verifiedScope)) throw new IOException();
    verifiedScope = null;
    try { purgeScope(scope, false); }
    catch (IOException failure) { rememberRetry(scope); throw failure; }
    try {
      Files.delete(root.resolve(SCOPE));
      disk.sync(root);
      if (exists(SCOPE) || exists(SCOPE + ".stage")) throw new IOException();
    } catch (IOException failure) {
      initialized = false;
      boundary.failedClear = scope;
      throw failure;
    }
    if (ByteBuffer.wrap(scope).getLong(Long.BYTES) == 0) {
      boundary.activeLogout = null;
      generation = boundary.generation;
    }
  }

  private void rememberRetry(byte[] scope) {
    if (ByteBuffer.wrap(scope).getLong(Long.BYTES) == 0) {
      lastRetry = scope;
      boundary.activeLogout = scope;
      boundary.retryScope = scope;
    }
  }

  private byte[] pendingScope() throws Exception {
    synchronized (boundary) {
      requireInitialized();
      if (boundary.awaitingJournal != null || boundary.failedClear != null || boundary.retryScope != null || boundary.journalUncertain) throw new IOException();
      try {
        byte[] scope = inspectPendingScope();
        if (boundary.activeLogout != null && !Arrays.equals(scope, boundary.activeLogout)) throw new IOException();
        return scope;
      } catch (Exception indeterminate) {
        boundary.journalUncertain = true;
        throw indeterminate;
      }
    }
  }

  private byte[] inspectPendingScope() throws Exception {
    requireNoFence();
    if (exists(SCOPE + ".stage")) throw new IOException();
    return readScope(SCOPE);
  }

  private byte[] readScope(String name) throws Exception {
    byte[] scope = open(name, SCOPE, JOURNAL_SIZE, dataKey);
    if (scope == null) return null;
    if (scope.length != JOURNAL_SIZE) throw new IOException();
    var ids = ByteBuffer.wrap(scope);
    validateId(ids.getLong());
    long repository = ids.getLong();
    if (repository != 0) validateId(repository);
    return scope;
  }

  // Scan real entries, including stage/orphans, independently of any read path or index.
  private void purgeScope(byte[] scope, boolean remove) throws IOException {
    var ids = ByteBuffer.wrap(scope);
    long account = ids.getLong(), repository = ids.getLong();
    requireCredentialScope(account);
    String prefix = "data-" + account + "-";
    String item = prefix + repository;
    String credential = SESSION_PREFIX + account;
    try (var entries = Files.newDirectoryStream(root)) {
      for (var entry : entries) {
        String name = entry.getFileName().toString();
        boolean matches = repository == 0
            ? name.startsWith(prefix) || name.equals(credential) || name.equals(credential + STAGE_SUFFIX)
            : name.equals(item) || name.startsWith(item + ".");
        if (matches) {
          if (!remove) throw new IOException();
          Files.delete(entry);
        }
      }
    } catch (DirectoryIteratorException failure) {
      throw failure.getCause();
    }
  }

  private static String dataName(long account, long repository) throws IOException {
    validateId(account);
    validateId(repository);
    return "data-" + account + "-" + repository;
  }

  private static void validateId(long id) throws IOException {
    if (id <= 0 || id > MAX_SAFE_ID) throw new IOException();
  }

  private void requireAvailable(Record record) throws IOException {
    synchronized (boundary) {
      requireInitialized();
      if (generation != boundary.generation || boundary.awaitingJournal != null || boundary.activeLogout != null ||
          boundary.failedClear != null || boundary.retryScope != null || boundary.journalUncertain) throw new IOException();
      requireNoFence();
      if (record != Record.SESSION || exists(SCOPE) || exists(SCOPE + STAGE_SUFFIX)) throw new IOException();
    }
  }

  private void requireNoFence() throws IOException {
    if (exists(FENCE) || exists(FENCE + ".stage")) throw new IOException();
  }

  private boolean exists(String name) throws IOException {
    return attributes(root.resolve(name)) != null;
  }

  private void requireInitialized() throws IOException {
    if (!initialized) throw new IOException();
    device.check();
  }

  private byte[] open(String name, String authenticatedName, int max, Key keys) throws Exception {
    return open(name, authenticatedName, max, keys, () -> {});
  }

  private byte[] open(String name, String authenticatedName, int max, Key keys, Checkpoint guard) throws Exception {
    byte[] frame = read(name, max + IV_SIZE + TAG_SIZE, guard);
    if (frame == null) return null;
    if (frame.length <= IV_SIZE + TAG_SIZE) throw new IOException();
    var key = keys.get(false);
    if (key == null) throw new IOException();
    var cipher = Cipher.getInstance("AES/GCM/NoPadding");
    cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(TAG_SIZE * 8, frame, 0, IV_SIZE));
    cipher.updateAAD(authenticatedName.getBytes(StandardCharsets.US_ASCII));
    guard.check();
    byte[] result = cipher.doFinal(frame, IV_SIZE, frame.length - IV_SIZE);
    guard.check();
    return result;
  }

  private void seal(String name, byte[] data, int max, Key keys) throws Exception {
    seal(name, data, max, keys, null, () -> {}, () -> {});
  }

  private void seal(String name, byte[] data, int max, Key keys, FileTime time,
      Checkpoint allocate, Checkpoint publishGuard) throws Exception {
    if (data.length == 0 || data.length > max) throw new IOException();
    publishGuard.check();
    var key = keys.get(false);
    if (key == null) throw new IOException();
    var cipher = Cipher.getInstance("AES/GCM/NoPadding");
    cipher.init(Cipher.ENCRYPT_MODE, key);
    cipher.updateAAD(name.getBytes(StandardCharsets.US_ASCII));
    byte[] iv = cipher.getIV();
    if (iv.length != IV_SIZE) throw new IOException();
    byte[] sealed = cipher.doFinal(data);
    byte[] frame = Arrays.copyOf(iv, iv.length + sealed.length);
    System.arraycopy(sealed, 0, frame, iv.length, sealed.length);
    allocate.check();
    replace(name, frame, time, publishGuard);
  }

  private void replace(String name, byte[] data) throws IOException {
    replace(name, data, null, () -> {});
  }

  private void replace(String name, byte[] data, FileTime time, Checkpoint publishGuard) throws IOException {
    synchronized (boundary) { replaceUnderIoLock(name, data, time, publishGuard); }
  }

  private void replaceUnderIoLock(String name, byte[] data, FileTime time, Checkpoint publishGuard) throws IOException {
    Path stage = root.resolve(name + ".stage");
    Path target = root.resolve(name);
    publishGuard.check(); // No late stage may be created after an acknowledged purge.
    try {
      Files.deleteIfExists(stage);
      try (var file = FileChannel.open(stage, StandardOpenOption.CREATE_NEW, StandardOpenOption.WRITE)) {
        var bytes = ByteBuffer.wrap(data);
        while (bytes.position() < data.length) {
          bytes.limit(Math.min(bytes.position() + 64 * 1024, data.length));
          while (bytes.hasRemaining()) file.write(bytes);
          if (time != null) checkAccess(publishGuard);
        }
        if (time != null) Files.setLastModifiedTime(stage, time);
        file.force(true);
      }
      disk.sync(root); // The stage's directory entry must be recoverable before rename.
      synchronized (boundary.admission) {
        publishGuard.publish(() -> Files.move(stage, target, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING));
      }
      disk.sync(root);
    } catch (AdmissionLost revoked) {
      try {
        Files.deleteIfExists(stage);
        disk.sync(root);
        if (revoked.getSuppressed().length != 0) initialized = false;
      } catch (IOException failure) { initialized = false; throw failure; }
      throw revoked;
    } catch (IOException failure) {
      initialized = false;
      throw failure;
    }
  }


  private byte[] read(String name, int max) throws IOException {
    return read(name, max, () -> {});
  }

  private byte[] read(String name, int max, Checkpoint guard) throws IOException {
    guard.check();
    Path path = root.resolve(name);
    var attr = attributes(path);
    if (attr == null) return null;
    if (!attr.isRegularFile() || attr.size() > max) throw new IOException();
    try (var stream = Files.newInputStream(path, LinkOption.NOFOLLOW_LINKS)) {
      var result = new ByteArrayOutputStream();
      byte[] chunk = new byte[Math.min(64 * 1024, max + 1)];
      int count;
      while (true) {
        guard.check();
        if ((count = stream.read(chunk)) == -1) break;
        if (result.size() + count > max) throw new IOException();
        result.write(chunk, 0, count);
      }
      return result.toByteArray();
    }
  }

  private static BasicFileAttributes attributes(Path path) throws IOException {
    try {
      return Files.readAttributes(path, BasicFileAttributes.class, LinkOption.NOFOLLOW_LINKS);
    } catch (NoSuchFileException absent) {
      return null;
    }
  }
}