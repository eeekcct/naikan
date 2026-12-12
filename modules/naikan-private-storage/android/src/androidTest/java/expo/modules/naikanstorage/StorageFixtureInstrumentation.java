package expo.modules.naikanstorage;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Context;
import android.os.Bundle;
import android.os.StatFs;
import android.security.keystore.UserNotAuthenticatedException;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

/** Run only in a separately authorized Android fixture app, with a new process per phase. */
public final class StorageFixtureInstrumentation extends Instrumentation {
  private static final byte[] FIXTURE = {11, 17, 26};
  private static final byte[] SESSION = ("{\"phase\":\"ready\",\"clientId\":\"Iv1.synthetic\",\"accountId\":101,\"generation\":1,"
      + "\"repositoryIds\":[102,103],\"pair\":{\"accessToken\":\"ghu_fixture\",\"refreshToken\":\"ghr_fixture\","
      + "\"issuedAt\":1,\"accessExpiresAt\":3600000,\"refreshExpiresAt\":7200000}}").getBytes(StandardCharsets.US_ASCII);
  private static final String COMMIT = "a".repeat(40), FIRST = "b".repeat(64), SECOND = "c".repeat(40), THIRD = "d".repeat(40);
  private static final long TEST_BUDGET = 320L * 1024;
  private static final PrivateStorage.Checkpoint CONTINUE = () -> {};
  private String phase;

  private interface FixtureStep { void run(PrivateStorage store, PrivateContentCache.FreeSpace free) throws Exception; }

  private static void inFixture(Context context, FixtureStep step) throws Exception {
    if (!"dev.naikan.storagefixture".equals(context.getPackageName())) throw new IOException();
    var store = AndroidPrivateStorage.open(context, "naikan.fixture.session.v2", "naikan.fixture.private.v2");
    step.run(store, () -> new StatFs(context.getNoBackupFilesDir().toString()).getAvailableBytes());
    AndroidPrivateStorage.requireUnlocked(context);
  }

  @Override public void onCreate(Bundle args) {
    super.onCreate(args);
    phase = args.getString("phase", "");
    start();
  }

  @Override public void onStart() {
    Bundle result = new Bundle();
    try {
      if ("locked".equals(phase)) {
        // This control succeeds only on the explicit OS lock guard, not a KeyStore/disk error.
        try {
          inFixture(getTargetContext(), (store, free) -> {});
          throw new IOException();
        } catch (AndroidPrivateStorage.Locked expected) { /* Explicit guard denied access. */ }
      } else inFixture(getTargetContext(), (store, free) -> {
        switch (phase) {
          case "seed":
            store.writeCredential(PrivateStorage.Record.SESSION, 101, SESSION);
            var position = new PrivateStorage.Position("sample", "first", "one", "opening", 0);
            // Synthetic instrumentation has no live viewing lease.
            store.savePosition(101, 102, position, () -> {});
            store.savePosition(101, 103, position, () -> {});
            store.saveReadingSize(101, 22, () -> {});
            var body = new PrivateContentCache.Body("\"synthetic\"", FIXTURE);
            check(store.cachePut(101, 102, COMMIT, FIRST, body, TEST_BUDGET, 0, free, CONTINUE));
            check(store.cachePut(101, 103, COMMIT, SECOND, body, TEST_BUDGET, 0, free, CONTINUE));
            expectBody(store, 102, FIRST); // Keep the first entry; the same cap must evict the second.
            check(store.cachePut(101, 102, COMMIT, THIRD, body, TEST_BUDGET, 0, free, CONTINUE));
            check(store.cacheRead(101, 103, COMMIT, SECOND, FIXTURE.length, CONTINUE) == null);
            // Refill the sibling under a larger fixture-only budget for the scope test.
            check(store.cachePut(101, 103, COMMIT, SECOND, body, 448L * 1024, 0, free, CONTINUE));
            break;
          case "restored":
            check(Arrays.equals(SESSION, store.readCredential(PrivateStorage.Record.SESSION)));
            check(store.readReadingSize(101) == 22);
            var first = store.readPositions(101, 102).get(0);
            check(first.workId().equals("sample") && first.editionId().equals("first") && first.chapterId().equals("one")
                && first.anchor().equals("opening") && first.order() < store.readPositions(101, 103).get(0).order());
            expectBody(store, 102, FIRST);
            expectBody(store, 102, THIRD);
            expectBody(store, 103, SECOND);
            break;
          case "credential-expired":
            try {
              store.readCredential(PrivateStorage.Record.SESSION);
              throw new IOException();
            } catch (UserNotAuthenticatedException expected) { /* Driver left the device unlocked. */ }
            check(store.readPositions(101, 102).size() == 1);
            expectBody(store, 102, FIRST);
            break;
          case "begin-exclusion":
            store.beginPurge(101, 102L);
            break;
          case "excluded":
            check(store.readPendingPurge() == null);
            check(Arrays.equals(SESSION, store.readCredential(PrivateStorage.Record.SESSION)));
            check(store.readPositions(101, 102).isEmpty() && store.readPositions(101, 103).size() == 1);
            check(store.readReadingSize(101) == 22);
            check(store.cacheRead(101, 102, COMMIT, FIRST, FIXTURE.length, CONTINUE) == null);
            check(store.cacheRead(101, 102, COMMIT, THIRD, FIXTURE.length, CONTINUE) == null);
            expectBody(store, 103, SECOND);
            break;
          case "begin-purge":
            store.beginPurge(101, null);
            break;
          case "recover-purge":
            long[] scope = store.readPendingPurge();
            check(scope != null && scope[0] == 101 && (scope[1] == 0 || scope[1] == 102));
            boolean denied = false;
            try {
              store.readCredential(PrivateStorage.Record.SESSION);
            } catch (IOException pending) {
              denied = true;
            }
            check(denied);
            denied = false;
            try {
              store.cacheRead(101, 102, COMMIT, FIRST, FIXTURE.length, CONTINUE);
            } catch (IOException pending) {
              denied = true;
            }
            check(denied);
            store.finishPurge();
            break;
          case "clear-purge":
            store.verifyPurge();
            store.clearPurge();
            break;
          case "empty":
            check(store.readCredential(PrivateStorage.Record.SESSION) == null);
            check(store.readPositions(101, 102).isEmpty() && store.readPositions(101, 103).isEmpty());
            check(store.readReadingSize(101) == null && store.readPendingPurge() == null);
            check(store.cacheRead(101, 102, COMMIT, FIRST, FIXTURE.length, CONTINUE) == null);
            check(store.cacheRead(101, 102, COMMIT, THIRD, FIXTURE.length, CONTINUE) == null);
            check(store.cacheRead(101, 103, COMMIT, SECOND, FIXTURE.length, CONTINUE) == null);
            break;
          default: throw new IOException();
        }
      });
      result.putBoolean("passed", true);
      finish(Activity.RESULT_OK, result);
    } catch (Exception failure) {
      result.putBoolean("passed", false);
      finish(Activity.RESULT_CANCELED, result);
    }
  }

  private static void expectBody(PrivateStorage store, long repository, String blob) throws Exception {
    var body = store.cacheRead(101, repository, COMMIT, blob, FIXTURE.length, CONTINUE);
    check(body != null && body.etag().equals("\"synthetic\"") && Arrays.equals(FIXTURE, body.bytes()));
  }

  private static void check(boolean value) throws IOException {
    if (!value) throw new IOException();
  }
}