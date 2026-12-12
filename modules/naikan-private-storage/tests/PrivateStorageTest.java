package expo.modules.naikanstorage;

import java.io.IOException;
import java.nio.channels.FileChannel;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.Comparator;
import javax.crypto.AEADBadTagException;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;

public final class PrivateStorageTest {
  private static final byte[] FIXTURE = {11, 17, 26};
  private static final PrivateStorage.Checkpoint FIXTURE_WRITE = () -> {};

  public static void main(String[] args) throws Exception {
    if (args.length == 2 && (args[0].equals("cold-reading-previous") || args[0].equals("cold-reading-updated"))) {
      var owner = new PrivateStorage(Path.of(args[1]), new Disk(), fixtureKey(31), fixtureKey(47));
      owner.initialize();
      boolean updated = args[0].equals("cold-reading-updated");
      var rows = owner.readPositions(1, 2);
      check(rows.size() == 1);
      var row = rows.get(0);
      check(row.workId().equals("sample") && row.editionId().equals("first") &&
          row.chapterId().equals(updated ? "two" : "one") && row.anchor().equals(updated ? "updated" : "previous"));
      check(owner.readReadingSize(1) == (updated ? 30 : 22));
      return;
    }
    if (args.length == 2 && args[0].equals("cold-read")) {
      var owner = new PrivateStorage(Path.of(args[1]), new Disk(), fixtureKey(31), fixtureKey(47));
      owner.initialize();
      check(owner.readPendingPurge() == null);
      check(Arrays.equals(FIXTURE, owner.readCredential(PrivateStorage.Record.SESSION)));
      check(owner.readPositions(1, 2).get(0).anchor().equals("p:sample:1"));
      check(Arrays.equals(FIXTURE, owner.readPrivate(2, 2)));
      return;
    }
    Path temp = Files.createTempDirectory("naikan-storage-test-");
    try {
      standaloneReplacementSharesBudget(temp.resolve("standalone-budget"));
      standaloneReplacementNeedsFreeSpace(temp.resolve("standalone-free"));
      rejectsMismatchedLogout(temp.resolve("owner-guard"));
      rechecksPendingJournalAfterFailedClear(temp.resolve("clear-recheck"));
      unknownJournalCannotBecomeClean(temp.resolve("unknown-journal"));
      replacementChargesStandaloneArtifacts(temp);
      mailboxAcrossPurge(temp.resolve("cache-mailbox"));
      readingCommitAdmission(temp.resolve("reading-write"));
      var io = new Disk();
      var key = new Key();
      var dataKey = new Key();
      var root = temp.resolve("private");
      var first = new PrivateStorage(root, io, key, dataKey);
      first.initialize();
      check(first.readPendingPurge() == null);
      first.writeCredential(PrivateStorage.Record.SESSION, 1, FIXTURE);
      candidate(temp.resolve("candidate"), io, new Key(), new Key());
      var reopened = new PrivateStorage(root, io, key, dataKey);
      reopened.initialize();
      check(Arrays.equals(FIXTURE, reopened.readCredential(PrivateStorage.Record.SESSION)));
      check(!Arrays.equals(FIXTURE, Files.readAllBytes(root.resolve("session-1"))));
      reopened.writePrivate(1, 2, FIXTURE);
      reopened.writePrivate(1, 23, FIXTURE);
      reopened.writePrivate(12, 2, FIXTURE);
      check(Arrays.equals(FIXTURE, reopened.readPrivate(1, 2)));
      Files.copy(root.resolve("data-1-2"), root.resolve("data-1-3"));
      try {
        reopened.readPrivate(1, 3);
        throw new AssertionError("Ciphertext moved between scopes was accepted");
      } catch (AEADBadTagException expected) { /* Bound to source scope. */ }
      Files.write(root.resolve("data-1-2.stage"), FIXTURE);
      Files.write(root.resolve("data-1-2.orphan"), FIXTURE);
      reopened.beginPurge(1, 2L);
      var pending = new PrivateStorage(root, io, key, dataKey);
      pending.initialize();
      check(Arrays.equals(new long[]{1, 2}, pending.readPendingPurge()));
      rejects(() -> pending.readCredential(PrivateStorage.Record.SESSION));
      rejects(() -> pending.writePrivate(1, 2, FIXTURE));
      rejects(() -> pending.beginPurge(1, 23L));
      io.failAfter(0);
      rejects(pending::finishPurge);
      check(Files.exists(root.resolve("purge")));
      pending.initialize();
      rejects(() -> pending.readPrivate(1, 2));
      pending.finishPurge();
      rejects(() -> pending.readPrivate(1, 23));
      rejects(pending::clearPurge);
      pending.verifyPurge();
      pending.initialize();
      rejects(pending::clearPurge); // Verification must not survive storage-owner reinitialization.
      pending.verifyPurge();
      pending.clearPurge();
      check(pending.readPrivate(1, 2) == null);
      check(!Files.exists(root.resolve("data-1-2.stage")));
      check(!Files.exists(root.resolve("data-1-2.orphan")));
      check(Arrays.equals(FIXTURE, pending.readPrivate(1, 23)));
      check(Arrays.equals(FIXTURE, pending.readPrivate(12, 2)));
      check(Arrays.equals(FIXTURE, pending.readCredential(PrivateStorage.Record.SESSION)));
      pending.beginPurge(1, 23L);
      rejects(() -> pending.beginPurge(12, null));
      pending.beginPurge(1, null); // Escalate a repository exclusion to account logout.
      check(Arrays.equals(new long[]{1, 0}, pending.readPendingPurge()));
      rejects(() -> pending.beginPurge(1, 23L));
      pending.finishPurge();
      pending.verifyPurge();
      Files.write(root.resolve("data-1-23.orphan"), FIXTURE);
      rejects(pending::clearPurge);
      pending.finishPurge();
      pending.verifyPurge();
      io.failAfter(0); // Journal deletion sync failed.
      rejects(pending::clearPurge);
      rejects(pending::readPendingPurge); // Visible unlink is not acknowledged absence.
      rejects(() -> pending.readPrivate(12, 2));
      Path journal = root.resolve("purge");
      check(Files.notExists(journal));
      rejects(pending::initialize); // Ordinary initialization must not forget the failed clear.
      rejects(() -> pending.beginPurge(1, 23L)); // Recovery cannot narrow or change the scope.
      rejects(() -> pending.beginPurge(12, null));
      rejects(() -> pending.readPrivate(12, 2));
      check(Files.notExists(journal));

      io.failAfter(0); // Explicit recovery's directory resync also fails once.
      rejects(() -> pending.beginPurge(1, null));
      check(Files.notExists(journal));
      rejects(pending::readPendingPurge);
      rejects(() -> pending.readCredential(PrivateStorage.Record.SESSION));

      Path orphan = Files.write(root.resolve("data-1-23.orphan"), FIXTURE);
      pending.beginPurge(1, null);
      check(Arrays.equals(new long[]{1, 0}, pending.readPendingPurge()));
      check(Files.exists(journal) && Files.exists(orphan));
      rejects(pending::clearPurge); // A stale verification cannot authorize the retried clear.
      rejects(pending::verifyPurge); // Independent check sees the real residual record.
      rejects(() -> pending.readPrivate(12, 2));
      pending.finishPurge();
      check(Files.notExists(orphan));
      rejects(pending::clearPurge);
      pending.verifyPurge();
      rejects(() -> pending.readPrivate(12, 2));
      pending.clearPurge();
      check(pending.readPendingPurge() == null);
      System.out.println("STORE-03 rearm: denied until resync, scoped purge, fresh verification and clear");
      check(pending.readCredential(PrivateStorage.Record.SESSION) == null);
      check(pending.readPrivate(1, 23) == null);
      check(pending.readPrivate(1, 3) == null);
      check(Arrays.equals(FIXTURE, pending.readPrivate(12, 2)));
      rejects(() -> pending.writePrivate(1, 0, FIXTURE));
      rejects(() -> pending.writePrivate(1, 2, new byte[65_537]));
      rejects(() -> pending.writeCredential(PrivateStorage.Record.SESSION, 12, new byte[2049]));

      pending.writeCredential(PrivateStorage.Record.SESSION, 12, FIXTURE);
      Path blockedStage = Files.createDirectory(root.resolve("session-12.stage"));
      Files.write(blockedStage.resolve("blocker"), FIXTURE);
      rejects(() -> pending.writeCredential(PrivateStorage.Record.SESSION, 12, new byte[]{1}));
      rejects(() -> pending.readCredential(PrivateStorage.Record.SESSION));
      pending.initialize();
      check(Arrays.equals(FIXTURE, pending.readCredential(PrivateStorage.Record.SESSION)));
      Files.delete(blockedStage.resolve("blocker"));
      Files.delete(blockedStage);

      io.failAfter(1); // Stage entry synced before rename; publication sync fails.
      rejects(() -> pending.writeCredential(PrivateStorage.Record.SESSION, 12, new byte[]{1}));
      rejects(() -> pending.readCredential(PrivateStorage.Record.SESSION));
      pending.initialize();
      check(Arrays.equals(new byte[]{1}, pending.readCredential(PrivateStorage.Record.SESSION)));
      pending.writeCredential(PrivateStorage.Record.SESSION, 12, FIXTURE);

      pending.beginPurge(12, 2L);
      Files.move(root.resolve("purge"), root.resolve("purge.stage"));
      pending.initialize();
      rejects(pending::readPendingPurge); // A staged scope is not absence.
      rejects(() -> pending.readPrivate(12, 2));
      rejects(pending::finishPurge);
      rejects(() -> pending.beginPurge(12, 3L));
      pending.beginPurge(12, 2L);
      pending.finishPurge();
      pending.verifyPurge();
      pending.clearPurge();
      check(pending.readPrivate(12, 2) == null);

      var originalKey = key.key;
      Files.delete(root.resolve("install"));
      Files.write(root.resolve("data-1-2.stage"), FIXTURE);
      pending.initialize();
      check(pending.readCredential(PrivateStorage.Record.SESSION) == null);
      check(!Files.exists(root.resolve("data-1-2.stage")));
      check(key.key != null);
      check(!Arrays.equals(key.key.getEncoded(), originalKey.getEncoded()));
      pending.writeCredential(PrivateStorage.Record.SESSION, 12, FIXTURE);
      pending.beginPurge(12, 2L);
      dataKey.unavailable = true; // Cannot decrypt the old scope or encrypt the wider one.
      rejects(pending::readPendingPurge); // An unreadable scope is not absence.
      rejects(() -> pending.beginPurge(12, null));
      dataKey.unavailable = false;
      var afterFailure = new PrivateStorage(root, io, key, dataKey);
      afterFailure.initialize();
      rejects(afterFailure::readPendingPurge);
      rejects(afterFailure::finishPurge); // The older narrower scope can't unlock the store.
      rejects(afterFailure::clearPurge);
      rejects(() -> afterFailure.readCredential(PrivateStorage.Record.SESSION));
      check(Arrays.equals(new byte[]{1}, Files.readAllBytes(root.resolve("purge.block"))));

      Files.delete(root.resolve("install")); // Missing stamp does not erase ambiguous intent.
      var uncertain = snapshot(root);
      rejects(pending::initialize);
      rejects(() -> pending.readCredential(PrivateStorage.Record.SESSION));
      check(uncertain.equals(snapshot(root)));

      var cleanRoot = temp.resolve("clean-install-key-loss");
      var cleanKey = new Key();
      var cleanDataKey = new Key();
      var clean = new PrivateStorage(cleanRoot, io, cleanKey, cleanDataKey);
      clean.initialize();
      check(clean.readPendingPurge() == null);
      clean.writeCredential(PrivateStorage.Record.SESSION, 12, FIXTURE);
      check(Arrays.equals(FIXTURE, clean.readCredential(PrivateStorage.Record.SESSION)));
      cleanKey.reset();
      cleanDataKey.reset();
      clean.initialize(); // Key loss can't prevent a denial fence from being persisted.
      rejects(() -> clean.writeCredential(PrivateStorage.Record.SESSION, 12, FIXTURE));
      rejects(() -> clean.beginPurge(12, null));
      check(cleanKey.key == null);
      check(Files.exists(cleanRoot.resolve("purge.block")));
      firstRecordFailureWithNoDiskMutation(temp.resolve("first-record"));
    } finally {
      try (var paths = Files.walk(temp)) {
        for (var path : paths.sorted(Comparator.reverseOrder()).toList()) Files.delete(path);
      }
    }
  }

