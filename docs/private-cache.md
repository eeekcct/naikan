# Private encrypted cache candidate

This PR implements an unwired lifecycle and ciphertext-only storage boundary, not private offline access. AES-256-GCM is exercised using Node crypto in tests. The native provider must use a vetted SDK-compatible implementation (Expo Crypto SDK 58 AES API is a candidate), unique random 96-bit nonces and a 128-bit authentication tag; no custom cipher or token-derived key. AAD binds account ID, repository ID, commit and format. The scope requires prior live authorization.

Next gates: install the supported Expo Crypto package using Expo install and regenerate the Bun lock; choose session-key storage policy (prefer nonpersistent key for first preview); authenticate live repo access before every restore; abort on expiry/logout/source switch; ensure deletion failures are visible and retryable, no automatic fallback after revoked access; test device backup, crash recovery, process death, key invalidation, ciphertext file permissions, decoder caches and native AEAD vectors. A session key held only in memory cannot restore across restart. Do not enable persistent private caching until these are verified. Erasure of managed JS strings/native copies is not guaranteed. No real private data in test artifacts.

References: https://docs.expo.dev/versions/v58.0.0/sdk/crypto/ and https://docs.expo.dev/versions/v58.0.0/sdk/securestore/

Review hardening: cleanup failure leaves the session closed and allows explicit retry; successful key destruction is not repeated. A native caller must surface failed cleanup rather than claim deletion.

## Android provider candidate

Local Expo module uses Android JCA AES/GCM/NoPadding and a process-memory AES-256 key, provider-generated 12-byte nonce and 16-byte tag. A single opaque session handle protects stale operations. The TypeScript adapter implements the existing PrivateCipher contract, requires an explicit synthetic-test flag, and has no application call site or file storage. Destroy removes the active reference, not a guarantee of managed/native memory zeroization. The key cannot decrypt after process death. No Expo dependency or lock change. Native interoperability, lifecycle and device vectors remain untested; do not enable private caching or real private data. A durable key/authorization policy and storage adapter remain separate release gates.

The native module is stored in experimental/native-modules/naikan-cipher outside the default Expo autolinking directory. Only a preview with Actions variable NAIKAN_PRIVATE_CACHE_TEST=1 copies it into modules/ before prebuild. For a local synthetic test, copy explicitly and set EXPO_PUBLIC_NAIKAN_PRIVATE_CACHE_TEST=1; remove the copy before ordinary builds. No application call site is introduced by this change, even with the flag. Default builds do not compile this experimental provider; native validation and durable key/storage design remain outstanding.
