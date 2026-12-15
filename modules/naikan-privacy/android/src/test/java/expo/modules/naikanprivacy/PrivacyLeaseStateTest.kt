package expo.modules.naikanprivacy

import org.junit.Assert.*
import org.junit.Test

class PrivacyLeaseStateTest {
  private var elapsed = 1_000L
  private var wall = 1_800_000_000_000L
  private val expiry = wall + 300_000
  private val observing = setOf("runtime")
  private fun state() = PrivacyLeaseState({ elapsed }, { wall })

  @Test fun cancelStopsLateReleaseButKeepsCoverUntilSafeRoot() {
    val s = state()
    s.resume(1)
    val lease = s.arm(1, "runtime", expiry)
    val request = s.pendingOpening(1)!!
    val ticket = s.ticket(1, lease)
    assertTrue(s.cancelOpening(1, request))
    assertFalse(s.cancelOpening(1, request))
    assertNull(s.pendingOpening(1))
    assertTrue(s.hasLease)
    assertFalse(s.release(1, lease, ticket))
    assertEquals(-1, s.ticket(1, lease))
    assertTrue(s.clearAtGate(1, lease, "runtime", s.gateTicket(1, lease, "runtime")))
    assertFalse(s.hasLease)
  }

  @Test fun cancelOnlyAppliesToCurrentForegroundOpening() {
    val s = state()
    s.resume(1)
    s.arm(1, "runtime", expiry)
    val old = s.pendingOpening(1)!!
    s.pause(1)
    assertNull(s.pendingOpening(1))
    assertFalse(s.cancelOpening(1, old))
    s.resume(2)
    assertEquals(old, s.pendingOpening(2))
    val lease = s.arm(2, "runtime", expiry)
    assertFalse(s.cancelOpening(2, old))
    val current = s.pendingOpening(2)!!
    assertTrue(s.release(2, lease, s.ticket(2, lease)))
    assertFalse(s.cancelOpening(2, current))
    s.resume(3)
    assertNull(s.pendingOpening(3))
  }

  @Test fun longOfflineReturnKeepsReaderButInvalidatesOldTickets() {
    val s = state()
    s.resume(1)
    val lease = s.arm(1, "runtime", expiry)
    assertFalse(s.canResumeImmediately(1, observing))
    val ticket = s.ticket(1, lease)
    assertTrue(s.release(1, lease, ticket))
    s.pause(1)
    assertFalse(s.canResumeImmediately(1, observing))
    elapsed += 180_000
    wall += 180_000
    s.resume(1)
    assertFalse(s.canResumeImmediately(1, setOf("other")))
    assertTrue(s.canResumeImmediately(1, observing))
    assertFalse(s.release(1, lease, ticket))
    s.pause(1)
    elapsed++
    s.resume(1)
    assertTrue(s.canResumeImmediately(1, observing))
    assertTrue(s.release(1, lease, s.ticket(1, lease)))
    assertTrue(s.canResumeImmediately(1, observing))
  }

  @Test fun tokenExpiryBoundsResumeOnBothClocks() {
    val s = state()
    s.resume(1)
    val lease = s.arm(1, "runtime", wall + 100)
    assertTrue(s.release(1, lease, s.ticket(1, lease)))
    s.pause(1)
    elapsed += 50
    wall -= 5_000
    s.resume(1)
    assertTrue(s.release(1, lease, s.ticket(1, lease)))
    s.pause(1)
    elapsed += 50
    s.resume(1)
    assertFalse(s.release(1, lease, s.ticket(1, lease)))
    assertFalse(s.canResumeImmediately(1, observing))

    val next = s.arm(1, "runtime", wall + 500)
    assertTrue(s.release(1, next, s.ticket(1, next)))
    s.pause(1)
    wall += 500
    s.resume(1)
    assertFalse(s.canResumeImmediately(1, observing))
    assertFalse(s.release(1, next, s.ticket(1, next)))
  }

