import com.android.apksig.ApkVerifier;
import java.io.File;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.zip.ZipFile;


class VerifyValidationSigner {
  public static void main(String[] args) throws Exception {
    if (args.length == 1) {
      // Structural check separately rejects the signing block; use API 29
      // here to avoid conflating signing absence with target-SDK policy.
      var result = new ApkVerifier.Builder(new File(args[0]))
          .setMinCheckedPlatformVersion(29).setMaxCheckedPlatformVersion(29).build().verify();
      ApkVerifier.Issue expected;
      try (var zip = new ZipFile(args[0])) {
        expected = zip.getEntry("META-INF/MANIFEST.MF") == null
            ? ApkVerifier.Issue.JAR_SIG_NO_MANIFEST : ApkVerifier.Issue.JAR_SIG_NO_SIGNATURES;
      }
      var errors = result.getAllErrors();
      if (result.isVerified() || !result.getSignerCertificates().isEmpty() || errors.size() != 1 ||
          errors.get(0).getIssue() != expected ||
          !result.getWarnings().isEmpty()) {
        throw new IllegalStateException("APK is not positively classified as unsigned");
      }
      return;
    }
    if (args.length != 2) throw new IllegalArgumentException("Invalid verifier arguments");
    var result = new ApkVerifier.Builder(new File(args[0])).build().verify();
    var signers = result.getSignerCertificates();
    if (!result.isVerified() || signers.size() != 1 ||
        !Arrays.equals(signers.get(0).getEncoded(), Files.readAllBytes(Path.of(args[1])))) {
      throw new IllegalStateException("APK signature invalid or signer differs from validation key");
    }
  }
}
