package expo.modules.naikanstorage;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.function.BooleanSupplier;
import java.util.function.LongSupplier;
import java.util.regex.Pattern;

/** Reading positions have their own cap and do not consume the regenerable cache allowance. */
final class PrivateReading {
  private static final int LIMIT = 192 * 1024;
  private static final int COUNT = 100;
  private static final long MAX_ORDER = 9_007_199_254_740_991L;
  private static final Pattern ID = Pattern.compile("[a-z0-9-]{1,64}");
  private static final int SETTINGS_SIZE = Long.BYTES + Integer.BYTES;
  private static final PrivateStorage.Checkpoint NOOP = () -> {};
  private final PrivateStorage storage;

  PrivateReading(PrivateStorage storage) { this.storage = storage; }

  static PrivateStorage.Checkpoint writePermit(long epoch, long until, LongSupplier stamp,
      LongSupplier elapsed, BooleanSupplier scopeCurrent) throws IOException {
    long now = elapsed.getAsLong();
    if (epoch <= 0 || until <= now || until - now > 300_000) throw new IOException();
    PrivateStorage.Checkpoint guard = () -> {
      if (!scopeCurrent.getAsBoolean() || stamp.getAsLong() != epoch || elapsed.getAsLong() >= until)
        throw new IOException();
    };
    guard.check();
    return guard;
  }

  List<PrivateStorage.Position> load(String name) throws Exception {
    byte[] data = storage.openData(name, LIMIT);
    if (data == null) return List.of();
    try (var in = new DataInputStream(new ByteArrayInputStream(data))) {
      if (in.readUnsignedByte() != 1) throw new IOException();
      int count = in.readUnsignedByte();
      if (count < 1 || count > COUNT) throw new IOException();
      var result = new ArrayList<PrivateStorage.Position>(count);
      var keys = new HashSet<String>();
      long previous = 0;
      for (int i = 0; i < count; i++) {
        var item = new PrivateStorage.Position(in.readUTF(), in.readUTF(), in.readUTF(), in.readUTF(), in.readLong());
        validate(item);
        if (item.order() <= previous || item.order() > MAX_ORDER || !keys.add(item.workId() + "/" + item.editionId())) throw new IOException();
        previous = item.order();
        result.add(item);
      }
      if (in.read() != -1) throw new IOException();
      return List.copyOf(result);
    }
  }

  void save(String name, String account, PrivateStorage.Position position,
      PrivateStorage.Checkpoint guard) throws Exception {
    validate(position);
    var items = new ArrayList<>(load(name));
    var settings = readSettings(account);
    if (settings.order() >= MAX_ORDER || (!items.isEmpty() && items.get(items.size() - 1).order() > settings.order())) throw new IOException();
    long next = settings.order() + 1;
    items.removeIf(item -> item.workId().equals(position.workId()) && item.editionId().equals(position.editionId()));
    if (items.size() == COUNT) items.remove(0);
    items.add(new PrivateStorage.Position(position.workId(), position.editionId(), position.chapterId(), position.anchor(), next));
    var buffer = new ByteArrayOutputStream();
    try (var out = new DataOutputStream(buffer)) {
      out.writeByte(1);
      out.writeByte(items.size());
      for (var item : items) {
        out.writeUTF(item.workId());
        out.writeUTF(item.editionId());
        out.writeUTF(item.chapterId());
        out.writeUTF(item.anchor());
        out.writeLong(item.order());
      }
    }
    // Reserve first: an interrupted write can leave a gap but cannot reuse a durable ordinal.
    writeSettings(account, new Settings(next, settings.size()), guard);
    storage.sealData(name, buffer.toByteArray(), LIMIT, null, NOOP, guard);
  }

  Integer readSize(String account) throws Exception {
    int value = readSettings(account).size();
    return value == 0 ? null : value;
  }

  void saveSize(String account, int size, PrivateStorage.Checkpoint guard) throws Exception {
    if (!validSize(size)) throw new IOException();
    writeSettings(account, new Settings(readSettings(account).order(), size), guard);
  }

  private record Settings(long order, int size) {}

  private Settings readSettings(String name) throws Exception {
    var data = storage.openData(name, SETTINGS_SIZE);
    if (data == null) return new Settings(0, 0);
    if (data.length != SETTINGS_SIZE) throw new IOException();
    var buf = ByteBuffer.wrap(data);
    var value = new Settings(buf.getLong(), buf.getInt());
    if (value.order() < 0 || value.order() > MAX_ORDER || (value.size() != 0 && !validSize(value.size()))) throw new IOException();
    return value;
  }

  private void writeSettings(String name, Settings value, PrivateStorage.Checkpoint guard) throws Exception {
    var data = ByteBuffer.allocate(SETTINGS_SIZE).putLong(value.order()).putInt(value.size()).array();
    storage.sealData(name, data, SETTINGS_SIZE, null, NOOP, guard);
  }

  // The fixture follows the app's supported size values, with zero reserved on disk for unset.
  private static boolean validSize(int value) { return value == 16 || value == 19 || value == 22 || value == 26 || value == 30; }

  private static boolean id(String value) { return value != null && ID.matcher(value).matches(); }

  private static void validate(PrivateStorage.Position item) throws IOException {
    if (item == null || !id(item.workId()) || !id(item.editionId()) || !id(item.chapterId()) ||
        item.anchor() == null || item.anchor().length() > 512) throw new IOException();
  }
}