  private static void firstRecordFailureWithNoDiskMutation(Path root) throws Exception {
    var io = new Disk();
    var credentialKey = fixtureKey(31);
    var dataKey = fixtureKey(47);
    boolean[] failOnce = {false};
    PrivateStorage.Checkpoint beforeMutation = () -> {
      if (failOnce[0]) {
        failOnce[0] = false;
        throw new IOException("Synthetic pre-mutation refusal");
      }
    };
    var seed = new PrivateStorage(root, io, credentialKey, dataKey);
    seed.initialize();
    seed.writeCredential(PrivateStorage.Record.SESSION, 1, FIXTURE);
    seed.savePosition(1, 2, new PrivateStorage.Position("book", "second", "two", "p:sample:1", 0), FIXTURE_WRITE);
    seed.writePrivate(2, 2, FIXTURE);
    var forceStop = snapshot(root);
    coldRead(root); // Same exact inputs, without initiating a logout.

    var owner = new PrivateStorage(root, io, credentialKey, dataKey, beforeMutation);
    owner.initialize();
    check(Arrays.equals(FIXTURE, owner.readCredential(PrivateStorage.Record.SESSION)));
    check(owner.closeForLogout(1));
    rejects(owner::readPendingPurge);
    rejects(() -> seed.readCredential(PrivateStorage.Record.SESSION));
    check(forceStop.equals(snapshot(root))); // Acknowledgment precedes any durable write.
    failOnce[0] = true;
    rejects(() -> owner.beginPurge(1, null));
    check(!failOnce[0]);
    if (!forceStop.equals(snapshot(root))) {
      throw new AssertionError("Pre-record failure left different durable inputs from ordinary exit");
    }
    coldRead(root); // New OS process, while the originating process still holds its denial.
    check(forceStop.equals(snapshot(root)));

    // No persistent distinction exists: replacement owner in the SAME JVM must
    // be denied by the production process boundary, not by the recovered fault.
    var replacement = new PrivateStorage(root, io, credentialKey, dataKey, beforeMutation);
    try {
      replacement.initialize();
    } catch (IOException blockedInitialization) {
      // Denial can be enforced at initialization or at read admission.
    }
    try {
      replacement.readCredential(PrivateStorage.Record.SESSION);
      throw new AssertionError("Pre-record logout reopened credentials after same-process owner replacement");
    } catch (IOException blockedRead) { /* Replacement remains closed. */ }
    rejects(() -> replacement.readPositions(1, 2));
    rejects(() -> replacement.writePrivate(2, 2, new byte[]{73}));
    check(forceStop.equals(snapshot(root)));
  }

