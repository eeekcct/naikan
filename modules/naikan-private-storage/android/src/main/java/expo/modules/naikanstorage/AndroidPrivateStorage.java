package expo.modules.naikanstorage;

import android.app.KeyguardManager;
import android.content.Context;
import android.os.Build;
import android.os.UserManager;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.system.ErrnoException;
import android.system.Os;
import android.system.OsConstants;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.KeyStore;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;

/** Credential-protected, no-backup Android owner factory. The bridge controls admission. */
final class AndroidPrivateStorage {
  private static final String KEYSTORE = "AndroidKeyStore";
  private static final int MIN_SDK = 33;
  private static final int CREDENTIAL_AUTH_SECONDS = 60;
  private static final int DATA_AUTH_SECONDS = 300;
  private static final long RELEASE_MINIMUM_FREE = 16L * 1024 * 1024;
  private static PrivateStorage releaseOwner;

  static final class Locked extends IOException {
    private static final long serialVersionUID = 1L;
  }

  private AndroidPrivateStorage() {}

  static synchronized PrivateStorage openRelease(Context context) throws Exception {
    requireUnlocked(context);
    if (releaseOwner == null) {
      releaseOwner = open(context, "naikan.session.v2", "naikan.private.v2", RELEASE_MINIMUM_FREE);
    }
    return releaseOwner;
  }

  static synchronized PrivateStorage open(Context context, String credentialAlias, String dataAlias) throws Exception {
    return open(context, credentialAlias, dataAlias, 0);
  }

  private static PrivateStorage open(Context context, String credentialAlias, String dataAlias, long minimumFree) throws Exception {
    requireUnlocked(context);
    Path noBackup = context.getNoBackupFilesDir().toPath();
    // getNoBackupFilesDir can create the no_backup directory on first use.
    syncDirectory(noBackup.getParent());
    var root = noBackup.resolve("naikan-storage-v2");
    var store = new PrivateStorage(root,
        AndroidPrivateStorage::syncDirectory,
        new InstallKey(credentialAlias, CREDENTIAL_AUTH_SECONDS),
        new InstallKey(dataAlias, DATA_AUTH_SECONDS), () -> requireUnlocked(context),
        PrivateContentCache.LIMIT, minimumFree, () -> Files.getFileStore(root).getUsableSpace());
    store.initialize();
    requireUnlocked(context);
    return store;
  }

  static void requireUnlocked(Context context) throws IOException {
    if (Build.VERSION.SDK_INT < MIN_SDK || context.isDeviceProtectedStorage()) throw new IOException();
    var users = context.getSystemService(UserManager.class);
    var keyguard = context.getSystemService(KeyguardManager.class);
    if (users == null || keyguard == null || !keyguard.isDeviceSecure()) throw new IOException();
    if (!users.isUserUnlocked() || keyguard.isDeviceLocked() || keyguard.isKeyguardLocked()) {
      throw new Locked();
    }
  }

  private static void syncDirectory(Path directory) throws IOException {
    try {
      var fd = Os.open(directory.toString(),
          OsConstants.O_RDONLY | OsConstants.O_NOFOLLOW | OsConstants.O_CLOEXEC, 0);
      try {
        if (!OsConstants.S_ISDIR(Os.fstat(fd).st_mode)) throw new IOException();
        Os.fsync(fd);
      } finally {
        Os.close(fd);
      }
    } catch (ErrnoException error) {
      throw new IOException("Storage sync failed", error);
    }
  }

  private static final class InstallKey implements PrivateStorage.Key {
    private final String alias;
    private final int authSeconds;

    InstallKey(String alias, int authSeconds) {
      this.alias = alias;
      this.authSeconds = authSeconds;
    }

    private KeyStore open() throws Exception {
      var store = KeyStore.getInstance(KEYSTORE);
      store.load(null);
      return store;
    }

    @Override public SecretKey get(boolean create) throws Exception {
      var existing = open().getKey(alias, null);
      if (existing != null) {
        if (existing instanceof SecretKey secret) return secret;
        throw new IOException();
      }
      if (!create) return null;
      var generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE);
      generator.init(new KeyGenParameterSpec.Builder(alias,
          KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
          .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
          .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
          .setKeySize(256)
          .setRandomizedEncryptionRequired(true)
          // Require a recent PIN/pattern/password AND unlocked KeyStore use. A
          // biometric-only unlock isn't a fallback on Android 12–14.
          .setUserAuthenticationRequired(true)
          .setUserAuthenticationParameters(authSeconds, KeyProperties.AUTH_DEVICE_CREDENTIAL)
          .setUnlockedDeviceRequired(true)
          .build());
      return generator.generateKey();
    }

    @Override public void reset() throws Exception {
      open().deleteEntry(alias);
      if (open().containsAlias(alias)) throw new IOException();
    }
  }
}