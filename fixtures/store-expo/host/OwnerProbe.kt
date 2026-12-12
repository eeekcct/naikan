package expo.modules.naikanstorefixture

private fun StoreOwner.call(op: Int, generation: Int = 0, ticket: Int = 0, repo: Int = 21) =
  command(op.toDouble(), 11.0, repo.toDouble(), generation.toDouble(), ticket.toDouble())

private fun IntArray.status(expected: Int): IntArray = apply {
  check(size == 6 && this[0] == expected) { "expected status $expected, got ${joinToString()}" }
}

private fun checks() {
  val owner = StoreOwner()
  val generation = owner.call(1).status(1)[3]
  check(generation > 0)
  owner.call(2, generation, repo = 22).status(0)
  owner.command(2.0, 11.5, 21.0, generation.toDouble(), 0.0).status(0)
  owner.command(2.0, 11.0, 21.0, Double.NaN, 0.0).status(0)
  owner.command(2.0, 11.0, 21.0, 65536.0, 0.0).status(0)
  owner.command(256.0, 11.0, 21.0, generation.toDouble(), 0.0).status(0)
  val save = owner.call(3, generation).status(2)[4]
  owner.call(2, generation).status(0) // one staged operation
  owner.call(4, generation, save + 1).status(0) // does not consume the real slot
  owner.call(5, generation).status(6) // lock while save is held
  owner.call(4, generation, save).status(0)
  val fresh = owner.call(1).status(1)[3]
  check(fresh > generation)
  val miss = owner.call(2, fresh).status(2)[4]
  owner.call(4, fresh, miss).status(5) // old save did not publish
  val good = owner.call(3, fresh).status(2)[4]
  owner.call(4, fresh, good).status(4)
  owner.call(4, fresh, good).status(0) // single delivery
  val read = owner.call(2, fresh).status(2)[4]
  check(owner.call(4, fresh, read).status(3)[5] == 73)
  val held = owner.call(2, fresh).status(2)[4]
  owner.call(5, fresh).status(6)
  owner.call(4, fresh, held).status(0) // lock while read is held
  val current = owner.call(1).status(1)[3]
  val saved = owner.call(2, current).status(2)[4]
  owner.call(4, current, saved).status(3) // lock alone preserved the record
  val late = owner.call(3, current).status(2)[4]
  owner.call(6, current).status(7) // simulated failure after purge verification and journal unlink
  owner.call(4, current, late).status(0)
  check(!owner.ordinaryJournalReadable())
  owner.call(7, current, repo = 22).status(0)
  owner.call(7, fresh).status(0)
  owner.call(1).status(0)
  StoreOwner().call(7, current).status(0) // reinitializing cannot acknowledge retry
  owner.call(7, current).status(8)
  owner.call(7, current).status(0)
  val recovered = owner.call(1).status(1)[3]
  val after = owner.call(2, recovered).status(2)[4]
  owner.call(4, recovered, after).status(5)
  val afterSave = owner.call(3, recovered).status(2)[4]
  owner.call(4, recovered, afterSave).status(4)
  val afterRead = owner.call(2, recovered).status(2)[4]
  owner.call(4, recovered, afterRead).status(3)
  val pendingRead = owner.call(2, recovered).status(2)[4]
  owner.call(6, recovered).status(7)
  owner.call(4, recovered, pendingRead).status(0)
  owner.call(7, recovered).status(8)
  owner.destroy()
  owner.call(1).status(0)
  println("JVM: bounded wire, lock/read/save, revoked save, exact-scope recovery, post-recovery controls, destroy PASS")
}

// Host-only pipe; Expo receives five numeric arguments, not a line or JSON.
fun main(args: Array<String>) {
  if (args.singleOrNull() != "pipe") return checks()
  val owner = StoreOwner()
  generateSequence(::readlnOrNull).forEach { line ->
    val values = line.split(' ').map { it.toDouble() }
    check(values.size == 5)
    println(owner.command(values[0], values[1], values[2], values[3], values[4]).joinToString(",", "[", "]"))
  }
}