  private static void readingCommitAdmission(Path root) throws Exception {
    var io = new Disk();
    var store = new PrivateStorage(root, io, fixtureKey(31), fixtureKey(47));
    store.initialize();
    store.writeCredential(PrivateStorage.Record.SESSION, 1, FIXTURE);
    long[] epoch = {1};
    long[] elapsed = {10};
    boolean[] scope = {true};
    var previous = new PrivateStorage.Position("sample", "first", "one", "previous", 0);
    var update = new PrivateStorage.Position("sample", "first", "two", "updated", 0);
    var permit = PrivateReading.writePermit(1, 20, () -> epoch[0], () -> elapsed[0], () -> scope[0]);
    store.savePosition(1, 2, previous, permit);
    store.saveReadingSize(1, 22, permit);
    var saved = store.readPositions(1, 2);

    for (String change : new String[]{"deadline", "epoch", "scope"}) {
      for (String write : new String[]{"ordinal", "position", "size"}) {
        Path stage = root.resolve(write.equals("position") ? "data-1-2.position.stage" : "data-1-0.reading.stage");
        boolean[] staged = {false};
        io.observe = () -> {
          if (staged[0] || Files.notExists(stage)) return;
          check(Files.size(stage) > 0);
          staged[0] = true;
          switch (change) {
            case "deadline" -> elapsed[0] = 20; // At, not just after, the deadline.
            case "epoch" -> epoch[0] = 2; // A new positive epoch is not the old grant.
            case "scope" -> scope[0] = false;
            default -> throw new AssertionError(change);
          }
        };
        if (write.equals("size")) rejects(() -> store.saveReadingSize(1, 30, permit));
        else rejects(() -> store.savePosition(1, 2, update, permit));
        check(staged[0] && Files.notExists(stage));
        io.observe = () -> {};
        epoch[0] = 1;
        elapsed[0] = 10;
        scope[0] = true;
        check(store.readPositions(1, 2).equals(saved));
        check(store.readReadingSize(1) == 22);
        System.out.println("reading write: " + change + " rejected at " + write + "; previous values retained");
      }
    }
    coldRead(root, "cold-reading-previous");
    store.savePosition(1, 2, update, permit);
    store.saveReadingSize(1, 30, permit);
    check(store.readPositions(1, 2).get(0).order() > saved.get(0).order());
    coldRead(root, "cold-reading-updated");
    System.out.println("reading write: fresh-JVM restore after denial and normal save passed");
  }

