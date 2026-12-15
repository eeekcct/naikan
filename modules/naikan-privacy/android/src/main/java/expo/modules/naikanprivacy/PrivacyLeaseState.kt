package expo.modules.naikanprivacy

// Pure lease/lifecycle policy, used by the Android cover and JVM regression tests.
// Activity generations are unique within the process. Only the currently resumed
// generation may obtain a ticket, release a cover or clear a lease at a safe root.
internal class PrivacyLeaseState(
  private val elapsedMs: () -> Long,
  private val wallMs: () -> Long
) {
  // Set once at open. Sleep counts toward expiry and a clock rollback
  // or repeated foreground transitions cannot extend the original lifetime.
  private var expiresAtMs = 0L
  private var elapsedDeadlineMs = 0L
  private var released = false
  // Only the initial open is cancellable. Rebinding a displayed reader after
  // Activity recreation must not turn it into a new opening.
  data class Opening(val id: String, val owner: String)
  private var opening: Opening? = null
  fun pendingOpening(generation: Long) = opening?.takeIf { isActive(generation) }
  fun cancelOpening(generation: Long, request: Opening): Boolean =
    pendingOpening(generation) == request && seal(request.id)
  private fun unexpired() = elapsedMs() < elapsedDeadlineMs && wallMs() < expiresAtMs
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
    if (generation != leaseGeneration) released = false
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
    opening = Opening(leaseId, owner)
    expiresAtMs = expiresAt
    elapsedDeadlineMs = elapsedMs() + (expiresAt - wallMs()).coerceAtLeast(0L)
    released = false
    leaseGeneration = generation
    sealed = false
    epoch++
    return leaseId
  }
  fun ticket(generation: Long, lease: String): Int =
    if (isActive(generation) && hasLease && !sealed && leaseId == lease) epoch else -1
  fun release(generation: Long, lease: String, expectedEpoch: Int): Boolean {
    if (expectedEpoch < 0 || ticket(generation, lease) != expectedEpoch) return false
    if (!unexpired()) return false
    // A recreated Activity needs a current local ticket from the retained reader.
    opening = null
    released = true
    leaseGeneration = generation
    return true
  }
  // Only the same live reader may return before JS processes the resume.
  fun canResumeImmediately(generation: Long, observingOwners: Set<String>): Boolean =
    isActive(generation) && hasLease && !sealed && generation == leaseGeneration &&
      released && leaseOwner in observingOwners && unexpired()

  fun seal(lease: String): Boolean {
    if (!hasLease || leaseId != lease) return false
    opening = null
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
    opening = null
    leaseId = ""
    leaseOwner = ""
    leaseGeneration = 0L
    sealed = false
    epoch++
    return true
  }
}
