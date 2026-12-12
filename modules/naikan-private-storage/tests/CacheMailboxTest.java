package expo.modules.naikanstorage;

import java.io.IOException;
import java.util.ArrayDeque;
import java.util.Arrays;

public final class CacheMailboxTest {
  public static void main(String[] args) throws Exception {
    var queue = new ArrayDeque<Runnable>();
    var cache = new CacheMailbox(queue::add);
    var data = new byte[]{0, (byte) 255};
    long id = cache.reserve(2, null, () -> {}, (guard, input) -> new CacheMailbox.Hit("\"fixture\"", data));
    check(cache.start(id));
    cache.cancel(id);
    check(cache.reserve(2, null, () -> {}, (guard, input) -> false) == 0);
    queue.remove().run();
    rejects(() -> cache.result(id));

    long next = cache.reserve(2, null, () -> {}, (guard, input) -> new CacheMailbox.Hit("\"fixture\"", data));
    check(next > id && cache.start(next));
    check(cache.result(next) == null);
    queue.remove().run();
    check(cache.result(next).equals("~\"fixture\""));
    check(cache.take(next).equals("~00ff"));
    rejects(() -> cache.take(next));
    cache.cancel(next);

    long write = cache.reserve(2, "\"fixture\"", () -> {}, (guard, input) -> Arrays.equals(data, input));
    rejects(() -> cache.start(write));
    rejects(() -> cache.append(write, "~00ff00"));
    check(cache.append(write, "~00ff") && cache.start(write));
    queue.remove().run();
    check(cache.result(write).equals(Boolean.TRUE));
    cache.close();
    rejects(() -> cache.reserve(0, null, () -> {}, (guard, input) -> false));
    System.out.println("Cache mailbox: queued abort, charged slot, stale ticket, chunk bounds, teardown PASS");
  }

  interface Checked { void run() throws Exception; }
  private static void rejects(Checked action) throws Exception {
    try { action.run(); } catch (IOException expected) { return; }
    throw new AssertionError("Expected storage rejection");
  }
  private static void check(boolean value) { if (!value) throw new AssertionError("Mailbox assertion failed"); }
}