  private static void coldRead(Path root) throws Exception { coldRead(root, "cold-read"); }

  private static void coldRead(Path root, String mode) throws Exception {
    var child = new ProcessBuilder(Path.of(System.getProperty("java.home"), "bin", "java").toString(),
        "-cp", System.getProperty("java.class.path"), PrivateStorageTest.class.getName(),
        mode, root.toString()).inheritIO().start();
    if (!child.waitFor(10, java.util.concurrent.TimeUnit.SECONDS)) {
      child.destroyForcibly();
      throw new AssertionError("Synthetic cold-read JVM did not finish");
    }
    if (child.exitValue() != 0) throw new AssertionError("Ordinary cold-read rule rejected identical durable input");
  }

  private static PrivateStorage.Key fixtureKey(int fill) {
    return new PrivateStorage.Key() {
      @Override public SecretKey get(boolean create) {
        byte[] bytes = new byte[32];
        Arrays.fill(bytes, (byte) fill);
        return new javax.crypto.spec.SecretKeySpec(bytes, "AES");
      }
      @Override public void reset() { /* Fixture keys are stable across subprocesses. */ }
    };
  }

  private static void unknownJournalCannotBecomeClean(Path cases) throws Exception {
    Files.createDirectory(cases);
    for (String fault : new String[]{"staged", "unreadable", "corrupt", "ambiguous"}) {
      var root = cases.resolve(fault);
      var io = new Disk();
      var credentialKey = new Key();
      var dataKey = new Key();
      var seed = new PrivateStorage(root, io, credentialKey, dataKey);
      seed.initialize();
      seed.writeCredential(PrivateStorage.Record.SESSION, 1, FIXTURE);
      seed.writePrivate(1, 2, FIXTURE);
      seed.writePrivate(2, 2, FIXTURE);
      seed.beginPurge(1, 2L);
      Path journal = root.resolve("purge"), stage = root.resolve("purge.stage");
      switch (fault) {
        case "staged" -> Files.move(journal, stage);
        case "unreadable" -> dataKey.unavailable = true;
        case "corrupt" -> Files.write(journal, new byte[]{73});
        case "ambiguous" -> Files.copy(journal, stage);
        default -> throw new AssertionError(fault);
      }
      var before = snapshot(root);
      var owner = new PrivateStorage(root, io, credentialKey, dataKey);
      try { owner.initialize(); } catch (IOException blocked) { /* Closed at startup. */ }
      rejects(owner::readPendingPurge);
      rejects(() -> owner.readCredential(PrivateStorage.Record.SESSION));
      rejects(() -> owner.readPrivate(1, 2));
      rejects(owner::finishPurge);
      rejects(owner::verifyPurge);
      rejects(owner::clearPurge);
      check(before.equals(snapshot(root)));
    }
  }

  private static java.util.Map<String, String> snapshot(Path root) throws IOException {
    var result = new java.util.TreeMap<String, String>();
    try (var paths = Files.list(root)) {
      for (var path : paths.toList()) {
        result.put(path.getFileName().toString(), java.util.HexFormat.of().formatHex(Files.readAllBytes(path)));
      }
    }
    return result;
  }