  @Test fun replacementClosureAndRecreationCannotReuseVerification() {
    val s = state()
    s.resume(1)
    val lease = s.arm(1, "runtime", expiry)
    assertTrue(s.release(1, lease, s.ticket(1, lease)))
    s.pause(1)
    s.resume(2)
    assertFalse(s.canResumeImmediately(2, observing))
    assertTrue(s.release(2, lease, s.ticket(2, lease)))
    assertTrue(s.canResumeImmediately(2, observing))
    val next = s.arm(2, "runtime", expiry)
    assertFalse(s.canResumeImmediately(2, observing))
    assertTrue(s.release(2, next, s.ticket(2, next)))
    s.seal(next)
    s.pause(2)
    s.resume(2)
    assertFalse(s.canResumeImmediately(2, observing))
    assertTrue(s.clearAtGate(2, next, "runtime", s.gateTicket(2, next, "runtime")))
    assertFalse(s.canResumeImmediately(2, observing))
  }

  @Test fun sameRuntimeRecreatedSafeRootCanRecoverOrphan() {
    val s = state()
    s.resume(1)
    val old = s.arm(1, "runtime", expiry)
    val oldTicket = s.ticket(1, old)
    assertEquals(-1, s.gateTicket(1, "", "runtime"))
    s.pause(1)
    s.resume(2)
    assertFalse(s.release(2, old, oldTicket))
    assertEquals(-1, s.gateTicket(1, "", "runtime"))
    val gate = s.gateTicket(2, "", "runtime")
    assertTrue(gate >= 0)
    assertTrue(s.clearAtGate(2, "", "runtime", gate))
    assertFalse(s.hasLease)
    assertFalse(s.release(2, old, oldTicket))
  }

  @Test fun retainedReaderRequiresFreshTicketAndRebindsGeneration() {
    val s = state()
    s.resume(1)
    val lease = s.arm(1, "runtime", expiry)
    val old = s.ticket(1, lease)
    s.resume(2) // new Activity may resume before the old one is destroyed
    assertFalse(s.pause(1))
    assertFalse(s.release(1, lease, old))
    assertFalse(s.release(2, lease, old))
    val fresh = s.ticket(2, lease)
    assertTrue(s.release(2, lease, fresh))
    assertEquals(-1, s.gateTicket(2, "", "runtime"))
    s.pause(2)
    s.resume(2)
    assertFalse(s.release(2, lease, fresh))
    assertTrue(s.release(2, lease, s.ticket(2, lease)))
  }

  @Test fun newLeaseAndPauseInvalidateOldGateTicket() {
    val s = state()
    s.resume(1)
    val old = s.arm(1, "runtime", expiry)
    s.pause(1)
    s.resume(2)
    val gate = s.gateTicket(2, "", "runtime")
    val next = s.arm(2, "runtime", expiry)
    assertFalse(s.clearAtGate(2, "", "runtime", gate))
    assertFalse(s.seal(old))
    assertEquals(-1, s.gateTicket(2, old, "runtime"))
    assertTrue(s.hasLease)
    assertTrue(s.seal(next))
    assertEquals(-1, s.ticket(2, next))
    assertFalse(s.release(2, next, s.ticket(2, next)))
    assertTrue(s.gateTicket(2, "", "runtime") >= 0)
    val closed = s.gateTicket(2, next, "runtime")
    s.pause(2)
    assertFalse(s.clearAtGate(2, next, "runtime", closed))
    s.resume(2)
    assertFalse(s.clearAtGate(2, next, "runtime", closed))
    assertTrue(s.clearAtGate(2, next, "runtime", s.gateTicket(2, next, "runtime")))
  }

  @Test fun previousRuntimeCanRecoverButNotFromInactiveActivity() {
    val s = state()
    s.resume(1)
    val lease = s.arm(1, "old-runtime", expiry)
    assertEquals(-1, s.gateTicket(1, lease, "new-runtime"))
    val gate = s.gateTicket(1, "", "new-runtime")
    assertTrue(gate >= 0)
    s.pause(1)
    assertFalse(s.clearAtGate(1, "", "new-runtime", gate))
    s.resume(1)
    assertTrue(s.clearAtGate(1, "", "new-runtime", s.gateTicket(1, "", "new-runtime")))
  }

  @Test fun lifecycleRevisionChangesOnRecreationEvenWithoutPause() {
    val s = state()
    assertFalse(s.active)
    assertTrue(s.resume(1))
    val first = s.revision
    assertFalse(s.resume(1))
    assertEquals(first, s.revision)
    assertTrue(s.resume(2))
    assertTrue(s.revision > first)
    assertFalse(s.pause(1))
    assertTrue(s.active)
    assertTrue(s.pause(2))
    assertFalse(s.active)
  }
}
