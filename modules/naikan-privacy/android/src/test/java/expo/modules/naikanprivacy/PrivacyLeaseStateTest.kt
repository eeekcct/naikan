package expo.modules.naikanprivacy

import org.junit.Assert.*
import org.junit.Test

class PrivacyLeaseStateTest {
  @Test fun sameRuntimeRecreatedSafeRootCanRecoverOrphan() {
    val s = PrivacyLeaseState()
    s.resume(1)
    val old = s.arm(1, "runtime")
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
    val s = PrivacyLeaseState()
    s.resume(1)
    val lease = s.arm(1, "runtime")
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
    val s = PrivacyLeaseState()
    s.resume(1)
    val old = s.arm(1, "runtime")
    s.pause(1)
    s.resume(2)
    val gate = s.gateTicket(2, "", "runtime")
    val next = s.arm(2, "runtime")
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
    val s = PrivacyLeaseState()
    s.resume(1)
    val lease = s.arm(1, "old-runtime")
    assertEquals(-1, s.gateTicket(1, lease, "new-runtime"))
    val gate = s.gateTicket(1, "", "new-runtime")
    assertTrue(gate >= 0)
    s.pause(1)
    assertFalse(s.clearAtGate(1, "", "new-runtime", gate))
    s.resume(1)
    assertTrue(s.clearAtGate(1, "", "new-runtime", s.gateTicket(1, "", "new-runtime")))
  }

  @Test fun lifecycleRevisionChangesOnRecreationEvenWithoutPause() {
    val s = PrivacyLeaseState()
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