  private static void rejectsMismatchedLogout(Path root) throws Exception {
    var io = new Disk();
    var key = new Key();
    var dataKey = new Key();
    var store = new PrivateStorage(root, io, key, dataKey);
    store.initialize();
    store.writeCredential(PrivateStorage.Record.SESSION, 101, FIXTURE);
    store.writePrivate(101, 1, FIXTURE);
    store.writePrivate(201, 1, FIXTURE);
    var credential = root.resolve("session-101");
    var oldData = root.resolve("data-101-1");
    var otherData = root.resolve("data-201-1");
    byte[] before = Files.readAllBytes(credential);
    byte[] oldBefore = Files.readAllBytes(oldData);
    byte[] otherBefore = Files.readAllBytes(otherData);

    rejects(() -> store.beginPurge(201, null));
    rejects(store::finishPurge);
    rejects(store::verifyPurge);
    rejects(store::clearPurge);
    rejects(() -> store.readPrivate(101, 1));
    check(Arrays.equals(before, Files.readAllBytes(credential)));
    check(Arrays.equals(oldBefore, Files.readAllBytes(oldData)));
    check(Arrays.equals(otherBefore, Files.readAllBytes(otherData)));

    var reopened = new PrivateStorage(root, io, key, dataKey);
    reopened.initialize();
    rejects(() -> reopened.readCredential(PrivateStorage.Record.SESSION));
  }

  private static void rechecksPendingJournalAfterFailedClear(Path root) throws Exception {
    var io = new Disk();
    var store = new PrivateStorage(root, io, new Key(), new Key());
    store.initialize();
    store.writeCredential(PrivateStorage.Record.SESSION, 1, FIXTURE);
    store.writePrivate(1, 2, FIXTURE);
    store.writePrivate(1, 3, FIXTURE);
    store.beginPurge(1, 2L);
    Path journal = root.resolve("purge");
    byte[] issued = Files.readAllBytes(journal);
    store.finishPurge();
    store.verifyPurge();
    io.failAfter(0);
    rejects(store::clearPurge);
    check(Files.notExists(journal));

    for (String name : new String[]{"purge.block", "purge.block.stage", "purge.stage", "purge"}) {
      Path entry = Files.write(root.resolve(name), FIXTURE);
      rejects(() -> store.beginPurge(1, 2L));
      check(Arrays.equals(FIXTURE, Files.readAllBytes(entry)));
      rejects(store::readPendingPurge);
      rejects(() -> store.readPrivate(1, 3));
      Files.delete(entry);
    }

    // A matching journal visible at recheck can be kept, not overwritten or mistaken for absent.
    Files.write(journal, issued);
    store.beginPurge(1, 2L);
    check(Arrays.equals(issued, Files.readAllBytes(journal)));
    check(Arrays.equals(new long[]{1, 2}, store.readPendingPurge()));
    rejects(store::clearPurge);
    rejects(() -> store.readPrivate(1, 3));
    store.finishPurge();
    store.verifyPurge();
    store.clearPurge();
    check(store.readPrivate(1, 2) == null);
    check(Arrays.equals(FIXTURE, store.readPrivate(1, 3)));
    check(Arrays.equals(FIXTURE, store.readCredential(PrivateStorage.Record.SESSION)));
    System.out.println("STORE-03 recheck: unknown states denied; matching journal preserved; sibling and session retained");
  }

