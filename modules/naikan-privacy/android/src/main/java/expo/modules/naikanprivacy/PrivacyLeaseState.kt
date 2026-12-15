package expo.modules.naikanprivacy

// Pure lease/lifecycle policy, used by the Android cover and JVM regression tests.
// Activity generations are unique within the process. Only the currently resumed
// generation may obtain a ticket, release a cover or clear a lease at a safe root.
internal class PrivacyLeaseState(
  private val elapsedMs: () -> Long,
  private val wallMs: () -> Long
) {
  // Match the active reader's verification interval. Only a successful
  // current-epoch release starts a new window, never a pause or resume.
  private val resumeWindowMs = 60_000L
  private var expiresAtMs = 0L
  private var resumeUntilMs = 0L
  private var nextLease = 0L
  private var leaseId = ""
  private var leaseOwner = ""
  private var leaseGeneration = 0L
  private var sealed = false
  private var activeGeneration: Long? = null
  private var epoch = 0
  var revision = 0
    private set
  val hasLease get() = leaseId.isNotEmpty()
  val active get() = activeGeneration != null

  private fun lifecycleChanged() { epoch++; revision++ }
  fun resume(generation: Long): Boolean {
    if (activeGeneration == generation) return false
    if (generation != leaseGeneration) resumeUntilMs = 0L
    activeGeneration = generation
    lifecycleChanged()
    return true
  }
  fun pause(generation: Long): Boolean {
    if (activeGeneration != generation) return false
    activeGeneration = null
    lifecycleChanged()
    return true
  }
  fun isActive(generation: Long) = activeGeneration == generation
  fun arm(generation: Long, owner: String, expiresAt: Long): String {
    check(isActive(generation)) { "Activity is not active" }
    leaseId = (++nextLease).toString()
    leaseOwner = owner
    expiresAtMs = expiresAt
    resumeUntilMs = 0L
    leaseGeneration = generation
    sealed = false
    epoch++
    return leaseId
  }
  fun ticket(generation: Long, lease: String): Int =
    if (isActive(generation) && hasLease && !sealed && leaseId == lease) epoch else -1
  fun release(generation: Long, lease: String, expectedEpoch: Int): Boolean {
    if (expectedEpoch < 0 || ticket(generation, lease) != expectedEpoch) return false
    val remaining = expiresAtMs - wallMs()
    if (remaining <= 0) return false
    resumeUntilMs = elapsedMs() + minOf(resumeWindowMs, remaining)
    // A retained session may survive Activity recreation, but only a fresh
    // authorization ticket for the resumed generation may rebind its lease.
    leaseGeneration = generation
    return true
  }
  // This affects presentation only. Every resume still invalidates tickets
  // and starts a new membership check, including quick app switches.
  fun canResumeImmediately(generation: Long, observingOwners: Set<String>): Boolean =
    isActive(generation) && hasLease && !sealed && generation == leaseGeneration &&
      leaseOwner in observingOwners && elapsedMs() < resumeUntilMs && wallMs() < expiresAtMs

  fun seal(lease: String): Boolean {
    if (!hasLease || leaseId != lease) return false
    sealed = true
    epoch++
    return true
  }
  fun gateTicket(generation: Long, lease: String, owner: String): Int {
    if (!isActive(generation) || !hasLease) return -1
    // An empty safe root can recover a sealed lease or one left by a
    // previous Activity or runtime, never a live lease in the same root.
    val matches = if (lease.isEmpty()) sealed || leaseGeneration != generation || leaseOwner != owner
                  else leaseId == lease && leaseOwner == owner
    return if (matches) epoch else -1
  }
  fun clearAtGate(generation: Long, lease: String, owner: String, ticket: Int): Boolean {
    if (ticket < 0 || gateTicket(generation, lease, owner) != ticket) return false
    leaseId = ""
    leaseOwner = ""
    leaseGeneration = 0L
    sealed = false
    epoch++
    return true
  }
}
