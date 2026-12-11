package expo.modules.naikanstorage;

import java.io.IOException;
import java.util.concurrent.Executor;
import java.util.regex.Pattern;

/** One charged renderer slot through delivery, cancellation and worker completion. */
final class CacheMailbox {
  static final int CHUNK = 8192;
  static final int MAX_BODY = 10 * 1024 * 1024;
  static final Pattern ETAG = Pattern.compile("(?:W/)?\"[!#-~]*\"");
  private static final char[] HEX = "0123456789abcdef".toCharArray();
  private static final long MAX_ID = 9_007_199_254_740_991L;
  record Hit(String etag, byte[] bytes) {}
  interface Work { Object run(PrivateStorage.Checkpoint guard, byte[] input) throws Exception; }
  private final Executor executor;
  private Ticket slot;
  private long next;
  private boolean closed;

  private static final class Ticket implements PrivateStorage.Checkpoint {
    final long id;
    final int size;
    final byte[] input;
    final PrivateStorage.Checkpoint admission;
    final Work work;
    volatile boolean cancelled;
    boolean running;
    boolean started;
    boolean done;
    int offset;
    Object result;

    Ticket(long id, int size, boolean write, PrivateStorage.Checkpoint admission, Work work) {
      this.id = id;
      this.size = size;
      this.input = write ? new byte[size] : null;
      this.admission = admission;
      this.work = work;
    }

    @Override public void check() throws IOException {
      if (cancelled) throw new IOException();
      admission.check();
      if (cancelled) throw new IOException();
    }

    @Override public synchronized void publish(PrivateStorage.Checkpoint mutation) throws IOException {
      PrivateStorage.checkAccess(this);
      mutation.check(); // Only the atomic filesystem mutation, never staging, fsync, crypto or queueing.
    }

    synchronized void cancel() { cancelled = true; }
  }

  CacheMailbox(Executor executor) { this.executor = executor; }

  synchronized long reserve(int size, String tag, PrivateStorage.Checkpoint admission, Work work) throws IOException {
    if (closed || size < 0 || size > MAX_BODY || next == MAX_ID ||
        (tag != null && (tag.length() > 512 || !ETAG.matcher(tag).matches()))) throw new IOException();
    discardExpired();
    if (slot != null) return 0;
    admission.check();
    slot = new Ticket(++next, size, tag != null, admission, work);
    return slot.id;
  }

  synchronized boolean append(long id, String wire) throws IOException {
    Ticket ticket = current(id);
    if (ticket.input == null || ticket.started) throw new IOException();
    int count = Math.min(CHUNK, ticket.size - ticket.offset);
    if (count <= 0 || wire.length() != 1 + count * 2 || wire.charAt(0) != '~') throw new IOException();
    // Validate the complete frame before mutating the buffer.
    for (int index = 1; index < wire.length(); index++) nibble(wire.charAt(index));
    for (int i = 1; i < wire.length(); i += 2) {
      ticket.input[ticket.offset++] = (byte) ((nibble(wire.charAt(i)) << 4) | nibble(wire.charAt(i + 1)));
    }
    return true;
  }

  synchronized boolean start(long id) throws IOException {
    Ticket ticket = current(id);
    if (ticket.started || (ticket.input != null && ticket.offset != ticket.size)) throw new IOException();
    ticket.started = ticket.running = true;
    try { executor.execute(() -> run(ticket)); }
    catch (RuntimeException rejected) { ticket.running = false; cancel(id); throw new IOException(); }
    return true;
  }

  private void run(Ticket ticket) {
    Object value = null;
    try {
      ticket.check();
      value = ticket.work.run(ticket, ticket.input);
      ticket.check();
      if (value instanceof Hit hit && (ticket.input != null || hit.bytes().length != ticket.size ||
          hit.etag().length() > 512 || !ETAG.matcher(hit.etag()).matches())) value = null;
    } catch (Exception failure) { value = null; }
    finally {
      synchronized (this) {
        ticket.running = false;
        if (ticket.cancelled) slot = null;
        else { ticket.result = value; ticket.done = true; }
      }
    }
  }

  synchronized Object result(long id) throws IOException {
    Ticket ticket = current(id);
    if (!ticket.started) throw new IOException();
    if (!ticket.done) return null;
    if (ticket.result instanceof Hit hit) return "~" + hit.etag();
    if (ticket.result instanceof Boolean) return ticket.result;
    throw new IOException();
  }

  synchronized String take(long id) throws IOException {
    Ticket ticket = current(id);
    if (!(ticket.result instanceof Hit hit) || ticket.offset >= ticket.size) throw new IOException();
    int count = Math.min(CHUNK, ticket.size - ticket.offset);
    var wire = new char[1 + count * 2];
    wire[0] = '~';
    for (int i = 1; i < wire.length; i += 2) {
      int value = Byte.toUnsignedInt(hit.bytes()[ticket.offset++]);
      wire[i] = HEX[value >>> 4];
      wire[i + 1] = HEX[value & 15];
    }
    ticket.check();
    return new String(wire);
  }

  synchronized void discardExpired() {
    if (slot != null) {
      try { slot.check(); }
      catch (IOException expired) { cancel(slot.id); }
    }
  }

  synchronized void cancel(long id) {
    if (slot != null && slot.id == id) {
      slot.cancel();
      slot.result = null;
      if (!slot.running) slot = null;
    }
  }

  synchronized void close() {
    closed = true;
    if (slot != null) cancel(slot.id);
  }

  private Ticket current(long id) throws IOException {
    if (closed || slot == null || slot.id != id) throw new IOException();
    slot.check();
    return slot;
  }

  private static int nibble(char value) throws IOException {
    if (value >= '0' && value <= '9') return value - '0';
    if (value >= 'a' && value <= 'f') return value - 'a' + 10;
    throw new IOException();
  }
}