  private static void candidate(Path root, Disk io, Key key, Key dataKey) throws Exception {
    var store = new PrivateStorage(root, io, key, dataKey);
    store.initialize();
    store.writeCredential(PrivateStorage.Record.SESSION, 1, FIXTURE);
    var position = new PrivateStorage.Position("book", "first", "one", "opening", 0);
    store.savePosition(1, 2, position, FIXTURE_WRITE);
    store.savePosition(1, 23, position, FIXTURE_WRITE);
    check(store.readPositions(1, 23).get(0).order() > store.readPositions(1, 2).get(0).order());
    store.saveReadingSize(1, 22, FIXTURE_WRITE);
    rejects(() -> store.saveReadingSize(1, 21, FIXTURE_WRITE));
    rejects(() -> store.savePosition(1, 2, new PrivateStorage.Position("book", "first", "one", "x".repeat(513), 0), FIXTURE_WRITE));

    String commit = "a".repeat(40), one = "b".repeat(64), two = "c".repeat(40), three = "d".repeat(40);
    var body = new PrivateContentCache.Body("\"sample\"", FIXTURE);
    var guard = (PrivateStorage.Checkpoint) () -> {};
    var free = (PrivateContentCache.FreeSpace) () -> 10L * 1024 * 1024;
    long budget = 320L * 1024; // directory allowance plus two small charged entries
    check(store.cachePut(1, 2, commit, one, body, budget, 0, free, guard));
    check(store.cachePut(1, 2, commit, two, body, budget, 0, free, guard));
    var reopened = new PrivateStorage(root, io, key, dataKey);
    reopened.initialize();
    check(reopened.readReadingSize(1) == 22 && reopened.readPositions(1, 2).get(0).anchor().equals("opening"));
    check(Arrays.equals(reopened.cacheRead(1, 2, commit, one, 3, guard).bytes(), FIXTURE));
    check(reopened.cachePut(1, 2, commit, three, body, budget, 0, free, guard));
    check(reopened.cacheRead(1, 2, commit, two, 3, guard) == null);
    check(reopened.cacheRead(1, 2, commit, one, 3, guard) != null);
    rejects(() -> reopened.cacheRead(1, 2, commit, three, 2, guard));
    check(!reopened.cachePut(1, 2, commit, one, body, 192L * 1024, 0, free, guard));
    check(Arrays.equals(reopened.cacheRead(1, 2, commit, one, 3, guard).bytes(), FIXTURE));
    check(!reopened.cachePut(1, 2, commit, one, body, budget, 100, () -> 100, guard));
    rejects(() -> reopened.cachePut(1, 2, commit, three, body, budget, 0, new PrivateContentCache.FreeSpace() {
      private boolean first = true;
      @Override public long bytes() {
        if (!first) return 0;
        first = false;
        return 10L * 1024 * 1024;
      }
    }, guard));
    check(reopened.cacheRead(1, 2, commit, three, 3, guard) == null);

    // Lose the lease after staging but before rename. A failed publication is not a hit.
    var stage = root.resolve("data-1-2.cache-" + commit + "-" + two + ".stage");
    rejects(() -> reopened.cachePut(1, 2, commit, two, body, budget, 0, free, () -> {
      if (Files.exists(stage)) throw new IOException();
    }));
    check(!Files.exists(stage));
    reopened.initialize();
    check(reopened.cacheRead(1, 2, commit, two, 3, guard) == null);
    check(reopened.cachePut(1, 23, commit, two, body, budget, 0, free, guard));

    reopened.beginPurge(1, 2L);
    rejects(() -> reopened.readPositions(1, 23));
    rejects(() -> reopened.cacheRead(1, 2, commit, one, 3, guard));
    Files.write(stage, FIXTURE);
    rejects(reopened::verifyPurge);
    reopened.finishPurge();
    reopened.verifyPurge();
    reopened.clearPurge();
    check(reopened.cacheRead(1, 2, commit, one, 3, guard) == null);
    check(reopened.cacheRead(1, 23, commit, two, 3, guard) != null);
    check(reopened.readPositions(1, 2).isEmpty());
    check(reopened.readPositions(1, 23).size() == 1 && reopened.readReadingSize(1) == 22);
    check(Arrays.equals(FIXTURE, reopened.readCredential(PrivateStorage.Record.SESSION)));
    reopened.savePosition(1, 2, position, FIXTURE_WRITE);
    check(reopened.readPositions(1, 2).get(0).order() > reopened.readPositions(1, 23).get(0).order());
    Files.copy(root.resolve("session-1"), root.resolve("session-1.stage"));
    key.unavailable = true; // Scope validation does not require decrypting the session.
    reopened.beginPurge(1, null);
    reopened.finishPurge();
    reopened.verifyPurge();
    reopened.clearPurge();
    check(reopened.readCredential(PrivateStorage.Record.SESSION) == null);
    check(!Files.exists(root.resolve("session-1.stage")));
    check(reopened.readPositions(1, 23).isEmpty() && reopened.readReadingSize(1) == null);
    check(reopened.cacheRead(1, 23, commit, two, 3, guard) == null);
  }

  private static void mailboxAcrossPurge(Path root) throws Exception {
    var io = new Disk();
    var store = new PrivateStorage(root, io, new Key(), new Key());
    store.initialize();
    store.writeCredential(PrivateStorage.Record.SESSION, 1, FIXTURE);
    var queue = new ArrayDeque<Runnable>();
    var cache = new CacheMailbox(queue::add);
    var allowed = (PrivateStorage.Checkpoint) () -> {};
    String commit = "a".repeat(40), blob = "b".repeat(64), tag = "\"synthetic\"";
    var stage = root.resolve("data-1-2.cache-" + commit + "-" + blob + ".stage");
    var work = (CacheMailbox.Work) (guard, input) -> store.cachePut(1, 2, commit, blob,
        new PrivateContentCache.Body(tag, input), guard);

    long cancelled = cache.reserve(3, tag, allowed, work);
    cache.append(cancelled, "~0b111a");
    check(cache.start(cancelled));
    io.observe = () -> { if (Files.exists(stage)) cache.cancel(cancelled); };
    queue.remove().run();
    io.observe = () -> {};
    rejects(() -> cache.result(cancelled));
    check(Files.notExists(stage) && store.cacheRead(1, 2, commit, blob, 3, allowed) == null);

    long committed = cache.reserve(3, tag, allowed, work);
    cache.append(committed, "~0b111a");
    check(cache.start(committed));
    queue.remove().run();
    check(Boolean.TRUE.equals(cache.result(committed)));
    cache.cancel(committed);

    long generation = store.cacheGeneration();
    long read = cache.reserve(3, null, () -> {
      if (store.cacheGeneration() != generation) throw new IOException();
    }, (guard, input) -> {
      var hit = store.cacheRead(1, 2, commit, blob, 3, guard);
      return new CacheMailbox.Hit(hit.etag(), hit.bytes());
    });
    check(cache.start(read));
    queue.remove().run();
    check(cache.result(read).equals("~" + tag));
    check(store.closeForLogout(1));
    store.beginPurge(1, null);
    store.finishPurge();
    store.verifyPurge();
    store.clearPurge();
    rejects(() -> cache.take(read)); // Ready private bytes cannot arrive after a verified purge.
    cache.discardExpired();
    check(store.cacheRead(1, 2, commit, blob, 3, allowed) == null);
    cache.close();
    System.out.println("Cache owner: stage cancellation, next authorized write, late delivery denial and verified purge PASS");
  }

  private static void replacementChargesStandaloneArtifacts(Path temp) throws Exception {
    String commit = "a".repeat(40), blob = "b".repeat(40);
    String cacheFile = "data-1-2.cache-" + commit + "-" + blob;
    long limit = 320L * 1024; // directory allowance + old body + one stage, with no other cache data
    var old = new PrivateContentCache.Body("\"old\"", FIXTURE);
    var next = new PrivateContentCache.Body("\"new\"", new byte[]{37, 41, 43, 47});
    var free = (PrivateContentCache.FreeSpace) () -> 10L * 1024 * 1024;
    var guard = (PrivateStorage.Checkpoint) () -> {};
    for (String label : new String[]{"record", "stage", "orphan"}) {
      Path root = temp.resolve("replacement-" + label);
      var store = new PrivateStorage(root, new Disk(), new Key(), new Key());
      store.initialize();
      store.savePosition(1, 23, new PrivateStorage.Position("book", "first", "one", "opening", 0), FIXTURE_WRITE);
      check(store.cachePut(1, 2, commit, blob, old, limit, 0, free, guard));
      Path published = root.resolve(cacheFile), replacement = root.resolve(cacheFile + ".stage");
      Path sibling = root.resolve("data-1-23.position");
      byte[] oldBytes = Files.readAllBytes(published), siblingBytes = Files.readAllBytes(sibling);
      Path extra = root.resolve("data-1-2" + (label.equals("record") ? "" : "." + label));
      if (label.equals("record")) store.writePrivate(1, 2, FIXTURE);
      else Files.write(extra, FIXTURE);
      byte[] extraBytes = Files.readAllBytes(extra);
      long before = fileBytes(root);
      boolean accepted = store.cachePut(1, 2, commit, blob, next, limit, 0, free, guard);
      long after = fileBytes(root);
      System.out.printf("replacement with %s: accepted=%s bytes_before=%d bytes_after=%d%n", label, accepted, before, after);
      if (accepted) throw new AssertionError("Replacement ignored standalone " + label + " at the budget boundary");
      check(before == after && Files.notExists(replacement));
      check(Arrays.equals(oldBytes, Files.readAllBytes(published)));
      check(Arrays.equals(extraBytes, Files.readAllBytes(extra)));
      check(Arrays.equals(siblingBytes, Files.readAllBytes(sibling)));
      check(Arrays.equals(FIXTURE, store.cacheRead(1, 2, commit, blob, 4, guard).bytes()));

      store.beginPurge(1, 2L);
      rejects(() -> store.cacheRead(1, 2, commit, blob, 4, guard));
      store.finishPurge();
      store.verifyPurge();
      store.clearPurge();
      check(Files.notExists(extra) && Files.notExists(published));
      check(Arrays.equals(siblingBytes, Files.readAllBytes(sibling)));
      check(fileBytes(root) == before - oldBytes.length - extraBytes.length);

      check(store.cachePut(1, 2, commit, blob, old, limit, 0, free, guard));
      long withoutExtra = fileBytes(root);
      long[] peak = {0};
      check(store.cachePut(1, 2, commit, blob, next, limit, 0, free, () -> {
        if (Files.exists(replacement)) {
          check(Files.exists(published));
          peak[0] = fileBytes(root);
          check(peak[0] == withoutExtra + Files.size(replacement));
        }
      }));
      check(peak[0] > withoutExtra && Files.notExists(replacement));
      check(Arrays.equals(next.bytes(), store.cacheRead(1, 2, commit, blob, 4, guard).bytes()));
      check(Arrays.equals(siblingBytes, Files.readAllBytes(sibling)));
      System.out.printf("control after %s purge: bytes_old=%d bytes_at_stage=%d bytes_final=%d%n",
          label, withoutExtra, peak[0], fileBytes(root));
    }
  }

  private static void standaloneReplacementSharesBudget(Path root) throws Exception {
    final long unit = 64L * 1024;
    long limit = 9 * unit;
    var disk = new Disk();
    PrivateContentCache.FreeSpace free = () -> 10 * limit;
    var store = new PrivateStorage(root, disk, new Key(), new Key(), () -> {}, limit, 0, free);
    store.initialize();
    store.writePrivate(1, 2, FIXTURE);
    store.writePrivate(1, 23, FIXTURE);
    String commit = "a".repeat(40), blob = "b".repeat(40);
    var body = new PrivateContentCache.Body("\"sample\"", FIXTURE);
    check(store.cachePut(1, 23, commit, blob, body, limit, 0, free, () -> {}));
    Path target = root.resolve("data-1-2"), stage = root.resolve("data-1-2.stage");
    Path sibling = root.resolve("data-1-23"), cached = root.resolve("data-1-23.cache-" + commit + "-" + blob);
    byte[] old = Files.readAllBytes(target), other = Files.readAllBytes(sibling), cache = Files.readAllBytes(cached);
    // Exact fit with directory, old standalone records, cached body and the new stage.
    long[] staged = {0};
    disk.observe = () -> {
      if (Files.exists(stage)) {
        check(Arrays.equals(old, Files.readAllBytes(target)));
        staged[0] = Files.size(stage);
      }
    };
    long before = fileBytes(root);
    byte[] next = {37, 41, 43};
    store.writePrivate(1, 2, next);
    check(staged[0] == FIXTURE.length + 28 && Files.notExists(stage) && fileBytes(root) == before);
    check(Arrays.equals(next, store.readPrivate(1, 2)));
    byte[] prior = Files.readAllBytes(target);
    disk.observe = () -> {
      if (Files.exists(stage)) throw new AssertionError("Over-budget standalone stage was written");
    };
    // Encryption pushes a full 64 KiB record into the next allocation unit.
    rejects(() -> store.writePrivate(1, 2, new byte[(int) unit]));
    rejects(() -> store.writePrivate(1, 24, new byte[(int) unit]));
    check(Files.notExists(root.resolve("data-1-24")) && Files.notExists(root.resolve("data-1-24.stage")));
    check(Files.notExists(stage) && fileBytes(root) == before);
    check(Arrays.equals(prior, Files.readAllBytes(target)));
    check(Arrays.equals(other, Files.readAllBytes(sibling)));
    check(Arrays.equals(cache, Files.readAllBytes(cached)));
    System.out.println("standalone: exact-fit replacement published; extra unit rejected with all old files intact");

    var larger = new PrivateContentCache.Body("\"sample\"", new byte[(int) unit]);
    check(!store.cachePut(1, 23, commit, blob, larger, PrivateContentCache.LIMIT, 0, free, () -> {}));
    check(Arrays.equals(cache, Files.readAllBytes(cached)) && fileBytes(root) == before);
    store.beginPurge(1, 2L);
    long pending = fileBytes(root);
    rejects(() -> store.writePrivate(1, 2, FIXTURE));
    rejects(() -> store.writePrivate(1, 23, FIXTURE));
    check(Files.notExists(stage) && Files.notExists(root.resolve("data-1-23.stage")) && fileBytes(root) == pending);
    check(Arrays.equals(prior, Files.readAllBytes(target)) && Arrays.equals(other, Files.readAllBytes(sibling)));
    store.finishPurge();
    store.verifyPurge();
    store.clearPurge();
    check(store.readPrivate(1, 2) == null && Arrays.equals(cache, Files.readAllBytes(cached)));
    check(Arrays.equals(other, Files.readAllBytes(sibling)));
    disk.observe = () -> {};
    store.writePrivate(1, 2, FIXTURE);
    check(Arrays.equals(FIXTURE, store.readPrivate(1, 2)));
    System.out.println("standalone: caller cannot raise shared limit; purge pending blocked writes; verified clear allowed retry");
  }

  private static void standaloneReplacementNeedsFreeSpace(Path root) throws Exception {
    long incoming = 128L * 1024, minimumFree = 100, exact = incoming + minimumFree;
    long[] available = {exact};
    boolean[] drift = {false};
    var disk = new Disk();
    var store = new PrivateStorage(root, disk, new Key(), new Key(), () -> {}, 512L * 1024, minimumFree, () -> {
      long current = available[0];
      if (drift[0]) available[0] = exact - 1;
      return current;
    });
    store.initialize();
    store.writePrivate(1, 2, FIXTURE);
    Path target = root.resolve("data-1-2"), stage = root.resolve("data-1-2.stage");
    byte[] old = Files.readAllBytes(target), next = {37, 41, 43, 47};
    disk.observe = () -> {
      if (Files.exists(stage)) throw new AssertionError("Standalone stage was written with insufficient free space");
    };
    available[0] = exact - 1;
    rejects(() -> store.writePrivate(1, 2, next));
    check(Files.notExists(stage) && Arrays.equals(old, Files.readAllBytes(target)));
    available[0] = exact;
    drift[0] = true;
    rejects(() -> store.writePrivate(1, 2, next));
    check(available[0] == exact - 1 && Files.notExists(stage) && Arrays.equals(old, Files.readAllBytes(target)));
    available[0] = exact;
    drift[0] = false;
    disk.observe = () -> {};
    store.writePrivate(1, 2, next);
    check(Files.notExists(stage) && Arrays.equals(next, store.readPrivate(1, 2)));
    System.out.println("standalone: low and falling free space denied; exact free-space control published");
  }

  private static long fileBytes(Path root) throws IOException {
    long total = 0;
    try (var files = Files.newDirectoryStream(root)) {
      for (var entry : files) total += Files.size(entry);
    }
    return total;
  }

  private static void check(boolean value) {
    if (!value) throw new AssertionError("Unexpected storage state");
  }

  interface Operation { void run() throws Exception; }

  private static void rejects(Operation operation) throws Exception {
    try { operation.run(); } catch (IOException expected) { return; }
    throw new AssertionError("Expected storage failure");
  }

  private static final class Disk implements PrivateStorage.DirectorySync {
    private int remaining = -1;
    private PrivateStorage.Checkpoint observe = () -> {};

    void failAfter(int successfulSyncs) { remaining = successfulSyncs; }

    @Override public void sync(Path directory) throws IOException {
      if (remaining >= 0 && remaining-- == 0) throw new IOException("Injected sync failure");
      observe.check();
      try (var channel = FileChannel.open(directory, StandardOpenOption.READ)) {
        channel.force(true);
      }
    }
  }

  private static final class Key implements PrivateStorage.Key {
    private SecretKey key;
    private boolean unavailable;

    @Override public SecretKey get(boolean create) throws Exception {
      if (unavailable) throw new IOException();
      if (key == null && create) {
        var generator = KeyGenerator.getInstance("AES");
        generator.init(256);
        key = generator.generateKey();
      }
      return key;
    }

    @Override public void reset() { key = null; }
  }
}